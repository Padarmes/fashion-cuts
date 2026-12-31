import {formatDuration,durationLabel,parseDuration} from "./duration.js";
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
  const duration=el("input",undefined,{type:"text",value:formatDuration(s.duration_minutes),placeholder:"Ej. 1:30",maxLength:5,pattern:"[0-9]{1,2}(:[0-5][0-9])?",title:"Horas:minutos, de 0:05 a 12:00"});
  duration.addEventListener("blur",()=>{const value=parseDuration(duration.value);if(Number.isFinite(value))duration.value=formatDuration(value);});
  const price=el("input",undefined,{type:"number",min:0,max:100000000,value:s.price_cop??"",step:1,placeholder:"Sin definir"});
  const active=el("input",undefined,{type:"checkbox",checked:Boolean(s.active)});
  const activeLabel=el("label","Visible en la página");activeLabel.prepend(active);
  const button=el("button","Guardar servicio",{className:"button",type:"submit"});
  const status=el("p","",{className:"form-message"});status.setAttribute("role","status");
  fields.append(label("Nombre",name),label("Duración (h:mm)",duration),label("Precio (COP)",price));
  form.append(fields,label("Descripción",description),activeLabel,button,status);
  form.addEventListener("submit",e=>{
    e.preventDefault();
    const minutes=duration.value.trim()===""?null:parseDuration(duration.value);
    if(minutes!==null&&!Number.isFinite(minutes)){status.textContent="Introduce una duración entre 0:05 y 12:00 (horas:minutos).";duration.focus();return;}
    duration.value=minutes===null?"":formatDuration(minutes);
    action(button,status,()=>api("/api/admin/services/"+encodeURIComponent(s.id),"PUT",{name:name.value,description:description.value,duration_minutes:minutes,price_cop:price.value===""?null:Number(price.value),active:active.checked}));
  });
  $("services").append(form);
}
$("logout").addEventListener("click",async()=>{try{await api("/api/auth/logout","POST",{});location.replace("/iniciar/");}catch(e){$("dashboard-message").textContent=e.message;}});
$("status-form").addEventListener("submit",e=>{e.preventDefault();action(e.submitter,$("status-message"),()=>api("/api/admin/status","PUT",{opening_override:$("opening").value}));});
$("add-hour").addEventListener("click",()=>hourRow());
$("save-hours").addEventListener("click",()=>action($("save-hours"),$("hours-message"),async()=>{
  const hours=[...document.querySelectorAll(".hour-row")].map(r=>({weekday:Number(r.querySelector(".day").value),start_minute:parseMinute(r.querySelector(".start").value),end_minute:parseMinute(r.querySelector(".end").value)}));
  if(hours.some(r=>!Number.isFinite(r.start_minute)||!Number.isFinite(r.end_minute)))throw Error("Completa todos los horarios.");
  await api("/api/admin/hours","PUT",{hours});await refreshOwnerWeek();
}));



// Manage owner-created and existing appointments. The server validates authorization and overlaps.
let editingAppointment=null;
const localDateTime=seconds=>new Date((seconds-5*3600)*1000).toISOString().slice(0,16);
const utcSeconds=value=>Math.floor(Date.parse(value+":00-05:00")/1000);
const dateLabel=seconds=>new Date(seconds*1000).toLocaleString("es-CO",{timeZone:"America/Bogota",dateStyle:"medium",timeStyle:"short"});
const states={confirmed:"Confirmada",cancelled:"Cancelada",completed:"Completada",no_show:"No asistió"};
async function openAppointment(a=null,chosenStart=null){
  const data=await api("/api/admin/dashboard");
  editingAppointment=a;
  const select=$("a-service");select.replaceChildren(new Option("Seleccionar servicio",""));
  for(const service of data.services.filter(s=>s.active&&s.duration_minutes||s.id===a?.service_id)){
    const option=new Option(service.name+" · "+durationLabel(service.duration_minutes??a?.duration_minutes),service.id);
    option.dataset.duration=service.duration_minutes??a?.duration_minutes??"";select.add(option);
  }
  if(a&&!Array.from(select.options).some(o=>o.value===a.service_id))select.add(new Option(a.service_name,a.service_id));
  select.value=a?.service_id||"";
  $("appointment-title").textContent=a?"Editar cita":"Nueva cita";
  $("a-start").value=a?localDateTime(a.starts_at):chosenStart!==null?localDateTime(chosenStart):"";
  $("cancel-appointment").hidden=!a;
  $("a-duration").value=formatDuration(a?.duration_minutes);updateEndPreview();
  $("a-start").min=a?"":localDateTime(Math.floor(Date.now()/60000)*60);
  $("a-name").value=a?.customer_name||"";$("a-email").value=a?.customer_email||"";$("a-phone").value=a?.customer_phone||"";
  $("appointment-form-message").textContent=select.options.length===1?"Configura primero la duración de un servicio.":"";
  $("appointment-dialog").showModal();
}
function updateEndPreview(){
  const start=utcSeconds($("a-start").value),duration=parseDuration($("a-duration").value);
  $("a-end-preview").textContent=Number.isFinite(start)&&Number.isInteger(duration)&&duration>=5&&duration<=720?"Termina: "+dateLabel(start+duration*60):"";
}
$("a-service").addEventListener("change",()=>{
  const select=$("a-service");
  $("a-duration").value=formatDuration(select.value===editingAppointment?.service_id?editingAppointment.duration_minutes:Number(select.selectedOptions[0]?.dataset.duration)||null);
  updateEndPreview();
});
$("a-start").addEventListener("input",updateEndPreview);
$("a-duration").addEventListener("input",updateEndPreview);
$("a-duration").addEventListener("blur",()=>{const duration=parseDuration($("a-duration").value);if(Number.isFinite(duration))$("a-duration").value=formatDuration(duration);updateEndPreview();});
$("new-appointment").addEventListener("click",()=>openAppointment().catch(e=>$("owner-agenda-message").textContent=e.message));
$("appointment-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.submitter,message=$("appointment-form-message");button.disabled=true;message.textContent="Guardando…";
  try{
    const body={service_id:$("a-service").value,starts_at:utcSeconds($("a-start").value),duration_minutes:parseDuration($("a-duration").value),customer_name:$("a-name").value,customer_email:$("a-email").value,customer_phone:$("a-phone").value};
    if(!Number.isFinite(body.starts_at))throw Error("Fecha inválida.");
    if(!Number.isFinite(body.duration_minutes))throw Error("Introduce una duración entre 0:05 y 12:00 (horas:minutos).");
    await api(editingAppointment?"/api/admin/appointments/"+editingAppointment.id:"/api/admin/appointments",editingAppointment?"PUT":"POST",body);
    $("appointment-dialog").close();await refreshOwnerWeek();$("owner-agenda-message").textContent="Cita guardada.";
  }catch(e){message.textContent=e.message;}finally{button.disabled=false;}
});
$("cancel-appointment").addEventListener("click",async()=>{
  if(!editingAppointment||!window.confirm("¿Cancelar esta cita? Se liberará su horario."))return;
  const button=$("cancel-appointment");button.disabled=true;
  try{
    await api("/api/admin/appointments/"+editingAppointment.id,"DELETE",{});$("appointment-dialog").close();
    await refreshOwnerWeek();$("owner-agenda-message").textContent="Cita cancelada.";
  }catch(e){$("appointment-form-message").textContent=e.message;}finally{button.disabled=false;}
});

let editingBlock=null;
function openBlock(block=null,start=null,end=null){
  editingBlock=block;$("block-form").reset();
  $("block-title").textContent=block?"Editar bloqueo":"Bloquear horario";
  $("b-start").value=block?localDateTime(block.starts_at):start!==null?localDateTime(start):"";
  $("b-end").value=block?localDateTime(block.ends_at):end!==null?localDateTime(end):"";
  $("b-reason").value=block?.reason||"";$("delete-block").hidden=!block;
  $("block-form-message").textContent="";$("block-dialog").showModal();
}
$("new-block").addEventListener("click",()=>openBlock());
$("block-form").addEventListener("submit",async event=>{
  event.preventDefault();const button=event.submitter,message=$("block-form-message");button.disabled=true;message.textContent="Guardando…";
  try{
    const starts_at=utcSeconds($("b-start").value),ends_at=utcSeconds($("b-end").value);
    if(!Number.isFinite(starts_at)||!Number.isFinite(ends_at))throw Error("Completa ambas fechas.");
    await api(editingBlock?"/api/admin/blocks/"+editingBlock.id:"/api/admin/blocks",editingBlock?"PUT":"POST",{starts_at,ends_at,reason:$("b-reason").value});
    $("block-dialog").close();await refreshOwnerWeek();$("owner-agenda-message").textContent="Horario bloqueado.";
  }catch(e){message.textContent=e.message;}finally{button.disabled=false;}
});
$("delete-block").addEventListener("click",async()=>{
  if(!editingBlock||!window.confirm("¿Liberar este intervalo?"))return;
  const button=$("delete-block");button.disabled=true;
  try{
    await api("/api/admin/blocks/"+editingBlock.id,"DELETE",{});$("block-dialog").close();
    await refreshOwnerWeek();$("owner-agenda-message").textContent="Bloqueo eliminado.";
  }catch(e){$("block-form-message").textContent=e.message;}finally{button.disabled=false;}
});

// Owner-only calendar. Exact dates are calculated in Colombia, independent of device timezone.
const DAY=86400, SLOT=900;
const clock=()=>Math.floor(Date.now()/1000);
const localDay=t=>Math.floor((t-18000)/DAY)*DAY+18000;
const firstMonday=t=>{const start=localDay(t);return start-((new Date((start-18000)*1000).getUTCDay()+6)%7)*DAY;};
const ownerISO=t=>new Date((t-18000)*1000).toISOString().slice(0,10);
const shortDate=t=>new Intl.DateTimeFormat("es-CO",{day:"numeric",month:"short",timeZone:"America/Bogota"}).format(new Date(t*1000));
const timeLabel=t=>new Intl.DateTimeFormat("es-CO",{hour:"2-digit",minute:"2-digit",hourCycle:"h23",timeZone:"America/Bogota"}).format(new Date(t*1000));
let ownerWeekStart=firstMonday(clock()),ownerWeekRevision=0,ownerWeekData=null,chosenSlot=null,eventChoice=null;
const agendaMessage=$("owner-agenda-message");
const reportError=e=>agendaMessage.textContent=e.message||"No se pudo abrir el horario.";
const canCreate=t=>t>=clock()-60&&t<=clock()+366*DAY;
function slotMenu(start){
  chosenSlot=start;$("slot-summary").textContent=dateLabel(start);
  $("slot-dialog").showModal();
}
$("slot-appointment").addEventListener("click",()=>{
  if(chosenSlot===null)return;
  $("slot-dialog").close();openAppointment(null,chosenSlot).catch(reportError);
});
$("slot-block").addEventListener("click",()=>{
  if(chosenSlot===null)return;
  $("slot-dialog").close();openBlock(null,chosenSlot,chosenSlot+SLOT);
});
function eventMenu(item,type){
  eventChoice={item,type};
  const details=$("event-details");details.replaceChildren();
  $("event-title").textContent=type==="booked"?"Detalle de cita":"Horario bloqueado";
  if(type==="booked"){
    details.append(el("strong",(item.is_test?"Prueba · ":"")+item.customer_name),el("p",item.service_name+" · "+durationLabel(item.duration_minutes)),el("p",item.customer_email+(item.customer_phone?" · "+item.customer_phone:"")),el("p",states[item.status]||item.status));
  }else details.append(el("strong",item.reason||"Bloqueo de disponibilidad"));
  details.append(el("p",dateLabel(item.starts_at)+" – "+dateLabel(item.ends_at)));
  $("event-edit").hidden=type==="booked"&&item.status!=="confirmed";
  $("event-edit").textContent=type==="booked"?"Editar / reprogramar":"Editar o quitar bloqueo";
  $("event-dialog").showModal();
}
$("event-edit").addEventListener("click",()=>{
  if(!eventChoice)return;
  const {item,type}=eventChoice;$("event-dialog").close();
  if(type==="booked")openAppointment(item).catch(reportError);else openBlock(item);
});
function gridRange(data,start){
  if($("owner-full-day").checked)return [0,1440];
  const ranges=data.hours.map(h=>[h.start_minute,h.end_minute]);
  for(const item of [...data.appointments.filter(a=>a.status!=="cancelled"),...data.blocks]){
    for(let d=0;d<7;d++){
      const day=start+d*DAY;
      if(item.starts_at>=day+DAY||item.ends_at<=day)continue;
      // Full-day blocks fill the normal visible hours instead of expanding the grid.
      if(item.starts_at<=day&&item.ends_at>=day+DAY)continue;
      ranges.push([Math.max(0,(item.starts_at-day)/60),Math.min(1440,(item.ends_at-day)/60)]);
    }
  }
  if(!ranges.length)return [480,1080];
  return [Math.floor(Math.min(...ranges.map(r=>r[0]))/15)*15,Math.ceil(Math.max(...ranges.map(r=>r[1]))/15)*15];
}
function renderOwnerWeek(){
  if(!ownerWeekData)return;
  const data=ownerWeekData,start=data.start;
  const [min,max]=gridRange(data,start);
  const table=$("owner-week-table");table.tHead.replaceChildren();table.tBodies[0].replaceChildren();
  const row=table.tHead.insertRow();const timeHead=el("th","Hora");timeHead.scope="col";row.append(timeHead);
  const active=data.appointments.filter(a=>a.status!=="cancelled");
  for(let d=0;d<7;d++){
    const day=start+d*DAY,th=el("th");th.scope="col";
    th.append(el("strong",days[d].slice(0,3)+" "+shortDate(day)));
    if(day===localDay(clock()))th.classList.add("today");
    const dayBlock=data.blocks.find(b=>b.starts_at<=day&&b.ends_at>=day+DAY);
    const blockStart=Math.max(day,Math.ceil(clock()/60)*60),end=day+DAY;
    const button=el("button",dayBlock?"Ver bloqueo":day===localDay(clock())?"Bloq. resto":"Bloq. día",{type:"button",className:"owner-day-block"});
    button.disabled=!dayBlock&&(!canCreate(blockStart)||blockStart>=end||!canCreate(end));
    button.title=dayBlock?"Editar bloqueo de día completo":"Bloquear "+(blockStart>day?"el resto del día":days[d]+" completo");
    button.addEventListener("click",()=>dayBlock?eventMenu(dayBlock,"blocked"):openBlock(null,blockStart,end));
    th.append(button);row.append(th);
  }
  const fragment=document.createDocumentFragment();
  for(let m=min;m<max;m+=15){
    const tr=el("tr"),th=el("th",minuteText(m));th.scope="row";tr.append(th);
    for(let d=0;d<7;d++){
      const base=start+d*DAY,t=base+m*60,td=el("td");
      const events=[
        ...active.filter(a=>a.starts_at<t+SLOT&&a.ends_at>t).map(item=>({item,type:"booked"})),
        ...data.blocks.filter(b=>b.starts_at<t+SLOT&&b.ends_at>t).map(item=>({item,type:"blocked"}))
      ];
      if(events.length){
        for(const {item,type} of events){
          const first=t===base+min*60||item.starts_at>=t;
          const summary=type==="booked"?(item.is_test?"Prueba · ":"")+item.customer_name:item.reason||"Bloqueado";
          const button=el("button",first?summary:"",{type:"button",className:"owner-slot "+type+(first?"":" continued")});
          const desc=summary+" · "+dateLabel(item.starts_at)+" – "+dateLabel(item.ends_at);
          button.title=desc;button.setAttribute("aria-label",desc+", ver detalles");button.addEventListener("click",()=>eventMenu(item,type));td.append(button);
        }
      }else{
        const inHours=data.hours.some(h=>h.weekday===d+1&&m>=h.start_minute&&m<h.end_minute),future=canCreate(t);
        const button=el("button",future?"+":"—",{type:"button",className:"owner-slot "+(future&&inHours?"free":"outside"),disabled:!future});
        const desc=dateLabel(t)+(inHours?", dentro de atención":", fuera de atención");
        button.title=desc;button.setAttribute("aria-label",future?desc+", crear cita o bloqueo":desc+", hora pasada");
        if(future)button.addEventListener("click",()=>slotMenu(t));td.append(button);
      }
      tr.append(td);
    }
    fragment.append(tr);
  }
  table.tBodies[0].append(fragment);
  const cancelled=data.appointments.filter(a=>a.status==="cancelled");
  $("owner-history").hidden=!cancelled.length;$("owner-history-list").replaceChildren();
  for(const a of cancelled)$("owner-history-list").append(el("p",dateLabel(a.starts_at)+" · "+a.customer_name+" · "+a.service_name));
}
async function refreshOwnerWeek(){
  const rev=++ownerWeekRevision,start=ownerWeekStart;
  ownerWeekData=null;
  $("owner-week-label").textContent=shortDate(start)+" – "+shortDate(start+6*DAY)+" "+ownerISO(start+6*DAY).slice(0,4);
  $("owner-prev").disabled=start<=firstMonday(clock()-90*DAY);
  $("owner-next").disabled=start>=firstMonday(clock()+366*DAY);
  $("owner-week-table").tHead.replaceChildren();$("owner-week-table").tBodies[0].replaceChildren();$("owner-history").hidden=true;
  agendaMessage.textContent="Cargando agenda…";
  try{
    const data=await api("/api/admin/week?date="+ownerISO(start));
    if(rev!==ownerWeekRevision)return;
    ownerWeekData=data;renderOwnerWeek();agendaMessage.textContent="";
  }catch(e){if(rev===ownerWeekRevision)reportError(e);}
}
$("owner-prev").addEventListener("click",()=>{if(!$("owner-prev").disabled){ownerWeekStart-=7*DAY;refreshOwnerWeek();}});
$("owner-next").addEventListener("click",()=>{if(!$("owner-next").disabled){ownerWeekStart+=7*DAY;refreshOwnerWeek();}});
$("owner-today").addEventListener("click",()=>{ownerWeekStart=firstMonday(clock());refreshOwnerWeek();});
$("owner-reload").addEventListener("click",refreshOwnerWeek);
$("owner-full-day").addEventListener("change",renderOwnerWeek);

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

(async()=>{
  try{
    const data=await api("/api/admin/dashboard");
    $("opening").value=data.settings.opening_override;
    data.hours.forEach(hourRow);data.services.forEach(serviceForm);
    await Promise.all([refreshOwnerWeek(),refreshCalendar(),refreshBookingSettings()]);
    $("dashboard-message").textContent="";$("dashboard").hidden=false;
  }catch(e){$("dashboard-message").textContent=e.message;}
})();
