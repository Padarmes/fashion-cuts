import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import worker from "../src/worker.js";

const db=new DatabaseSync(":memory:");
db.exec("PRAGMA foreign_keys=ON");
for(const file of ["0001_initial.sql","0002_admin_auth.sql"])db.exec(readFileSync(new URL("../migrations/"+file,import.meta.url),"utf8"));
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
const full=log.headers.get("set-cookie");assert.match(full,/HttpOnly/);assert.match(full,/Secure/);assert.match(full,/SameSite=Strict/);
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
assert.equal((await req("/api/auth/logout","POST",{},session)).status,200);
assert.equal((await req("/api/admin/dashboard","GET",undefined,session)).status,401);
for(let i=0;i<8;i++)assert.equal((await req("/api/auth/login","POST",{username:"Teya",password:"wrong"},"","192.0.2.2")).status,401);
assert.equal((await req("/api/auth/login","POST",{username:"Teya",password:env.ADMIN_PASSWORD},"","192.0.2.2")).status,429);
console.log("Autenticación, autorización, cookie, CSRF, límite de intentos, edición y cierre de sesión: pruebas superadas.");
