import {durationLabel} from "./duration.js";
"use strict";
const nav = document.querySelector("#main-nav");
const menuToggle = document.querySelector(".menu-toggle");
menuToggle.addEventListener("click", () => {
  const open = nav.classList.toggle("open");
  menuToggle.setAttribute("aria-expanded", String(open));
  menuToggle.textContent = open ? "Cerrar" : "Menú";
});
nav.querySelectorAll("a,button").forEach(item=>item.addEventListener("click",()=>{
  nav.classList.remove("open");
  menuToggle.setAttribute("aria-expanded","false");
  menuToggle.textContent="Menú";
}));
const filters = document.querySelectorAll("[data-filter]");

filters.forEach(button=>button.addEventListener("click",()=>{
  filters.forEach(other=>other.setAttribute("aria-pressed",String(button===other)));
  document.querySelectorAll("[data-category]").forEach(card=>card.hidden=button.dataset.filter!=="all" && card.dataset.category!==button.dataset.filter);
}));
const message=document.querySelector("#booking-message"),form=document.querySelector("#public-booking-form");
const submit=document.querySelector("#booking-submit"),panel=document.querySelector("#booking-selection"),contactBox=document.querySelector("#booking-contact");
const contactName=document.querySelector("#booking-name"),contactEmail=document.querySelector("#booking-email"),contactPhone=document.querySelector("#booking-phone"),consent=document.querySelector("#booking-consent");
let bookingConfig={mode:"closed"},requestId=null,selected=null,saving=false;
const dateString=days=>new Date(Date.now()-5*3600000+days*86400000).toISOString().slice(0,10);
async function refreshConfig(){
  try{
    const response=await fetch("/api/booking/config",{cache:"no-store",credentials:"same-origin"});
    if(!response.ok)throw Error();bookingConfig=await response.json();
  }catch{bookingConfig={mode:"closed"};}
  const live=bookingConfig.mode==="live";
  form.hidden=bookingConfig.mode==="closed";
  contactBox.hidden=!live;contactName.required=live;contactEmail.required=live;consent.required=live;
  document.querySelector("#privacy-contact").textContent=live&&bookingConfig.contact?"Contacto para consultas y solicitudes sobre tus datos: "+bookingConfig.contact:"";
  submit.textContent=bookingConfig.mode==="test"?"Reservar cita de prueba":"Confirmar cita";
  submit.disabled=!selected||saving||bookingConfig.mode==="closed";
  document.querySelector("#booking-state-detail").textContent=bookingConfig.mode==="test"?"Modo de prueba · Sesión de Teya":live?"Elige un servicio y un horario disponible.":"Consulta los horarios. Las reservas públicas aún no están habilitadas.";
}
function goToCalendar(service=""){
  if(saving)return;
  if(service&&[...calendarService.options].some(o=>o.value===service)){calendarService.value=service;loadCalendar();}
  document.querySelector(".weekly-calendar").scrollIntoView({behavior:"smooth",block:"start"});
  calendarService.focus({preventScroll:true});
}
function clearSelection(clearMessage=true){
  selected=null;requestId=null;panel.hidden=true;submit.disabled=true;
  calendarTable.querySelectorAll(".selected-slot").forEach(b=>{b.classList.remove("selected-slot");b.setAttribute("aria-pressed","false");});
  if(clearMessage)message.textContent="";
}
async function chooseSlot(service,date,starts_at,duration){
  if(saving)return;
  clearSelection();
  selected={service,date,starts_at,duration};
  const chosen=selected;
  const finish=starts_at+duration*60;
  calendarTable.querySelectorAll("[data-start]").forEach(b=>{
    const t=Number(b.dataset.start);
    if(t>=starts_at&&t<finish){b.classList.add("selected-slot");if(!b.disabled)b.setAttribute("aria-pressed","true");}
  });
  document.querySelector("#selected-summary").textContent=calendarService.selectedOptions[0].textContent.split(" · ")[0]+" · "+rangeDate(date)+" · "+formatTime(starts_at)+" – "+formatTime(finish)+" ("+durationLabel(duration)+")";
  panel.hidden=false;form.hidden=true;message.textContent="Comprobando reserva…";
  await refreshConfig();if(chosen!==selected)return;
  message.textContent=bookingConfig.mode==="closed"?"Horario seleccionado. Las reservas públicas todavía no están habilitadas.":bookingConfig.mode==="test"?"Esta cita será de prueba y no enviará correos.":"";
  panel.scrollIntoView({behavior:"smooth",block:"nearest"});
}
document.querySelectorAll("[data-book]").forEach(button=>button.addEventListener("click",()=>goToCalendar()));
document.querySelectorAll("[data-service]").forEach(button=>button.addEventListener("click",()=>goToCalendar()));
document.querySelector("#clear-selection").addEventListener("click",()=>{if(!saving){clearSelection();document.querySelector(".calendar-scroll").scrollIntoView({behavior:"smooth",block:"nearest"});}});
form.addEventListener("submit",async event=>{
  event.preventDefault();if(!selected||bookingConfig.mode==="closed"||saving)return;
  const chosen=selected;
  saving=true;submit.disabled=true;calendarService.disabled=true;prevWeek.disabled=true;nextWeek.disabled=true;
  message.textContent="Guardando cita…";requestId||=crypto.randomUUID();
  let refresh=false,resultMessage="";
  try{
    const response=await fetch("/api/booking",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode:bookingConfig.mode,request_id:requestId,service_id:chosen.service,starts_at:chosen.starts_at,expected_duration_minutes:chosen.duration,customer_name:contactName.value,customer_email:contactEmail.value,customer_phone:contactPhone.value,accepted:consent.checked})});
    const data=await response.json();
    if(!response.ok){refresh=response.status===409;throw Error(data.error||"No se pudo guardar.");}
    refresh=true;contactName.value="";contactEmail.value="";contactPhone.value="";consent.checked=false;
    resultMessage=data.mode==="test"?"Cita de prueba guardada. Las horas ya aparecen ocupadas. No se ha enviado ningún correo.":"Cita registrada. Tu invitación está pendiente de sincronización con Google Calendar.";
  }catch(e){resultMessage=e.message||"No se pudo guardar.";}
  finally{
    saving=false;calendarService.disabled=false;prevWeek.disabled=week<=monday(dateString(0));nextWeek.disabled=week>=monday(dateString(90));
    if(refresh){clearSelection(false);await loadCalendar(false);}
    else submit.disabled=false;
    message.textContent=resultMessage;
  }
});
refreshConfig();

// Weekly calendar is informational even while online bookings are closed.
const calendarService=document.querySelector("#calendar-service"),calendarTable=document.querySelector("#calendar-table");
const calendarStatus=document.querySelector("#calendar-status"),weekLabel=document.querySelector("#week-label");
const prevWeek=document.querySelector("#week-prev"),nextWeek=document.querySelector("#week-next");
const addDays=(date,n)=>new Date(Date.parse(date+"T00:00:00Z")+n*86400000).toISOString().slice(0,10);
const monday=date=>addDays(date,-((new Date(date+"T00:00:00Z").getUTCDay()+6)%7));
const rangeDate=date=>new Intl.DateTimeFormat("es-CO",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}).format(new Date(date+"T00:00:00Z"));
const formatTime=seconds=>new Intl.DateTimeFormat("es-CO",{hour:"numeric",minute:"2-digit",timeZone:"America/Bogota"}).format(new Date(seconds*1000));
const weekdayNames=["Lun","Mar","Mié","Jue","Vie","Sáb","Dom"];
let week=monday(dateString(0)),weekRevision=0;
const cellLabels={available:"Libre",free:"Libre",busy:"Ocupado",closed:"—",unfit:"No cabe"};
const cellDetails={available:"Disponible",free:"Libre, selecciona un servicio con duración",busy:"Ocupado o bloqueado",closed:"No disponible",unfit:"El servicio no cabe"};
async function loadCalendar(clearMessage=true){
  if(saving)return;
  clearSelection(clearMessage);
  const revision=++weekRevision;
  const service=calendarService.value;
  prevWeek.disabled=week<=monday(dateString(0));nextWeek.disabled=week>=monday(dateString(90));
  weekLabel.textContent=rangeDate(week)+" – "+rangeDate(addDays(week,6));
  calendarTable.tHead.replaceChildren();calendarTable.tBodies[0].replaceChildren();
  calendarStatus.textContent="Consultando horarios…";
  try{
    const params=new URLSearchParams({date:week,service});
    const response=await fetch("/api/week?"+params,{cache:"no-store"});
    const data=await response.json();if(revision!==weekRevision)return;
    if(!response.ok)throw Error(data.error||"No se pudo consultar el calendario.");
    const header=calendarTable.tHead.insertRow();
    const head=(label,date)=>{const th=document.createElement("th");th.scope="col";th.textContent=label;if(date){const sub=document.createElement("span");sub.textContent=date.slice(8)+"/"+date.slice(5,7);th.append(sub);}header.append(th);};
    head("Hora");data.days.forEach((day,i)=>head(weekdayNames[i],day.date));
    const fragment=document.createDocumentFragment();
    for(const row of data.rows){
      const tr=document.createElement("tr"),th=document.createElement("th");
      th.scope="row";th.textContent=String(Math.floor(row.minute/60)).padStart(2,"0")+":"+String(row.minute%60).padStart(2,"0");tr.append(th);
      row.cells.forEach((cell,i)=>{
        const td=document.createElement("td"),button=document.createElement("button");
        button.type="button";button.className="calendar-slot "+cell.status;button.textContent=cellLabels[cell.status];button.dataset.start=cell.starts_at;
        const description=weekdayNames[i]+" "+data.days[i].date+", "+th.textContent+": "+cellDetails[cell.status];
        button.setAttribute("aria-label",description);button.title=description;
        button.disabled=cell.status!=="available";
        if(!button.disabled){button.setAttribute("aria-pressed","false");button.addEventListener("click",()=>chooseSlot(service,data.days[i].date,cell.starts_at,data.durationMinutes));}
        td.append(button);tr.append(td);
      });
      fragment.append(tr);
    }
    calendarTable.tBodies[0].append(fragment);
    calendarStatus.textContent=!data.hasHours?"La dueña aún no ha configurado los horarios de atención.":!service?"Selecciona un servicio para saber en cuáles espacios cabe la cita.":!data.durationMinutes?"Este servicio todavía no tiene duración configurada.":"Elige la hora de inicio. Se seleccionarán "+durationLabel(data.durationMinutes)+".";
  }catch(e){if(revision===weekRevision)calendarStatus.textContent=e.message||"No se pudo consultar el calendario.";}
}
calendarService.addEventListener("change",loadCalendar);
prevWeek.addEventListener("click",()=>{if(!prevWeek.disabled){week=addDays(week,-7);loadCalendar();}});
nextWeek.addEventListener("click",()=>{if(!nextWeek.disabled){week=addDays(week,7);loadCalendar();}});
document.querySelector("#week-refresh").addEventListener("click",loadCalendar);
loadCalendar();

// The public catalog reflects the owner's edits; use textContent for all D1 values.
(async()=>{
  try {
    const response=await fetch("/api/services",{cache:"no-store"});
    if(!response.ok)return;
    const data=await response.json();if(!Array.isArray(data.services))return;
    const grid=document.querySelector("#service-grid");
    const categories={cabello:"Cabello",belleza:"Belleza",depilacion:"Depilación",otros:"Otros"};
    const currency=new Intl.NumberFormat("es-CO",{style:"currency",currency:"COP",maximumFractionDigits:0});
    const create=(tag,text,cls)=>{const item=document.createElement(tag);item.textContent=text;if(cls)item.className=cls;return item;};
    const current=calendarService.value;
    calendarService.replaceChildren(new Option("Selecciona un servicio",""));
    grid.replaceChildren();
    const filter=document.querySelector("[data-filter][aria-pressed=true]")?.dataset.filter||"all";
    data.services.forEach(s=>{
      const card=create("article","","service-card");card.dataset.category=s.category;
      card.hidden=filter!=="all"&&filter!==s.category;
      card.append(create("span",categories[s.category]||"Servicio","category"),create("h3",s.name));
      if(s.description)card.append(create("p",s.description));
      const meta=[s.price_cop===null?"":currency.format(s.price_cop),s.duration_minutes===null?"":durationLabel(s.duration_minutes)].filter(Boolean).join(" · ");
      if(meta)card.append(create("p",meta));
      const button=create("button","Consultar cita");button.type="button";button.addEventListener("click",()=>goToCalendar(s.id));card.append(button);grid.append(card);
      calendarService.add(new Option(s.name+(s.duration_minutes?" · "+durationLabel(s.duration_minutes):" · duración pendiente"),s.id));
    });
    if(!grid.children.length)grid.append(create("p","No hay servicios publicados."));
    if([...calendarService.options].some(o=>o.value===current))calendarService.value=current;
    await loadCalendar();
  } catch { /* Existing catalog stays available in local preview or server outage. */ }
})();
(async()=>{
  try{
    const response=await fetch("/api/status",{cache:"no-store"});if(!response.ok)return;
    const data=await response.json();const text=document.querySelector("#salon-status"),dot=text.previousElementSibling;
    text.textContent=data.status==="open"?"Abierto":data.status==="closed"?"Cerrado":"Horarios por confirmar";
    dot.style.background=data.status==="open"?"#248b61":data.status==="closed"?"#ad4b45":"#c39848";
  }catch{}
})();
