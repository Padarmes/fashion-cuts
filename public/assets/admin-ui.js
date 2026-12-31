"use strict";
const $=id=>document.getElementById(id),days=["Lunes","Martes","Miércoles","Jueves","Viernes","Sábado","Domingo"];
function el(tag,text,attrs={}){
  const node=document.createElement(tag);if(text!==undefined)node.textContent=text;
  for(const [key,val] of Object.entries(attrs))node[key]=val;
  return node;
}
async function api(path,method="GET",body){
  const response=await fetch(path,{method,credentials:"same-origin",headers:body?{"Content-Type":"application/json"}:{},body:body?JSON.stringify(body):undefined});
  if(response.status===401){location.replace("/iniciar/");throw Error("Sesión expirada.");}
  const data=await response.json();if(!response.ok)throw Error(data.error||"No fue posible guardar.");return data;
}
async function action(button,status,fn){
  button.disabled=true;status.textContent="Guardando…";
  try{await fn();status.textContent="Guardado.";}catch(e){status.textContent=e.message;}finally{button.disabled=false;}
}
function label(name,input){const node=el("label",name);node.append(input);return node;}
function minuteText(n){return String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");}
function parseMinute(value){const match=/^(\d\d):(\d\d)$/.exec(value);return match?Number(match[1])*60+Number(match[2]):NaN;}
function hourRow(r={}){
  const wrap=el("div",undefined,{className:"hour-row"});
  const day=el("select",undefined,{className:"day"});days.forEach((name,i)=>day.append(el("option",name,{value:i+1})));day.value=r.weekday||1;
  const start=el("input",undefined,{type:"time",className:"start",value:r.start_minute===undefined?"":minuteText(r.start_minute),required:true});
  const end=el("input",undefined,{type:"time",className:"end",value:r.end_minute===undefined?"":minuteText(r.end_minute),required:true});
  const del=el("button","Quitar",{type:"button",className:"button secondary"});del.addEventListener("click",()=>wrap.remove());
  wrap.append(label("Día",day),label("Desde",start),label("Hasta",end),del);$("hours").append(wrap);
}
function serviceForm(s){
  const form=el("form",undefined,{className:"service-form"});
  const fields=el("div",undefined,{className:"service-fields"});
  const name=el("input",undefined,{value:s.name,required:true,maxLength:100});
  const description=el("textarea",undefined,{value:s.description,maxLength:1000});
  const duration=el("input",undefined,{type:"number",min:5,max:720,value:s.duration_minutes??"",step:1,placeholder:"Sin definir"});
  const price=el("input",undefined,{type:"number",min:0,max:100000000,value:s.price_cop??"",step:1,placeholder:"Sin definir"});
  const active=el("input",undefined,{type:"checkbox",checked:Boolean(s.active)});
  const activeLabel=el("label","Visible en la página");activeLabel.prepend(active);
  const button=el("button","Guardar servicio",{className:"button",type:"submit"});
  const status=el("p","",{className:"form-message"});status.setAttribute("role","status");
  fields.append(label("Nombre",name),label("Duración (min)",duration),label("Precio (COP)",price));
  form.append(fields,label("Descripción",description),activeLabel,button,status);
  form.addEventListener("submit",e=>{e.preventDefault();action(button,status,()=>api("/api/admin/services/"+encodeURIComponent(s.id),"PUT",{name:name.value,description:description.value,duration_minutes:duration.value===""?null:Number(duration.value),price_cop:price.value===""?null:Number(price.value),active:active.checked}));});
  $("services").append(form);
}
$("logout").addEventListener("click",async()=>{try{await api("/api/auth/logout","POST",{});location.replace("/iniciar/");}catch(e){$("dashboard-message").textContent=e.message;}});
$("status-form").addEventListener("submit",e=>{e.preventDefault();action(e.submitter,$("status-message"),()=>api("/api/admin/status","PUT",{opening_override:$("opening").value}));});
$("add-hour").addEventListener("click",()=>hourRow());
$("save-hours").addEventListener("click",()=>action($("save-hours"),$("hours-message"),()=>{
  const hours=[...document.querySelectorAll(".hour-row")].map(r=>({weekday:Number(r.querySelector(".day").value),start_minute:parseMinute(r.querySelector(".start").value),end_minute:parseMinute(r.querySelector(".end").value)}));
  if(hours.some(r=>!Number.isFinite(r.start_minute)||!Number.isFinite(r.end_minute)))throw Error("Completa todos los horarios.");
  return api("/api/admin/hours","PUT",{hours});
}));
(async()=>{
  try{
    const data=await api("/api/admin/dashboard");
    $("opening").value=data.settings.opening_override;
    data.hours.forEach(hourRow);data.services.forEach(serviceForm);
    if(data.appointments.length)for(const a of data.appointments){
      const item=el("div",undefined,{className:"appointment"});item.append(el("strong",a.customer_name),el("p",a.service_name+" · "+new Date(a.starts_at*1000).toLocaleString("es-CO",{timeZone:"America/Bogota"})+" · "+a.status));$("appointments").append(item);
    }
    $("dashboard-message").textContent="";$("dashboard").hidden=false;
  }catch(e){$("dashboard-message").textContent=e.message;}
})();
