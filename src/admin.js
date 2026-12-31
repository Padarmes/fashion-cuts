import {bookingSettings,saveBookingSettings} from "./booking.js";
import {calendarStatus,oauthStart,importFuture,syncPending} from "./calendar.js";
import {appointmentList,createAppointment,updateAppointment,cancelAppointment,listBlocks,createBlock,updateBlock,deleteBlock,availability,ownerWeek} from "./appointments.js";
// Authentication and owner-only settings. Never expose credentials or private rows.
const SESSION_SECONDS=8*60*60, LOGIN_WINDOW=15*60, LOGIN_MAX=8;
const COOKIE="__Host-fashion_session";
const encoder=new TextEncoder();
const now=()=>Math.floor(Date.now()/1000);
const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,"0")).join("");
const digest=async value=>hex(await crypto.subtle.digest("SHA-256",encoder.encode(value)));
export function json(body,status=200,headers={}){
  return Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...headers}});
}
const err=(message,status=400)=>json({error:message},status);
function sameOrigin(request){return request.headers.get("Origin")===new URL(request.url).origin;}
function cookie(token,maxAge){return COOKIE+"="+token+"; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age="+maxAge;}
function getToken(request){
  const pair=(request.headers.get("Cookie")||"").split(";").map(x=>x.trim()).find(x=>x.startsWith(COOKIE+"="));
  const token=pair?.slice(COOKIE.length+1)||"";
  return /^[a-f0-9]{64}$/.test(token)?token:null;
}
export async function body(request){
  if(!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json"))throw new Error("invalid_body");
  const declared=Number(request.headers.get("Content-Length")||0);
  if(declared>16000)throw new Error("invalid_body");
  const reader=request.body?.getReader();
  if(!reader)throw new Error("invalid_body");
  let size=0;const chunks=[];
  while(true){const {value,done}=await reader.read();if(done)break;
    size+=value.length;if(size>16000){await reader.cancel();throw new Error("invalid_body");}chunks.push(value);}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  try{return JSON.parse(new TextDecoder().decode(bytes));}catch{throw new Error("invalid_body");}
}
async function equalPassword(a,b){
  // Compare fixed-length digests without an early return, regardless of input length.
  const [x,y]=await Promise.all([digest(a),digest(b)]);
  let difference=0;for(let i=0;i<x.length;i++)difference|=x.charCodeAt(i)^y.charCodeAt(i);
  return difference===0;
}
export async function authorized(request,env){
  if(!env.ADMIN_PASSWORD||!env.DB)return false;
  const token=getToken(request);if(!token)return false;
  const session=await env.DB.prepare("SELECT token_hash FROM owner_sessions WHERE token_hash=? AND expires_at>?").bind(await digest(token),now()).first();
  return !!session;
}
export async function ownerSessionHash(request,env){
  if(!await authorized(request,env))return null;
  return digest(getToken(request));
}
async function login(request,env){
  if(!env.ADMIN_PASSWORD)return err("El acceso todavía no está configurado.",503);
  const data=await body(request);
  if(typeof data?.username!=="string"||typeof data?.password!=="string"||data.username.length>254||data.password.length>512)return err("Datos de acceso inválidos.");
  const current=now();
  const ip=request.headers.get("CF-Connecting-IP")||"unknown";
  const key=await digest("owner-login:"+ip);
  const count=await env.DB.prepare(`INSERT INTO owner_login_limits(key_hash,window_start,attempt_count) VALUES(?,?,1)
    ON CONFLICT(key_hash) DO UPDATE SET
      attempt_count=CASE WHEN window_start<=? THEN 1 ELSE attempt_count+1 END,
      window_start=CASE WHEN window_start<=? THEN excluded.window_start ELSE window_start END
    RETURNING attempt_count`).bind(key,current,current-LOGIN_WINDOW,current-LOGIN_WINDOW).first();
  if(count.attempt_count>LOGIN_MAX)return json({error:"Demasiados intentos. Intenta más tarde."},429,{"Retry-After":String(LOGIN_WINDOW)});
  const user=data.username.trim().toLowerCase();
  const accepted=[env.ADMIN_USER||"Teya",env.ADMIN_EMAIL||""].map(v=>v.trim().toLowerCase()).filter(Boolean);
  const correct=await equalPassword(data.password,env.ADMIN_PASSWORD);
  if(!accepted.includes(user)||!correct)return err("Usuario o contraseña incorrectos.",401);
  const token=hex(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.batch([
    env.DB.prepare("DELETE FROM owner_sessions WHERE expires_at<=?").bind(current),
    env.DB.prepare("DELETE FROM owner_login_limits WHERE window_start<=?").bind(current-LOGIN_WINDOW),
    env.DB.prepare("INSERT INTO owner_sessions(token_hash,expires_at) VALUES(?,?)").bind(await digest(token),current+SESSION_SECONDS),
  ]);
  return json({ok:true},200,{"Set-Cookie":cookie(token,SESSION_SECONDS)});
}
async function logout(request,env){
  const token=getToken(request);
  if(token)await env.DB.prepare("DELETE FROM owner_sessions WHERE token_hash=?").bind(await digest(token)).run();
  return json({ok:true},200,{"Set-Cookie":cookie("",0)});
}
async function dashboard(env){
  const result=await env.DB.batch([
    env.DB.prepare("SELECT opening_override,reservations_enabled FROM business_settings WHERE id=1"),
    env.DB.prepare("SELECT id,name,category,description,duration_minutes,price_cop,active,display_order FROM services ORDER BY display_order,name"),
    env.DB.prepare("SELECT weekday,start_minute,end_minute FROM weekly_hours ORDER BY weekday,start_minute"),
    env.DB.prepare("SELECT id,service_name,starts_at,ends_at,customer_name,status FROM appointments WHERE starts_at>=? ORDER BY starts_at LIMIT 100").bind(now()-86400),
  ]);
  return json({settings:result[0].results[0],services:result[1].results,hours:result[2].results,appointments:result[3].results});
}
async function saveStatus(request,env){
  const data=await body(request);
  if(!["automatic","open","closed"].includes(data?.opening_override))return err("Estado inválido.");
  await env.DB.prepare("UPDATE business_settings SET opening_override=?,updated_at=unixepoch() WHERE id=1").bind(data.opening_override).run();
  return json({ok:true});
}
async function saveService(request,env,id){
  const data=await body(request);
  if(!data||typeof data.name!=="string"||data.name.trim().length<1||data.name.trim().length>100||
    typeof data.description!=="string"||data.description.length>1000||
    !(data.duration_minutes===null||Number.isInteger(data.duration_minutes)&&data.duration_minutes>=5&&data.duration_minutes<=720)||
    !(data.price_cop===null||Number.isInteger(data.price_cop)&&data.price_cop>=0&&data.price_cop<=100000000)||
    typeof data.active!=="boolean")return err("Revisa el nombre, precio y duración.");
  const result=await env.DB.prepare("UPDATE services SET name=?,description=?,duration_minutes=?,price_cop=?,active=? WHERE id=?")
    .bind(data.name.trim(),data.description.trim(),data.duration_minutes,data.price_cop,data.active?1:0,id).run();
  return result.meta?.changes===1?json({ok:true}):err("Servicio no encontrado.",404);
}
async function saveHours(request,env){
  const data=await body(request), rows=data?.hours;
  if(!Array.isArray(rows)||rows.length>42)return err("Horarios inválidos.");
  for(const row of rows){
    if(!row||!Number.isInteger(row.weekday)||row.weekday<1||row.weekday>7||
      !Number.isInteger(row.start_minute)||!Number.isInteger(row.end_minute)||
      row.start_minute<0||row.end_minute>1440||row.end_minute<=row.start_minute)return err("Cada horario debe tener una hora inicial y final válidas.");
  }
  for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
    const a=rows[i],b=rows[j];if(a.weekday===b.weekday&&a.start_minute<b.end_minute&&a.end_minute>b.start_minute)return err("Los horarios no pueden solaparse.");
  }
  // D1 batch is atomic: invalid new intervals cannot erase the old schedule.
  await env.DB.batch([env.DB.prepare("DELETE FROM weekly_hours"), ...rows.map(r=>env.DB.prepare("INSERT INTO weekly_hours(weekday,start_minute,end_minute) VALUES(?,?,?)").bind(r.weekday,r.start_minute,r.end_minute))]);
  return json({ok:true});
}
export async function publicStatus(env){
  const result=await env.DB.batch([
    env.DB.prepare("SELECT opening_override,reservations_enabled FROM business_settings WHERE id=1"),
    env.DB.prepare("SELECT weekday,start_minute,end_minute FROM weekly_hours"),
  ]);
  const setting=result[0].results[0];if(!setting)return json({status:"unknown",reservations_enabled:false});
  let status=setting.opening_override;
  if(status==="automatic"){
    const rows=result[1].results;
    if(rows.length===0)status="unknown";
    else{
      const local=new Date(Date.now()-5*60*60*1000); // America/Bogota: UTC-05, no DST.
      const weekday=local.getUTCDay()||7;
      const minute=local.getUTCHours()*60+local.getUTCMinutes();
      status=rows.some(r=>r.weekday===weekday&&r.start_minute<=minute&&minute<r.end_minute)?"open":"closed";
    }
  }
  return json({status,reservations_enabled:!!setting.reservations_enabled});
}
export async function adminApi(request,env,path){
  if(!env.DB)return err("Servicio no disponible.",503);
  if(request.method!=="GET"&&!sameOrigin(request))return err("Solicitud no permitida.",403);
  if(path==="/api/auth/login"&&request.method==="POST")return login(request,env);
  if(path==="/api/auth/logout"&&request.method==="POST")return logout(request,env);
  if(!await authorized(request,env))return err("Inicia sesión.",401);
  if(path==="/api/admin/booking"&&request.method==="GET")return bookingSettings(env);
  if(path==="/api/admin/booking"&&request.method==="PUT")return saveBookingSettings(env,await body(request));
  if(path==="/api/admin/calendar"&&request.method==="GET")return calendarStatus(env);
  if(path==="/api/admin/calendar/connect"&&request.method==="POST")return oauthStart(request,env,await ownerSessionHash(request,env));
  if(path==="/api/admin/calendar/import"&&request.method==="POST")return importFuture(env);
  if(path==="/api/admin/calendar/sync"&&request.method==="POST"){try{return json(await syncPending(env));}catch{return err("No fue posible sincronizar. Verifica la conexión con Google.",503);}}
  if(path==="/api/admin/dashboard"&&request.method==="GET")return dashboard(env);
  if(path==="/api/admin/status"&&request.method==="PUT")return saveStatus(request,env);
  if(path==="/api/admin/hours"&&request.method==="PUT")return saveHours(request,env);
  if(path==="/api/admin/week"&&request.method==="GET")return ownerWeek(env.DB,new URL(request.url).searchParams);
  if(path==="/api/admin/appointments"&&request.method==="GET")return appointmentList(env.DB);
  if(path==="/api/admin/appointments"&&request.method==="POST")return createAppointment(env.DB,await body(request));
  const appointment=path.match(/^\/api\/admin\/appointments\/([a-f0-9-]{36})$/);
  if(appointment&&request.method==="PUT")return updateAppointment(env.DB,appointment[1],await body(request));
  if(appointment&&request.method==="DELETE")return cancelAppointment(env.DB,appointment[1]);
  if(path==="/api/admin/blocks"&&request.method==="GET")return listBlocks(env.DB);
  if(path==="/api/admin/blocks"&&request.method==="POST")return createBlock(env.DB,await body(request));
  const block=path.match(/^\/api\/admin\/blocks\/([a-f0-9-]{36})$/);
  if(block&&request.method==="PUT")return updateBlock(env.DB,block[1],await body(request));
  if(block&&request.method==="DELETE")return deleteBlock(env.DB,block[1]);
  if(path==="/api/admin/availability"&&request.method==="GET")return availability(env.DB,new URL(request.url).searchParams,true);
  const service=path.match(/^\/api\/admin\/services\/([a-z0-9-]+)$/);
  if(service&&request.method==="PUT")return saveService(request,env,service[1]);
  return err("Ruta no encontrada.",404);
}
