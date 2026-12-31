// Dedicated app-created calendar. OAuth credentials and encryption key stay in Worker secrets.
const SCOPE="https://www.googleapis.com/auth/calendar.app.created";
const TOKEN_URL="https://oauth2.googleapis.com/token";
const API="https://www.googleapis.com/calendar/v3";
const DEFAULT_REDIRECT="https://fashion-cuts.padarmes.workers.dev/api/google/callback";
const enc=new TextEncoder(),dec=new TextDecoder();
const now=()=>Math.floor(Date.now()/1000);
const base64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unbase64=str=>Uint8Array.from(atob(str),c=>c.charCodeAt(0));
const b64url=bytes=>base64(bytes).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
const random=()=>b64url(crypto.getRandomValues(new Uint8Array(32)));
const hash=async s=>b64url(await crypto.subtle.digest("SHA-256",enc.encode(s)));
const reply=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const configured=env=>!!(env.GOOGLE_CLIENT_ID&&env.GOOGLE_CLIENT_SECRET&&env.CALENDAR_TOKEN_KEY&&env.CALENDAR_TOKEN_KEY.length>=32);
const redirectUri=env=>env.GOOGLE_REDIRECT_URI||DEFAULT_REDIRECT;
async function key(env){return crypto.subtle.importKey("raw",await crypto.subtle.digest("SHA-256",enc.encode(env.CALENDAR_TOKEN_KEY)),"AES-GCM",false,["encrypt","decrypt"]);}
async function encrypt(env,token){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  return base64(iv)+"."+base64(await crypto.subtle.encrypt({name:"AES-GCM",iv},await key(env),enc.encode(token)));
}
async function decrypt(env,cipher){
  const [iv,data]=cipher.split(".");
  return dec.decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:unbase64(iv)},await key(env),unbase64(data)));
}
function goBack(request,code){const url=new URL("/admin/",request.url);url.searchParams.set("calendar",code);return new Response(null,{status:303,headers:{Location:url.href,"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});}
async function tokenRequest(env,values){
  const response=await fetch(TOKEN_URL,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,...values}),signal:AbortSignal.timeout(12000)});
  const data=await response.json();
  if(!response.ok||typeof data.access_token!=="string")throw new Error(data.error==="invalid_grant"?"reauthorize":"oauth_error");
  return data;
}
async function google(token,path,method="GET",body){
  return fetch(API+path,{method,headers:{Authorization:"Bearer "+token,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(12000)});
}
async function connection(db){return db.prepare("SELECT calendar_id,refresh_cipher,connected FROM google_calendar_connection WHERE id=1").first();}
export async function calendarStatus(env){
  if(!configured(env))return reply({configured:false,connected:false,pending:0});
  const c=await connection(env.DB);
  const counts=await env.DB.prepare("SELECT count(*) AS pending,SUM(CASE WHEN last_error IS NOT NULL AND done_revision<revision THEN 1 ELSE 0 END) AS errors FROM calendar_sync_jobs WHERE done_revision<revision").first();
  return reply({configured:true,connected:!!c?.connected,pending:counts?.pending||0,errors:counts?.errors||0});
}
export async function oauthStart(request,env,sessionHash){
  if(!configured(env))return reply({error:"Configura primero las credenciales de Google en Cloudflare."},503);
  if(new URL(request.url).origin!==new URL(redirectUri(env)).origin)return reply({error:"Conecta desde la dirección de producción."},400);
  const state=random(),verifier=random();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM calendar_oauth_states WHERE expires_at<=?").bind(now()),
    env.DB.prepare("INSERT INTO calendar_oauth_states(state_hash,session_hash,verifier,expires_at) VALUES(?,?,?,?)").bind(await hash(state),sessionHash,verifier,now()+600)
  ]);
  const url=new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:redirectUri(env),response_type:"code",scope:SCOPE,access_type:"offline",prompt:"consent select_account",state,code_challenge:await hash(verifier),code_challenge_method:"S256"});
  return reply({url:url.href});
}
export async function oauthCallback(request,env,sessionHash){
  const url=new URL(request.url);
  if(!configured(env)||url.origin!==new URL(redirectUri(env)).origin||!sessionHash)return goBack(request,"session");
  const state=url.searchParams.get("state"),code=url.searchParams.get("code");
  if(!state||state.length>100||!code||code.length>2048)return goBack(request,"cancelled");
  const valid=await env.DB.prepare("DELETE FROM calendar_oauth_states WHERE state_hash=? AND session_hash=? AND expires_at>? RETURNING verifier").bind(await hash(state),sessionHash,now()).first();
  if(!valid)return goBack(request,"session");
  try{
    const token=await tokenRequest(env,{code,code_verifier:valid.verifier,redirect_uri:redirectUri(env),grant_type:"authorization_code"});
    if(typeof token.refresh_token!=="string"||!token.refresh_token||!String(token.scope||"").split(" ").includes(SCOPE))return goBack(request,"authorization");
    const old=await connection(env.DB);
    let calendarId=old?.calendar_id;
    if(calendarId){
      // Reconnection must give access to the same calendar, never silently switch accounts.
      const check=await google(token.access_token,"/calendars/"+encodeURIComponent(calendarId)+"/events?maxResults=1");
      if(!check.ok)return goBack(request,"wrong_account");
    }else{
      // The owner's explicit Connect action creates the dedicated calendar once.
      const created=await google(token.access_token,"/calendars","POST",{summary:"Fashion Cuts",timeZone:"America/Bogota",description:"Citas administradas por Fashion Cuts"});
      if(!created.ok)return goBack(request,"authorization");
      calendarId=(await created.json()).id;if(typeof calendarId!=="string"||!calendarId)return goBack(request,"authorization");
    }
    await env.DB.prepare("INSERT INTO google_calendar_connection(id,calendar_id,refresh_cipher,connected) VALUES(1,?,?,1) ON CONFLICT(id) DO UPDATE SET refresh_cipher=excluded.refresh_cipher,connected=1,updated_at=unixepoch()")
      .bind(calendarId,await encrypt(env,token.refresh_token)).run();
    return goBack(request,"connected");
  }catch(e){console.error("Calendar authorization failed",e?.name||"Error");return goBack(request,"authorization");}
}
export async function importFuture(env){
  const c=await connection(env.DB);
  if(!configured(env)||!c?.connected)return reply({error:"Conecta Google Calendar antes de sincronizar."},409);
  const result=await env.DB.prepare("INSERT INTO calendar_sync_jobs(appointment_id) SELECT id FROM appointments WHERE status='confirmed' AND is_test=0 AND starts_at>? ON CONFLICT(appointment_id) DO NOTHING").bind(now()).run();
  return reply({queued:result.meta?.changes||0});
}
async function getAccess(env,c){
  try{
    const token=await tokenRequest(env,{grant_type:"refresh_token",refresh_token:await decrypt(env,c.refresh_cipher)});
    if(typeof token.refresh_token==="string"&&token.refresh_token){
      await env.DB.prepare("UPDATE google_calendar_connection SET refresh_cipher=?,updated_at=unixepoch() WHERE id=1 AND refresh_cipher=?").bind(await encrypt(env,token.refresh_token),c.refresh_cipher).run();
    }
    return token.access_token;
  }catch(e){
    if(e.message==="reauthorize"){
      await env.DB.batch([
        env.DB.prepare("UPDATE google_calendar_connection SET connected=0 WHERE id=1 AND refresh_cipher=?").bind(c.refresh_cipher),
        env.DB.prepare("UPDATE business_settings SET reservations_enabled=0 WHERE id=1 AND EXISTS(SELECT 1 FROM google_calendar_connection WHERE id=1 AND connected=0)")
      ]);
    }
    throw e;
  }
}
function eventBody(a){
  return {summary:"Fashion Cuts · "+a.service_name,description:"Cita de belleza en Garzón, Huila. Por favor contacta al salón si necesitas cambiarla.",start:{dateTime:new Date(a.starts_at*1000).toISOString(),timeZone:"America/Bogota"},end:{dateTime:new Date(a.ends_at*1000).toISOString(),timeZone:"America/Bogota"},attendees:[{email:a.customer_email}],guestsCanInviteOthers:false,guestsCanSeeOtherGuests:false,extendedProperties:{private:{fashionCutsAppointment:a.id}}};
}
async function syncOne(token,c,a){
  const id=a.id.replaceAll("-","");if(!/^[0-9a-f]{32}$/.test(id))throw Error("invalid_id");
  const path="/calendars/"+encodeURIComponent(c.calendar_id)+"/events",eventPath=path+"/"+id;
  const old=await google(token,eventPath);
  const missing=old.status===404||old.status===410;
  if(!old.ok&&!missing)throw Error("provider_"+old.status);
  const existing=old.ok?await old.json():null;
  if(existing&&existing.status!=="cancelled"&&existing.extendedProperties?.private?.fashionCutsAppointment!==a.id)throw Error("event_collision");
  if(a.status==="cancelled"){
    if(missing||existing?.status==="cancelled")return null;
    const result=await google(token,eventPath+"?sendUpdates=all","DELETE");
    if(!result.ok&&result.status!==404&&result.status!==410)throw Error("provider_"+result.status);
    return null;
  }
  if(a.status!=="confirmed")return a.calendar_event_id||null;
  const desired=eventBody(a);
  let result;
  if(missing){
    result=await google(token,path+"?sendUpdates=all","POST",{...desired,id});
    // If the insert raced or its previous response was lost, retry via GET next run.
    if(!result.ok)throw Error("provider_"+result.status);
  }else{
    if(existing.status==="cancelled")throw Error("event_deleted_externally");
    const same=existing.summary===desired.summary&&Date.parse(existing.start?.dateTime)===Date.parse(desired.start.dateTime)&&Date.parse(existing.end?.dateTime)===Date.parse(desired.end.dateTime)&&existing.attendees?.some(p=>p.email?.toLowerCase()===a.customer_email.toLowerCase());
    if(same)return id;
    result=await google(token,eventPath+"?sendUpdates=all","PATCH",desired);
    if(!result.ok)throw Error("provider_"+result.status);
  }
  return id;
}
export async function syncPending(env){
  if(!configured(env))return {processed:0};
  const c=await connection(env.DB);if(!c?.connected)return {processed:0};
  const due=await env.DB.prepare("SELECT 1 AS due FROM calendar_sync_jobs WHERE done_revision<revision AND next_attempt_at<=? AND lease_until<=? LIMIT 1").bind(now(),now()).first();
  if(!due)return {processed:0};
  const token=await getAccess(env,c);
  let processed=0;
  for(let i=0;i<5;i++){
    const t=now();
    const job=await env.DB.prepare("UPDATE calendar_sync_jobs SET lease_until=? WHERE appointment_id=(SELECT appointment_id FROM calendar_sync_jobs WHERE done_revision<revision AND next_attempt_at<=? AND lease_until<=? ORDER BY next_attempt_at LIMIT 1) RETURNING appointment_id,revision,attempts").bind(t+300,t,t).first();
    if(!job)break;
    try{
      const a=await env.DB.prepare("SELECT id,service_name,starts_at,ends_at,customer_email,status,calendar_event_id FROM appointments WHERE id=?").bind(job.appointment_id).first();
      if(!a)throw Error("appointment_missing");
      const eventId=await syncOne(token,c,a);
      await env.DB.batch([
        env.DB.prepare("UPDATE appointments SET calendar_event_id=? WHERE id=?").bind(eventId,a.id),
        env.DB.prepare("UPDATE calendar_sync_jobs SET done_revision=MAX(done_revision,?),lease_until=0,attempts=0,last_error=NULL WHERE appointment_id=?").bind(job.revision,a.id)
      ]);
      processed++;
    }catch(e){
      // Keep the appointment and retry, without exposing provider response bodies or client data.
      await env.DB.prepare("UPDATE calendar_sync_jobs SET lease_until=0,attempts=attempts+1,next_attempt_at=?,last_error=? WHERE appointment_id=?")
        .bind(now()+Math.min(3600,60*2**Math.min(job.attempts,6)),"calendar_sync_failed",job.appointment_id).run();
    }
  }
  return {processed};
}
