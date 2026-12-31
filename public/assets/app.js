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
const booking = document.querySelector("#booking-dialog");
const selection = document.querySelector("#service-select");
const message = document.querySelector("#booking-message");
function openBooking(service=""){
  selection.value=service;
  updateMessage();
  booking.showModal();
}
function updateMessage(){
  message.textContent=selection.value
    ? "Servicio seleccionado: " + selection.value + ". La agenda todavía no está habilitada. No se ha creado ninguna reserva."
    : "La agenda aún no está habilitada. No se solicitan datos personales ni se crean reservas en esta versión.";
}
selection.addEventListener("change",updateMessage);
document.querySelectorAll("[data-book]").forEach(button=>button.addEventListener("click",()=>openBooking()));
document.querySelectorAll("[data-service]").forEach(button=>button.addEventListener("click",()=>openBooking(button.dataset.service)));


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
      const button=create("button","Consultar cita");button.type="button";button.addEventListener("click",()=>openBooking(s.name));card.append(button);grid.append(card);
      selection.add(new Option(s.name,s.name));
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
