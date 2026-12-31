import {availability} from "./appointments.js";
const now=()=>Math.floor(Date.now()/1000);
const json=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const err=(error,status=400)=>json({error},status);
const emailOk=v=>typeof v==="string"&&v.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const uuid=v=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);

const googleConfigured=env=>!!(env.GOOGLE_CLIENT_ID&&env.GOOGLE_CLIENT_SECRET&&env.CALENDAR_TOKEN_KEY&&env.CALENDAR_TOKEN_KEY.length>=32);
async function state(db){
  const result=await db.batch([
    db.prepare("SELECT reservations_enabled,booking_contact_email FROM business_settings WHERE id=1"),
    db.prepare("SELECT connected FROM google_calendar_connection WHERE id=1"),
    db.prepare("SELECT count(*) AS n FROM weekly_hours"),
    db.prepare("SELECT count(*) AS n FROM services WHERE active=1 AND duration_minutes IS NOT NULL")
  ]);
  return {enabled:!!result[0].results[0]?.reservations_enabled,contact:result[0].results[0]?.booking_contact_email||null,
    connected:!!result[1].results[0]?.connected,hasHours:result[2].results[0].n>0,hasServices:result[3].results[0].n>0};
}
export async function bookingConfig(env,owner){
  const s=await state(env.DB);
  const available=s.hasHours&&s.hasServices;
  return json({mode:owner?"test":s.enabled&&s.connected&&s.contact&&googleConfigured(env)?"live":"closed",hasHours:s.hasHours,hasServices:s.hasServices,contact:s.contact,available});
}
export async function bookingSettings(env){
  return json(await state(env.DB));
}
export async function saveBookingSettings(env,data){
  const contact=typeof data?.contact==="string"?data.contact.trim():"";
  if((contact&&!emailOk(contact))||typeof data?.enabled!=="boolean")return err("Introduce un correo de contacto válido.");
  const s=await state(env.DB);
  if(data.enabled&&(!googleConfigured(env)||!s.connected||!s.hasHours||!s.hasServices||!contact))return err("Para abrir las reservas, configura horarios, duración de servicios, un correo de contacto y Google Calendar.");
  await env.DB.prepare("UPDATE business_settings SET reservations_enabled=?,booking_contact_email=?,updated_at=unixepoch() WHERE id=1").bind(data.enabled?1:0,contact||null).run();
  return json({ok:true});
}
export async function book(env,data,owner,ip){
  const test=owner&&data?.mode==="test";
  if(!test&&data?.mode!=="live")return err("No se admiten reservas en ese modo.",403);
  if(!uuid(data?.request_id)||typeof data?.service_id!=="string"||!Number.isSafeInteger(data?.starts_at))return err("Selecciona servicio, fecha y hora.");
  const name=test?"Prueba de agenda":typeof data.customer_name==="string"?data.customer_name.trim():"";
  const email=test?"prueba@example.invalid":typeof data.customer_email==="string"?data.customer_email.trim():"";
  const phone=test?"":typeof data.customer_phone==="string"?data.customer_phone.trim():"";
  if(!test&&(!name||name.length>100||!emailOk(email)||phone.length>32||data.accepted!==true))return err("Completa tus datos y autoriza su uso para gestionar la cita.");
  const s=await state(env.DB);
  if(!test&&(!googleConfigured(env)||!s.enabled||!s.connected||!s.contact))return err("Las reservas todavía no están habilitadas.",409);
  const existing=await env.DB.prepare("SELECT id,service_id,starts_at,is_test,status,customer_email FROM appointments WHERE id=?").bind(data.request_id).first();
  if(existing){
    if(existing.service_id===data.service_id&&existing.starts_at===data.starts_at&&existing.is_test===(test?1:0)&&existing.customer_email===email&&existing.status==="confirmed")return json({ok:true,id:existing.id,mode:test?"test":"live",invitation:test?"not_sent":"pending"});
    return err("La solicitud ya fue utilizada. Selecciona nuevamente el horario.",409);
  }
  if(!test){
    const key=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode("public-booking:"+ip))),v=>v.toString(16).padStart(2,"0")).join("");
    const t=now(),cutoff=t-3600;
    const count=await env.DB.prepare("INSERT INTO booking_rate_limits(key_hash,window_start,attempt_count) VALUES(?,?,1) ON CONFLICT(key_hash) DO UPDATE SET attempt_count=CASE WHEN window_start<=? THEN 1 ELSE attempt_count+1 END,window_start=CASE WHEN window_start<=? THEN excluded.window_start ELSE window_start END RETURNING attempt_count").bind(key,t,cutoff,cutoff).first();
    if(count.attempt_count>10)return err("Demasiadas solicitudes. Intenta más tarde.",429);
    await env.DB.prepare("DELETE FROM booking_rate_limits WHERE window_start<=?").bind(t-86400).run();
  }
  const service=await env.DB.prepare("SELECT id,name,duration_minutes,price_cop FROM services WHERE id=? AND active=1").bind(data.service_id).first();
  if(!service||!service.duration_minutes)return err("El servicio no tiene horarios disponibles.",409);
  if(data.expected_duration_minutes!==undefined&&data.expected_duration_minutes!==service.duration_minutes)return err("La duración del servicio cambió. Actualiza el calendario y selecciona de nuevo.",409);
  const date=new Date((data.starts_at-18000)*1000);if(!Number.isFinite(date.getTime()))return err("Fecha inválida.");
  const slots=await availability(env.DB,new URLSearchParams({date:date.toISOString().slice(0,10),service:service.id}),test);
  const available=await slots.json();
  if(!slots.ok||!available.slots?.some(x=>x.starts_at===data.starts_at))return err("Ese horario ya no está disponible. Selecciona otro.",409);
  try{
    await env.DB.prepare("INSERT INTO appointments(id,service_id,service_name,duration_minutes,price_cop,starts_at,ends_at,customer_name,customer_email,customer_phone,source,is_test,consent_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(data.request_id,service.id,service.name,service.duration_minutes,service.price_cop,data.starts_at,data.starts_at+service.duration_minutes*60,name,email,phone||null,test?"owner":"web",test?1:0,test?null:now()).run();
    return json({ok:true,id:data.request_id,mode:test?"test":"live",invitation:test?"not_sent":"pending"},201);
  }catch(e){
    if(String(e?.message).includes("booking_disabled"))return err("Las reservas se han cerrado.",409);
    if(/slot_unavailable|UNIQUE constraint/i.test(String(e?.message)))return err("El horario ya está reservado. Actualiza la disponibilidad.",409);
    throw e;
  }
}
