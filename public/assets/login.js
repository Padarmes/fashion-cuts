"use strict";
const form=document.querySelector("#login-form"),message=document.querySelector("#login-message"),button=form.querySelector("button");
form.addEventListener("submit",async event=>{
  event.preventDefault();button.disabled=true;message.textContent="Verificando…";
  try{
    const response=await fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify({username:form.username.value,password:form.password.value})});
    const data=await response.json();if(!response.ok)throw new Error(data.error||"No fue posible iniciar sesión.");
    form.password.value="";location.assign("/admin/");
  }catch(error){message.textContent=error.message;form.password.value="";button.disabled=false;}
});
