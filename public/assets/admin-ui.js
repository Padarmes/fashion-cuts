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
    await Promise.all([refreshAppointments(),refreshBlocks(),refreshCalendar(),refreshBookingSettings()]);
    $("dashboard-message").textContent="";$("dashboard").hidden=false;
  }catch(e){$("dashboard-message").textContent=e.message;}
})();


// Manage owner-created and existing appointments. The server validates authorization and overlaps.
let editingAppointment=null;
const localDateTime=seconds=>new Date((seconds-5*3600)*1000).toISOString().slice(0,16);
const utcSeconds=value=>Math.floor(Date.parse(value+":00-05:00")/1000);
const dateLabel=seconds=>new Date(seconds*1000).toLocaleString("es-CO",{timeZone:"America/Bogota",dateStyle:"medium",timeStyle:"short"});
const states={confirmed:"Confirmada",cancelled:"Cancelada",completed:"Completada",no_show:"No asistió"};
async function refreshAppointments(){
  const result=await api("/api/admin/appointments");
  const target=$("appointments");target.replaceChildren();
  $("appointment-info").textContent=result.appointments.length?"":"No hay citas registradas.";
  for(const a of result.appointments){
    const card=el("article",undefined,{className:"appointment"});
    const headline=el("div",undefined,{className:"owner-heading"});
    headline.append(el("strong",a.is_test?"Prueba · "+a.customer_name:a.customer_name),el("span",states[a.status]||a.status,{className:"appointment-badge "+a.status}));
    card.append(headline,el("p",a.service_name+" · "+a.duration_minutes+" min · "+dateLabel(a.starts_at)+" – "+new Date(a.ends_at*1000).toLocaleTimeString("es-CO",{timeZone:"America/Bogota",hour:"numeric",minute:"2-digit"})),el("p",a.customer_email+(a.customer_phone?" · "+a.customer_phone:"")));
    if(a.status==="confirmed"){
      const controls=el("div",undefined,{className:"owner-actions"});
      const edit=el("button","Editar / reprogramar",{className:"button secondary",type:"button"});
      edit.addEventListener("click",()=>openAppointment(a).catch(e=>$("appointment-info").textContent=e.message));
      const cancel=el("button","Cancelar cita",{className:"button secondary danger",type:"button"});
      cancel.addEventListener("click",async()=>{
        if(!window.confirm("¿Cancelar esta cita? Se liberará su horario."))return;
        cancel.disabled=true;
        try{await api("/api/admin/appointments/"+a.id,"DELETE",{});await refreshAppointments();$("appointment-info").textContent="Cita cancelada.";}
        catch(e){$("appointment-info").textContent=e.message;cancel.disabled=false;}
      });
      controls.append(edit,cancel);card.append(controls);
    }
    target.append(card);
  }
}
async function openAppointment(a=null){
  const data=await api("/api/admin/dashboard");
  editingAppointment=a;
  const select=$("a-service");select.replaceChildren(new Option("Seleccionar servicio",""));
  for(const service of data.services.filter(s=>s.active&&s.duration_minutes||s.id===a?.service_id)){
    const option=new Option(service.name+" · "+(service.duration_minutes??a?.duration_minutes)+" min",service.id);
    option.dataset.duration=service.duration_minutes??a?.duration_minutes??"";select.add(option);
  }
  if(a&&!Array.from(select.options).some(o=>o.value===a.service_id))select.add(new Option(a.service_name,a.service_id));
  select.value=a?.service_id||"";
  $("appointment-title").textContent=a?"Editar cita":"Nueva cita";
  $("a-start").value=a?localDateTime(a.starts_at):"";
  $("a-duration").value=a?.duration_minutes??"";updateEndPreview();
  $("a-start").min=a?"":localDateTime(Math.floor(Date.now()/60000)*60);
  $("a-name").value=a?.customer_name||"";$("a-email").value=a?.customer_email||"";$("a-phone").value=a?.customer_phone||"";
  $("appointment-form-message").textContent=select.options.length===1?"Configura primero la duración de un servicio.":"";
  $("appointment-dialog").showModal();
}
function updateEndPreview(){
  const start=utcSeconds($("a-start").value),duration=Number($("a-duration").value);
  $("a-end-preview").textContent=Number.isFinite(start)&&Number.isInteger(duration)&&duration>=5&&duration<=720?"Termina: "+dateLabel(start+duration*60):"";
}
$("a-service").addEventListener("change",()=>{
  const select=$("a-service");
  $("a-duration").value=select.value===editingAppointment?.service_id?editingAppointment.duration_minutes:select.selectedOptions[0]?.dataset.duration||"";
  updateEndPreview();
});
$("a-start").addEventListener("input",updateEndPreview);
$("a-duration").addEventListener("input",updateEndPreview);
$("new-appointment").addEventListener("click",()=>openAppointment().catch(e=>$("appointment-info").textContent=e.message));
$("appointment-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.submitter,message=$("appointment-form-message");button.disabled=true;message.textContent="Guardando…";
  try{
    const body={service_id:$("a-service").value,starts_at:utcSeconds($("a-start").value),duration_minutes:Number($("a-duration").value),customer_name:$("a-name").value,customer_email:$("a-email").value,customer_phone:$("a-phone").value};
    if(!Number.isFinite(body.starts_at))throw Error("Fecha inválida.");
    await api(editingAppointment?"/api/admin/appointments/"+editingAppointment.id:"/api/admin/appointments",editingAppointment?"PUT":"POST",body);
    $("appointment-dialog").close();await refreshAppointments();$("appointment-info").textContent="Cita guardada. Comprueba el estado de Google Calendar.";
  }catch(e){message.textContent=e.message;}finally{button.disabled=false;}
});
async function refreshBlocks(){
  const result=await api("/api/admin/blocks");$("blocks").replaceChildren();
  $("block-message").textContent=result.blocks.length?"":"No hay bloqueos futuros.";
  for(const b of result.blocks){
    const card=el("article",undefined,{className:"appointment"});
    card.append(el("strong",dateLabel(b.starts_at)+" – "+dateLabel(b.ends_at)),el("p",b.reason||"Horario bloqueado"));
    const button=el("button","Quitar bloqueo",{className:"button secondary",type:"button"});
    button.addEventListener("click",async()=>{
      if(!window.confirm("¿Liberar este intervalo?"))return;
      button.disabled=true;try{await api("/api/admin/blocks/"+b.id,"DELETE",{});await refreshBlocks();}catch(e){$("block-message").textContent=e.message;button.disabled=false;}
    });
    card.append(button);$("blocks").append(card);
  }
}
$("new-block").addEventListener("click",()=>{
  $("block-form").reset();$("block-form-message").textContent="";$("block-dialog").showModal();
});
$("block-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.submitter,message=$("block-form-message");button.disabled=true;message.textContent="Guardando…";
  try{
    const starts_at=utcSeconds($("b-start").value),ends_at=utcSeconds($("b-end").value);
    if(!Number.isFinite(starts_at)||!Number.isFinite(ends_at))throw Error("Completa ambas fechas.");
    await api("/api/admin/blocks","POST",{starts_at,ends_at,reason:$("b-reason").value});
    $("block-dialog").close();await refreshBlocks();$("block-message").textContent="Horario bloqueado.";
  }catch(e){message.textContent=e.message;}finally{button.disabled=false;}
});

async function refreshCalendar(){
  const data=await api("/api/admin/calendar");
  $("calendar-connect").disabled=!data.configured;
  $("calendar-connect").textContent=data.connected?"Volver a autorizar":"Conectar Google Calendar";
  $("calendar-import").hidden=!data.connected;$("calendar-sync").hidden=!data.connected;
  $("calendar-info").textContent=!data.configured?"Configura las credenciales de Google en Cloudflare.":data.connected?"Conectado · "+data.pending+" cambios pendientes"+(data.errors?" · "+data.errors+" con reintento pendiente":""):"Aún no conectado.";
}
$("calendar-connect").addEventListener("click",async()=>{
  const btn=$("calendar-connect");btn.disabled=true;
  try{const data=await api("/api/admin/calendar/connect","POST",{});location.assign(data.url);}
  catch(e){$("calendar-info").textContent=e.message;btn.disabled=false;}
});
$("calendar-import").addEventListener("click",async()=>{
  if(!window.confirm("¿Sincronizar las citas confirmadas futuras que aún no se han encolado? Google enviará invitaciones a sus correos."))return;
  try{const data=await api("/api/admin/calendar/import","POST",{});await refreshCalendar();$("calendar-info").textContent+=" · "+data.queued+" citas agregadas a la cola.";}catch(e){$("calendar-info").textContent=e.message;}
});
$("calendar-sync").addEventListener("click",async()=>{
  const btn=$("calendar-sync");btn.disabled=true;
  try{await api("/api/admin/calendar/sync","POST",{});await refreshCalendar();}catch(e){$("calendar-info").textContent=e.message;}finally{btn.disabled=false;}
});
const calendarResult=new URLSearchParams(location.search).get("calendar");
if(calendarResult){
  const messages={connected:"Google Calendar conectado.",cancelled:"Autorización cancelada.",session:"Vuelve a iniciar sesión y conectar Google.",authorization:"No se pudo autorizar Google. Revisa la configuración.",wrong_account:"Autoriza con la misma cuenta que creó el calendario."};
  history.replaceState(null,"",location.pathname);
  setTimeout(()=>{const info=$("calendar-info");if(info)info.textContent=messages[calendarResult]||"Revisa la conexión.";},1000);
}
 
async function refreshBookingSettings(){
  const data=await api("/api/admin/booking");
  $("booking-contact-email").value=data.contact||"";
  $("booking-enabled").checked=data.enabled;
}
$("booking-settings").addEventListener("submit",event=>{
  event.preventDefault();action(event.submitter,$("booking-settings-message"),()=>api("/api/admin/booking","PUT",{contact:$("booking-contact-email").value,enabled:$("booking-enabled").checked}));
});
