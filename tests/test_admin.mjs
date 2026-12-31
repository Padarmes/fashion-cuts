import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import worker from "../src/worker.js";

const db=new DatabaseSync(":memory:");
db.exec("PRAGMA foreign_keys=ON");
for(const file of ["0001_initial.sql","0002_admin_auth.sql","0003_google_calendar.sql","0004_public_booking.sql"])db.exec(readFileSync(new URL("../migrations/"+file,import.meta.url),"utf8"));
function wrap(sql,args=[]){
  return {
    bind(...values){return wrap(sql,values);},
    async first(){return db.prepare(sql).get(...args)||null;},
    async all(){return {results:db.prepare(sql).all(...args)};},
    async run(){const r=db.prepare(sql).run(...args);return {meta:{changes:Number(r.changes)}};},
    sql,args
  };
}
const D1={prepare(sql){return wrap(sql);},async batch(statements){
  db.exec("BEGIN");try{const result=statements.map(s=>{
    const stmt=db.prepare(s.sql);
    if(/^\s*SELECT/i.test(s.sql))return {results:stmt.all(...s.args)};
    const v=stmt.run(...s.args);return {results:[],meta:{changes:Number(v.changes)}};
  });db.exec("COMMIT");return result;}catch(e){db.exec("ROLLBACK");throw e;}
}};
const env={DB:D1,ADMIN_PASSWORD:"local-test-only-not-production",ASSETS:{fetch:()=>new Response("static")}};
const origin="https://fashion.example.invalid";
function req(path,method="GET",data,session="",ip="192.0.2.1",source=origin){
  const headers={"CF-Connecting-IP":ip};
  if(data!==undefined){headers["Content-Type"]="application/json";headers.Origin=source;}
  if(session)headers.Cookie=session;
  return worker.fetch(new Request(origin+path,{method,headers,body:data===undefined?undefined:JSON.stringify(data)}),env);
}
assert.equal((await req("/api/admin/dashboard")).status,401);
assert.equal((await req("/admin/")).status,303);
assert.equal((await req("/api/auth/login","POST",{username:"Teya",password:"wrong"})).status,401);
const log=await req("/api/auth/login","POST",{username:"teya",password:env.ADMIN_PASSWORD});
assert.equal(log.status,200);
const full=log.headers.get("set-cookie");assert.match(full,/HttpOnly/);assert.match(full,/Secure/);assert.match(full,/SameSite=Lax/);
const session=full.split(";")[0];
assert.equal((await req("/admin/","GET",undefined,session)).status,200);
assert.equal((await req("/api/admin/dashboard","GET",undefined,session)).status,200);
assert.equal((await req("/api/admin/status","PUT",{opening_override:"open"},session,"192.0.2.1","https://other.invalid")).status,403);
assert.equal((await req("/api/admin/status","PUT",{opening_override:"open"},session)).status,200);
assert.equal((await (await req("/api/status")).json()).status,"open");
assert.equal((await req("/api/admin/hours","PUT",{hours:[{weekday:1,start_minute:480,end_minute:720}]},session)).status,200);
assert.equal((await req("/api/admin/hours","PUT",{hours:[{weekday:1,start_minute:480,end_minute:720},{weekday:1,start_minute:600,end_minute:800}]},session)).status,400);
assert.equal(db.prepare("SELECT count(*) as n FROM weekly_hours").get().n,1);
assert.equal((await req("/api/admin/services/corte-masculino","PUT",{name:"Corte de hombre",description:"",price_cop:10000,duration_minutes:30,active:true},session)).status,200);
const catalog=await (await req("/api/services")).json();assert.equal(catalog.services.find(x=>x.id==="corte-masculino").price_cop,10000);
// Owner appointment scheduling, cancellation, blocks, and public privacy gate.
const start=Math.floor((Date.now()/1000-18000)/86400)*86400+18000+2*86400+9*3600;
const contact={service_id:"corte-masculino",starts_at:start,customer_name:"Cliente de prueba",customer_email:"testing@example.invalid",customer_phone:""};
assert.equal((await req("/api/admin/appointments","POST",contact)).status,401);
const created=await req("/api/admin/appointments","POST",contact,session);
assert.equal(created.status,201);
const booking=(await created.json()).id;
assert.equal((await req("/api/admin/appointments","POST",{...contact,starts_at:start+600},session)).status,409);
assert.equal((await req("/api/admin/blocks","POST",{starts_at:start,ends_at:start+1800,reason:"Test"},session)).status,409);
const move=await req("/api/admin/appointments/"+booking,"PUT",{...contact,starts_at:start+3600},session);
assert.equal(move.status,200);
const block=await req("/api/admin/blocks","POST",{starts_at:start,ends_at:start+1800,reason:"Test"},session);
assert.equal(block.status,201);
const blockId=(await block.json()).id;
assert.equal((await req("/api/admin/appointments","POST",contact,session)).status,409);
const editBlockPath="/api/admin/blocks/"+blockId;
assert.equal((await req(editBlockPath,"PUT",{starts_at:start,ends_at:start+7200,reason:"Conflicto"},session)).status,409);
assert.equal((await req(editBlockPath,"PUT",{starts_at:start,ends_at:start+2100,reason:"Descanso"},session)).status,200);
assert.equal(db.prepare("SELECT ends_at FROM availability_blocks WHERE id=?").get(blockId).ends_at,start+2100);
assert.equal((await req(editBlockPath,"PUT",{starts_at:start,ends_at:start+2400,reason:"Privado"})).status,401);
const ownerDate=new Date((start-18000)*1000).toISOString().slice(0,10);
const ownerMonday=new Date(Date.parse(ownerDate+"T00:00:00Z")-((new Date(ownerDate+"T00:00:00Z").getUTCDay()+6)%7)*86400000).toISOString().slice(0,10);
const privateWeekPath="/api/admin/week?date="+ownerMonday;
assert.equal((await req(privateWeekPath)).status,401);
const privateWeek=await (await req(privateWeekPath,"GET",undefined,session)).json();
assert.equal(privateWeek.appointments.find(a=>a.id===booking).customer_email,contact.customer_email);
assert.equal(privateWeek.blocks.find(b=>b.id===blockId).reason,"Descanso");
assert.equal((await req("/api/admin/week?date=2026-02-30","GET",undefined,session)).status,400);
const publicWeek=await (await req("/api/week?date="+ownerMonday)).json();
assert.ok(!JSON.stringify(publicWeek).includes(contact.customer_email));
assert.ok(!JSON.stringify(publicWeek).includes("Descanso"));
assert.equal((await req("/api/admin/blocks/"+blockId,"DELETE",{},session)).status,200);
const wholeDay=Math.floor((start-18000)/86400)*86400+18000;
assert.equal((await req("/api/admin/blocks","POST",{starts_at:wholeDay,ends_at:wholeDay+86400,reason:"Día cerrado"},session)).status,409);
const emptyDay=wholeDay+2*86400;
const dayBlock=await req("/api/admin/blocks","POST",{starts_at:emptyDay,ends_at:emptyDay+86400,reason:"Día cerrado"},session);
assert.equal(dayBlock.status,201);
const dayBlockId=(await dayBlock.json()).id;
const emptyDate=new Date((emptyDay-18000)*1000).toISOString().slice(0,10);
const emptyMonday=new Date(Date.parse(emptyDate+"T00:00:00Z")-((new Date(emptyDate+"T00:00:00Z").getUTCDay()+6)%7)*86400000).toISOString().slice(0,10);
const dayWeek=await (await req("/api/admin/week?date="+emptyMonday,"GET",undefined,session)).json();
assert.equal(dayWeek.blocks.find(b=>b.id===dayBlockId).ends_at,emptyDay+86400);
assert.equal((await req("/api/admin/blocks/"+dayBlockId,"DELETE",{},session)).status,200);
assert.equal((await req("/api/admin/appointments/"+booking,"DELETE",{},session)).status,200);
assert.equal((await req("/api/admin/appointments","POST",{...contact,starts_at:start+3600},session)).status,201);
const appointments=await (await req("/api/admin/appointments","GET",undefined,session)).json();
assert.equal(appointments.appointments.length,2);
assert.equal((await req("/api/admin/appointments")).status,401);
const futureDate=new Date((start-5*3600)*1000).toISOString().slice(0,10);
const publicSlots=await (await req("/api/availability?service=corte-masculino&date="+futureDate)).json();
assert.equal(publicSlots.enabled,false);assert.equal(publicSlots.slots.length,0);
const weekday=new Date(futureDate+"T00:00:00Z").getUTCDay()||7;
await req("/api/admin/hours","PUT",{hours:[{weekday,start_minute:480,end_minute:720}]},session);
const ownerSlots=await (await req("/api/admin/availability?service=corte-masculino&date="+futureDate,"GET",undefined,session)).json();
assert.ok(ownerSlots.slots.length>0);
assert.ok(ownerSlots.slots.every(s=>!(s.starts_at<start+5400&&s.ends_at>start+3600)));

// Google OAuth and calendar synchronization: use a mock provider; no actual emails.
env.GOOGLE_CLIENT_ID="test-client";env.GOOGLE_CLIENT_SECRET="test-secret";
env.CALENDAR_TOKEN_KEY="test-encryption-key-not-for-production-000";
env.GOOGLE_REDIRECT_URI=origin+"/api/google/callback";
const remoteEvents=new Map(),googleMutations=[];
const originalFetch=globalThis.fetch;
globalThis.fetch=async (url,opts={})=>{
  const u=new URL(url),method=opts.method||"GET";
  if(u.hostname==="oauth2.googleapis.com")return Response.json({access_token:"mock-access",refresh_token:"mock-refresh",scope:"https://www.googleapis.com/auth/calendar.app.created"});
  assert.equal(u.hostname,"www.googleapis.com");
  if(u.pathname==="/calendar/v3/calendars"&&method==="POST")return Response.json({id:"calendar@test.invalid"});
  const match=u.pathname.match(/\/events(?:\/([a-f0-9]+))?$/);
  assert.ok(match);
  const id=match[1];
  if(method==="GET")return remoteEvents.has(id)?Response.json(remoteEvents.get(id)):new Response(null,{status:404});
  assert.equal(u.searchParams.get("sendUpdates"),"all");googleMutations.push(method);
  if(method==="POST"){const data=JSON.parse(opts.body);remoteEvents.set(data.id,data);return Response.json(data);}
  if(method==="PATCH"){const data=JSON.parse(opts.body);remoteEvents.set(id,{...remoteEvents.get(id),...data});return Response.json(data);}
  if(method==="DELETE"){remoteEvents.delete(id);return new Response(null,{status:204});}
  throw Error("Unexpected Google request");
};
try{
  const connect=await req("/api/admin/calendar/connect","POST",{},session);
  assert.equal(connect.status,200);
  const consent=new URL((await connect.json()).url);assert.equal(consent.hostname,"accounts.google.com");
  const state=consent.searchParams.get("state");assert.ok(state);assert.equal(consent.searchParams.get("access_type"),"offline");
  const callback=await req("/api/google/callback?state="+encodeURIComponent(state)+"&code=mock","GET",undefined,session);
  assert.equal(callback.status,303);assert.match(callback.headers.get("Location"),/calendar=connected/);
  assert.notEqual(db.prepare("SELECT refresh_cipher FROM google_calendar_connection").get().refresh_cipher,"mock-refresh");
  const replay=await req("/api/google/callback?state="+encodeURIComponent(state)+"&code=mock","GET",undefined,session);
  assert.match(replay.headers.get("Location"),/calendar=session/);
  assert.equal(db.prepare("SELECT count(*) n FROM calendar_sync_jobs").get().n,0);
  const fresh=await req("/api/admin/appointments","POST",{...contact,starts_at:start+10800,duration_minutes:45},session);assert.equal(fresh.status,201);
  const freshId=(await fresh.json()).id;
  const sync=await req("/api/admin/calendar/sync","POST",{},session);assert.equal(sync.status,200);assert.equal((await sync.json()).processed,1);
  assert.equal(remoteEvents.size,1);assert.equal(googleMutations.join(","),"POST");
  await req("/api/admin/calendar/sync","POST",{},session);assert.equal(googleMutations.join(","),"POST");
  assert.equal(Date.parse([...remoteEvents.values()][0].end.dateTime)/1000,start+10800+45*60);
  assert.equal((await req("/api/admin/appointments/"+freshId,"PUT",{...contact,starts_at:start+14400,duration_minutes:75},session)).status,200);
  await req("/api/admin/calendar/sync","POST",{},session);assert.equal(googleMutations.join(","),"POST,PATCH");
  assert.equal(Date.parse([...remoteEvents.values()][0].end.dateTime)/1000,start+14400+75*60);
  await req("/api/admin/appointments/"+freshId,"DELETE",{},session);
  await req("/api/admin/calendar/sync","POST",{},session);assert.equal(googleMutations.join(","),"POST,PATCH,DELETE");assert.equal(remoteEvents.size,0);

// Public form preview: the logged-in owner can book a real test row but never queue an invitation.
const config=await (await req("/api/booking/config","GET",undefined,session)).json();assert.equal(config.mode,"test");
assert.equal((await (await req("/api/booking/config")).json()).mode,"closed");
const freshSlots=await (await req("/api/availability?service=corte-masculino&date="+futureDate,"GET",undefined,session)).json();
const testId=crypto.randomUUID(),testStart=freshSlots.slots.find(s=>freshSlots.slots.some(t=>t.starts_at===s.starts_at+1800)).starts_at;
const testBody={mode:"test",request_id:testId,service_id:"corte-masculino",starts_at:testStart};
assert.equal((await req("/api/booking","POST",testBody)).status,403);
const preview=await req("/api/booking","POST",testBody,session);
assert.equal(preview.status,201);assert.equal((await preview.json()).invitation,"not_sent");
assert.equal(db.prepare("SELECT is_test FROM appointments WHERE id=?").get(testId).is_test,1);
assert.equal(db.prepare("SELECT count(*) n FROM calendar_sync_jobs WHERE appointment_id=?").get(testId).n,0);
assert.equal((await req("/api/booking","POST",testBody,session)).status,200);
assert.equal((await req("/api/booking","POST",{...testBody,request_id:crypto.randomUUID()},session)).status,409);

const weekDate=new Date(Date.parse(futureDate+"T00:00:00Z")-(weekday-1)*86400000).toISOString().slice(0,10);
const weekPath="/api/week?service=corte-masculino&date="+weekDate;
const weekResponse=await req(weekPath);assert.equal(weekResponse.status,200);
const weekly=await weekResponse.json();
assert.equal(weekly.days.length,7);
const weeklyCells=weekly.rows.flatMap(row=>row.cells);
assert.equal(weeklyCells.find(c=>c.starts_at===testStart).status,"busy");
assert.ok(weeklyCells.some(c=>c.status==="available"));
assert.ok(weeklyCells.some(c=>c.status==="closed"));
assert.ok(!JSON.stringify(weekly).includes("prueba@example.invalid"));
assert.equal((await req("/api/week?date=2026-02-30")).status,400);
const ownerAvailable=await (await req("/api/availability?service=corte-masculino&date="+futureDate,"GET",undefined,session)).json();
assert.deepEqual(weekly.rows.map(r=>r.cells[weekday-1]).filter(c=>c.status==="available").map(c=>c.starts_at),ownerAvailable.slots.map(s=>s.starts_at));
// Resize a particular appointment; duration of the catalog service stays unchanged.
const testContact={...contact,starts_at:testStart,customer_name:"Prueba de agenda",customer_email:"prueba@example.invalid"};
const resizePath="/api/admin/appointments/"+testId;
const resizeBlock=await req("/api/admin/blocks","POST",{starts_at:testStart+1800,ends_at:testStart+2700,reason:"Test resize"},session);
assert.equal(resizeBlock.status,201);
assert.equal((await req(resizePath,"PUT",{...testContact,duration_minutes:45},session)).status,409);
assert.equal(db.prepare("SELECT duration_minutes FROM appointments WHERE id=?").get(testId).duration_minutes,30);
assert.equal((await req("/api/admin/blocks/"+(await resizeBlock.json()).id,"DELETE",{},session)).status,200);
assert.equal((await req(resizePath,"PUT",{...testContact,duration_minutes:721},session)).status,400);
assert.equal((await req(resizePath,"PUT",{...testContact,duration_minutes:45},session)).status,200);
const expanded=await (await req(weekPath)).json();
assert.equal(expanded.rows.flatMap(r=>r.cells).find(c=>c.starts_at===testStart+1800).status,"busy");
assert.equal((await req(resizePath,"PUT",{...testContact,duration_minutes:15},session)).status,200);
const shortened=await (await req(weekPath)).json();
assert.equal(shortened.rows.flatMap(r=>r.cells).find(c=>c.starts_at===testStart+900).status,"available");
assert.equal(db.prepare("SELECT duration_minutes FROM services WHERE id='corte-masculino'").get().duration_minutes,30);
assert.equal(db.prepare("SELECT count(*) n FROM calendar_sync_jobs WHERE appointment_id=?").get(testId).n,0);
assert.equal((await req("/api/admin/appointments/"+testId,"DELETE",{},session)).status,200);
const afterCancel=await (await req(weekPath)).json();
assert.equal(afterCancel.rows.flatMap(r=>r.cells).find(c=>c.starts_at===testStart).status,"available");

assert.equal((await req("/api/admin/booking","PUT",{enabled:true,contact:""},session)).status,400);
assert.equal((await req("/api/admin/booking","PUT",{enabled:true,contact:"contact@example.invalid"},session)).status,200);
assert.equal((await (await req("/api/booking/config")).json()).mode,"live");
const liveBody={mode:"live",request_id:crypto.randomUUID(),service_id:"corte-masculino",starts_at:testStart,customer_name:"Prueba",customer_email:"example@example.invalid",accepted:true};
assert.equal((await req("/api/booking","POST",{...liveBody,accepted:false})).status,400);
assert.equal((await req("/api/booking","POST",{...liveBody,expected_duration_minutes:45})).status,409);
const live=await req("/api/booking","POST",{...liveBody,expected_duration_minutes:30});assert.equal(live.status,201);assert.equal((await live.json()).invitation,"pending");
assert.equal(db.prepare("SELECT count(*) n FROM calendar_sync_jobs WHERE appointment_id=?").get(liveBody.request_id).n,1);
assert.equal((await req("/api/booking","POST",{...liveBody,request_id:crypto.randomUUID()})).status,409);
assert.equal((await req("/api/admin/booking","PUT",{enabled:false,contact:"contact@example.invalid"},session)).status,200);
assert.equal((await req("/api/booking","POST",{...liveBody,request_id:crypto.randomUUID()})).status,409);

}finally{globalThis.fetch=originalFetch;}
assert.equal((await req("/api/auth/logout","POST",{},session)).status,200);
assert.equal((await req("/api/admin/dashboard","GET",undefined,session)).status,401);
for(let i=0;i<8;i++)assert.equal((await req("/api/auth/login","POST",{username:"Teya",password:"wrong"},"","192.0.2.2")).status,401);
assert.equal((await req("/api/auth/login","POST",{username:"Teya",password:env.ADMIN_PASSWORD},"","192.0.2.2")).status,429);
console.log("Pruebas superadas: autenticación, citas, bloqueos, OAuth simulado, creación/modificación/cancelación de evento sin duplicados calendario semanal y ampliación/reducción de citas.");
