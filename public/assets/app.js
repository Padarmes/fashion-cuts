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
const booking=document.querySelector("#booking-dialog");
const selection=document.querySelector("#service-select");
const message=document.querySelector("#booking-message");
const form=document.querySelector("#public-booking-form");
const dateInput=document.querySelector("#booking-date"),timeSelect=document.querySelector("#booking-time");
const submit=document.querySelector("#booking-submit"),panel=document.querySelector("#booking-panel"),contactBox=document.querySelector("#booking-contact");
const contactName=document.querySelector("#booking-name"),contactEmail=document.querySelector("#booking-email"),contactPhone=document.querySelector("#booking-phone"),consent=document.querySelector("#booking-consent");
let bookingConfig={mode:"closed"},requestId=null,slotRevision=0;
const dateString=days=>new Date(Date.now()-5*3600000+days*86400000).toISOString().slice(0,10);
dateInput.min=dateString(0);dateInput.max=dateString(90);dateInput.value=dateInput.min;
async function refreshConfig(){
  try{
    const response=await fetch("/api/booking/config",{cache:"no-store",credentials:"same-origin"});
    if(!response.ok)throw Error();bookingConfig=await response.json();
  }catch{bookingConfig={mode:"closed"};}
  const ready=bookingConfig.mode!=="closed";
  panel.hidden=!ready;
  const live=bookingConfig.mode==="live";
  contactBox.hidden=!live;contactName.required=live;contactEmail.required=live;consent.required=live;
  document.querySelector("#privacy-contact").textContent=live&&bookingConfig.contact?"Contacto para consultas y solicitudes sobre tus datos: "+bookingConfig.contact:"";
  submit.textContent=bookingConfig.mode==="test"?"Reservar cita de prueba":"Confirmar cita";
  const h=document.querySelector("#booking-state"),detail=document.querySelector("#booking-state-detail");
  if(h&&detail){
    h.textContent=bookingConfig.mode==="test"?"Modo de prueba":live?"Agenda disponible":"Agenda en preparación";
    detail.textContent=bookingConfig.mode==="test"?"Sesión de Teya: puedes realizar una cita de prueba.":live?"Elige el servicio y consulta las horas disponibles.":"Aún no se reciben reservas públicas.";
  }
}
async function updateMessage(){
  const sequence=++slotRevision;requestId=null;timeSelect.replaceChildren(new Option("Selecciona una hora",""));submit.disabled=true;
  if(bookingConfig.mode==="closed"){message.textContent="La agenda todavía no está abierta al público. No se reciben datos ni reservas.";return;}
  if(!bookingConfig.hasHours||!bookingConfig.hasServices){message.textContent="Configura desde el panel los horarios de atención y la duración de al menos un servicio.";return;}
  if(!selection.value||!dateInput.value){message.textContent="Selecciona el servicio y la fecha.";return;}
  message.textContent="Consultando disponibilidad…";
  try{
    const params=new URLSearchParams({service:selection.value,date:dateInput.value});
    const r=await fetch("/api/availability?"+params,{cache:"no-store",credentials:"same-origin"});
    const data=await r.json();if(sequence!==slotRevision)return;
    if(!r.ok)throw Error(data.error||"No hay horarios disponibles.");
    for(const slot of data.slots){
      const label=new Date(slot.starts_at*1000).toLocaleTimeString("es-CO",{timeZone:"America/Bogota",hour:"numeric",minute:"2-digit"});
      timeSelect.add(new Option(label,String(slot.starts_at)));
    }
    message.textContent=data.slots.length?(bookingConfig.mode==="test"?"Modo de prueba: la cita quedará marcada en tu panel y no enviará correos.":"Selecciona una hora disponible."):"No hay horarios libres para este día. Elige otra fecha.";
  }catch(e){if(sequence===slotRevision)message.textContent=e.message||"No se pudo consultar la agenda.";}
}
async function openBooking(service=""){
  selection.value=service;dateInput.value=dateInput.min;
  contactName.value="";contactEmail.value="";contactPhone.value="";consent.checked=false;
  message.textContent="Comprobando disponibilidad…";panel.hidden=true;booking.showModal();await refreshConfig();await updateMessage();
}
selection.addEventListener("change",updateMessage);dateInput.addEventListener("change",updateMessage);
timeSelect.addEventListener("change",()=>{requestId=null;submit.disabled=!timeSelect.value;});
document.querySelectorAll("[data-book]").forEach(button=>button.addEventListener("click",()=>openBooking()));
document.querySelectorAll("[data-service]").forEach(button=>button.addEventListener("click",()=>openBooking()));
form.addEventListener("submit",async event=>{
  event.preventDefault();if(!timeSelect.value||bookingConfig.mode==="closed")return;
  submit.disabled=true;message.textContent="Guardando cita…";requestId||=crypto.randomUUID();
  try{
    const response=await fetch("/api/booking",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode:bookingConfig.mode,request_id:requestId,service_id:selection.value,starts_at:Number(timeSelect.value),customer_name:contactName.value,customer_email:contactEmail.value,customer_phone:contactPhone.value,accepted:consent.checked})});
    const data=await response.json();if(!response.ok)throw Error(data.error||"No se pudo guardar.");
    panel.hidden=true;message.textContent=data.mode==="test"?"Cita de prueba guardada. Puedes verla y cancelarla en el panel de Teya. No se ha enviado ningún correo.":"Cita registrada. Tu invitación está pendiente de sincronización con Google Calendar.";
  }catch(e){message.textContent=e.message;submit.disabled=false;}
});
refreshConfig();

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
    const current=selection.value;
    selection.replaceChildren(new Option("Selecciona un servicio",""));
    grid.replaceChildren();
    const filter=document.querySelector("[data-filter][aria-pressed=true]")?.dataset.filter||"all";
    data.services.forEach(s=>{
      const card=create("article","","service-card");card.dataset.category=s.category;
      card.hidden=filter!=="all"&&filter!==s.category;
      card.append(create("span",categories[s.category]||"Servicio","category"),create("h3",s.name));
      if(s.description)card.append(create("p",s.description));
      const meta=[s.price_cop===null?"":currency.format(s.price_cop),s.duration_minutes===null?"":s.duration_minutes+" min"].filter(Boolean).join(" · ");
      if(meta)card.append(create("p",meta));
      const button=create("button","Consultar cita");button.type="button";button.addEventListener("click",()=>openBooking(s.id));card.append(button);grid.append(card);
      selection.add(new Option(s.name,s.id));
    });
    if(!grid.children.length)grid.append(create("p","No hay servicios publicados."));
    if([...selection.options].some(o=>o.value===current))selection.value=current;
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
