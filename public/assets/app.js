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
const cards = document.querySelectorAll("[data-category]");
filters.forEach(button=>button.addEventListener("click",()=>{
  filters.forEach(other=>other.setAttribute("aria-pressed",String(button===other)));
  cards.forEach(card=>card.hidden=button.dataset.filter!=="all" && card.dataset.category!==button.dataset.filter);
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
document.querySelector("#admin-access").addEventListener("click",()=>document.querySelector("#admin-dialog").showModal());
