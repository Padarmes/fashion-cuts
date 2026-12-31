import {bookingConfig,book} from "./booking.js";
import {oauthCallback,syncPending} from "./calendar.js";
import {availability,weekCalendar} from "./appointments.js";
import {adminApi,authorized,json,publicStatus,ownerSessionHash,body} from "./admin.js";
async function health(db){
  const result=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('business_settings','services','weekly_hours','appointments','availability_blocks')").all();
  const state=await db.prepare("SELECT id FROM business_settings WHERE id=1").first();
  return result.results.length===5&&state?json({status:"ready",database:"connected"}):json({status:"initializing"},503);
}
export default {
  async scheduled(_event,env,ctx){ctx.waitUntil(syncPending(env).catch(()=>console.error("Calendar sync will retry")));},
  async fetch(request,env){
    const url=new URL(request.url), path=url.pathname;
    try{
      if(path==="/admin"||path.startsWith("/admin/")){
        if(!await authorized(request,env))return Response.redirect(new URL("/iniciar/",url).href,303);
        const response=await env.ASSETS.fetch(request);
        const result=new Response(response.body,response);
        result.headers.set("Cache-Control","no-store");
        result.headers.set("X-Robots-Tag","noindex, nofollow");
        return result;
      }
      if(!path.startsWith("/api/"))return env.ASSETS.fetch(request);
      if(path==="/api/google/callback"&&request.method==="GET")return await oauthCallback(request,env,await ownerSessionHash(request,env));
      if(path.startsWith("/api/auth/")||path.startsWith("/api/admin/"))return await adminApi(request,env,path);
      if(path==="/api/booking"&&request.method==="POST"){
        if(request.headers.get("Origin")!==url.origin)return json({error:"Solicitud no permitida."},403);
        return await book(env,await body(request),await authorized(request,env),request.headers.get("CF-Connecting-IP")||"unknown");
      }
      if(request.method!=="GET")return json({error:"Método no permitido"},405,{Allow:"GET"});
      if(!env.DB)return json({status:"initializing"},503);
      if(path==="/api/health")return await health(env.DB);
      if(path==="/api/booking/config")return await bookingConfig(env,await authorized(request,env));
      if(path==="/api/availability")return await availability(env.DB,url.searchParams,await authorized(request,env));
      if(path==="/api/week")return await weekCalendar(env.DB,url.searchParams);
      if(path==="/api/status")return await publicStatus(env);
      if(path==="/api/services"){
        const data=await env.DB.prepare("SELECT id,name,category,description,duration_minutes,price_cop FROM services WHERE active=1 ORDER BY display_order,name").all();
        return json({services:data.results});
      }
      return json({error:"Ruta no encontrada"},404);
    }catch(error){
      if(error?.message==="invalid_body")return json({error:"Datos inválidos."},400);
      console.error("Worker request failed",error?.name||"Error");
      return json({error:"Servicio temporalmente no disponible."},503);
    }
  },
};
