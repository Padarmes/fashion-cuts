// Appointment handling for the authenticated owner. All times are Unix seconds UTC.
const DAY=86400, OFFSET=5*3600, SLOT_MINUTES=15;
const now=()=>Math.floor(Date.now()/1000);
const json=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const error=(message,status=400)=>json({error:message},status);
const validId=value=>typeof value==="string"&&/^[a-z0-9-]{1,64}$/.test(value);
const validDuration=value=>Number.isInteger(value)&&value>=5&&value<=720;
const validTimestamp=value=>Number.isSafeInteger(value)&&value>=now()-60&&value<=now()+366*DAY&&value%60===0;
function checkedContact(data){
  const name=typeof data?.customer_name==="string"?data.customer_name.trim():"";
  const email=typeof data?.customer_email==="string"?data.customer_email.trim():"";
  const phone=typeof data?.customer_phone==="string"?data.customer_phone.trim():"";
  if(!name||name.length>100||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||phone.length>32)return null;
  return {name,email,phone:phone||null};
}
function conflict(e){
  const message=String(e?.message||"");
  if(message.includes("slot_unavailable"))return error("Ese horario ya está ocupado o bloqueado. Elige otro.",409);
  if(message.includes("existing_appointment"))return error("Hay una cita en ese intervalo. Reprográmala o cancélala antes de bloquearlo.",409);
  throw e;
}
export async function appointmentList(db){
  const cutoff=now()-90*DAY;
  const result=await db.prepare("SELECT id,service_id,service_name,duration_minutes,price_cop,starts_at,ends_at,customer_name,customer_email,customer_phone,status,source,is_test,calendar_event_id FROM appointments WHERE starts_at>=? ORDER BY starts_at ASC LIMIT 1000").bind(cutoff).all();
  return json({appointments:result.results});
}
export async function createAppointment(db,data){
  const contact=checkedContact(data);
  if(!contact||!validId(data?.service_id)||!validTimestamp(data?.starts_at))return error("Completa los datos del cliente, servicio y fecha futura.");
  const service=await db.prepare("SELECT id,name,duration_minutes,price_cop FROM services WHERE id=? AND active=1").bind(data.service_id).first();
  if(!service||!service.duration_minutes)return error("Configura la duración del servicio antes de agendar.");
  const id=crypto.randomUUID();
  const duration=data.duration_minutes===undefined?service.duration_minutes:data.duration_minutes;
  if(!validDuration(duration))return error("La duración debe ser entre 0:05 y 12:00 (horas:minutos).");
  const end=data.starts_at+duration*60;
  try{
    await db.prepare("INSERT INTO appointments(id,service_id,service_name,duration_minutes,price_cop,starts_at,ends_at,customer_name,customer_email,customer_phone,source) VALUES(?,?,?,?,?,?,?,?,?,?, 'owner')")
      .bind(id,service.id,service.name,duration,service.price_cop,data.starts_at,end,contact.name,contact.email,contact.phone).run();
    return json({ok:true,id},201);
  }catch(e){return conflict(e);}
}
export async function updateAppointment(db,id,data){
  const current=await db.prepare("SELECT id,service_id,service_name,duration_minutes,price_cop,starts_at,ends_at,status FROM appointments WHERE id=?").bind(id).first();
  if(!current)return error("Cita no encontrada.",404);
  if(current.status!=="confirmed")return error("Solo puedes modificar una cita confirmada.",409);
  const contact=checkedContact(data);
  if(!contact||!validId(data?.service_id)||(!validTimestamp(data?.starts_at)&&data?.starts_at!==current.starts_at))
    return error("Revisa la fecha, servicio y datos del cliente.");
  let service={id:current.service_id,name:current.service_name,duration_minutes:current.duration_minutes,price_cop:current.price_cop};
  if(current.service_id!==data.service_id){
    service=await db.prepare("SELECT id,name,duration_minutes,price_cop FROM services WHERE id=? AND active=1").bind(data.service_id).first();
    if(!service||!service.duration_minutes)return error("El nuevo servicio no tiene duración configurada.");
  }
  const duration=data.duration_minutes===undefined?service.duration_minutes:data.duration_minutes;
  if(!validDuration(duration))return error("La duración debe ser entre 0:05 y 12:00 (horas:minutos).");
  try{
    const result=await db.prepare("UPDATE appointments SET service_id=?,service_name=?,duration_minutes=?,price_cop=?,starts_at=?,ends_at=?,customer_name=?,customer_email=?,customer_phone=?,updated_at=unixepoch() WHERE id=? AND status='confirmed'")
      .bind(service.id,service.name,duration,service.price_cop,data.starts_at,data.starts_at+duration*60,contact.name,contact.email,contact.phone,id).run();
    return result.meta?.changes===1?json({ok:true}):error("La cita cambió. Actualiza la agenda.",409);
  }catch(e){return conflict(e);}
}
export async function cancelAppointment(db,id){
  const result=await db.prepare("UPDATE appointments SET status='cancelled',updated_at=unixepoch() WHERE id=? AND status='confirmed'").bind(id).run();
  return result.meta?.changes===1?json({ok:true}):error("La cita no está confirmada o no existe.",409);
}
export async function listBlocks(db){
  const result=await db.prepare("SELECT id,starts_at,ends_at,reason FROM availability_blocks WHERE ends_at>? ORDER BY starts_at LIMIT 200").bind(now()).all();
  return json({blocks:result.results});
}
export async function createBlock(db,data){
  const reason=typeof data?.reason==="string"?data.reason.trim():"";
  if(!validTimestamp(data?.starts_at)||!validTimestamp(data?.ends_at)||data.ends_at<=data.starts_at||reason.length>500)return error("Selecciona un intervalo futuro válido.");
  const id=crypto.randomUUID();
  try{
    await db.prepare("INSERT INTO availability_blocks(id,starts_at,ends_at,reason) VALUES(?,?,?,?)").bind(id,data.starts_at,data.ends_at,reason).run();
    return json({ok:true,id},201);
  }catch(e){return conflict(e);}
}
export async function updateBlock(db,id,data){
  const previous=await db.prepare("SELECT starts_at,ends_at FROM availability_blocks WHERE id=?").bind(id).first();
  if(!previous)return error("Bloqueo no encontrado.",404);
  const reason=typeof data?.reason==="string"?data.reason.trim():"";
  if((!validTimestamp(data?.starts_at)&&data?.starts_at!==previous.starts_at)||!validTimestamp(data?.ends_at)||data.ends_at<=data.starts_at||reason.length>500)return error("Selecciona un intervalo válido con término futuro.");
  try{
    const result=await db.prepare("UPDATE availability_blocks SET starts_at=?,ends_at=?,reason=? WHERE id=?").bind(data.starts_at,data.ends_at,reason,id).run();
    return result.meta?.changes===1?json({ok:true}):error("Bloqueo no encontrado.",404);
  }catch(e){return conflict(e);}
}
export async function deleteBlock(db,id){
  const result=await db.prepare("DELETE FROM availability_blocks WHERE id=?").bind(id).run();
  return result.meta?.changes===1?json({ok:true}):error("Bloqueo no encontrado.",404);
}
// Validate a local date, never trusting the client's timezone. Bogota is UTC-05.
function parseDate(date){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date||""))return null;
  const ms=Date.parse(date+"T00:00:00-05:00");
  if(!Number.isFinite(ms)||new Date(ms-OFFSET*1000).toISOString().slice(0,10)!==date)return null;
  return ms/1000;
}
export async function availability(db,params,owner=false){
  const id=params.get("service"),date=params.get("date"),dayStart=parseDate(date),current=now();
  const today=Math.floor((current-OFFSET)/DAY)*DAY+OFFSET;
  if(!validId(id)||dayStart===null||dayStart<today||dayStart>today+90*DAY)return error("Fecha o servicio inválido.");
  const result=await db.batch([
    db.prepare("SELECT reservations_enabled FROM business_settings WHERE id=1"),
    db.prepare("SELECT duration_minutes FROM services WHERE id=? AND active=1").bind(id),
    db.prepare("SELECT start_minute,end_minute FROM weekly_hours WHERE weekday=? ORDER BY start_minute").bind(new Date((dayStart-OFFSET)*1000).getUTCDay()||7),
    db.prepare("SELECT starts_at,ends_at FROM appointments WHERE status<>'cancelled' AND starts_at<? AND ends_at>?").bind(dayStart+DAY,dayStart),
    db.prepare("SELECT starts_at,ends_at FROM availability_blocks WHERE starts_at<? AND ends_at>?").bind(dayStart+DAY,dayStart)
  ]);
  const enabled=!!result[0].results[0]?.reservations_enabled;
  if(!owner&&!enabled)return json({enabled:false,slots:[]});
  const length=result[1].results[0]?.duration_minutes;
  if(!length)return json({enabled,slots:[]});
  const busy=[...result[3].results,...result[4].results];
  const slots=[];
  for(const interval of result[2].results){
    const start=Math.ceil(interval.start_minute/SLOT_MINUTES)*SLOT_MINUTES;
    for(let minute=start;minute+length<=interval.end_minute;minute+=SLOT_MINUTES){
      const starts_at=dayStart+minute*60,ends_at=starts_at+length*60;
      if(starts_at<=current||busy.some(b=>b.starts_at<ends_at&&b.ends_at>starts_at))continue;
      slots.push({starts_at,ends_at});
    }
  }
  return json({enabled,slots});
}

// Public weekly view. Only intervals and availability states leave the database.
export async function weekCalendar(db,params){
  const id=params.get("service")||"",start=parseDate(params.get("date")),current=now();
  const today=Math.floor((current-OFFSET)/DAY)*DAY+OFFSET;
  const weekday=t=>(new Date((t-OFFSET)*1000).getUTCDay()||7);
  const first=t=>t-(weekday(t)-1)*DAY;
  if(start===null||weekday(start)!==1||start<first(today)||start>first(today+90*DAY)||id&&!validId(id))return error("Semana o servicio inválido.");
  const end=start+7*DAY;
  const results=await db.batch([
    db.prepare("SELECT weekday,start_minute,end_minute FROM weekly_hours ORDER BY weekday,start_minute"),
    db.prepare("SELECT starts_at,ends_at FROM appointments WHERE status<>'cancelled' AND starts_at<? AND ends_at>?").bind(end,Math.max(start,today)),
    db.prepare("SELECT starts_at,ends_at FROM availability_blocks WHERE starts_at<? AND ends_at>?").bind(end,Math.max(start,today)),
    db.prepare("SELECT duration_minutes FROM services WHERE id=? AND active=1").bind(id)
  ]);
  const hours=results[0].results,busy=[...results[1].results,...results[2].results];
  if(id&&!results[3].results.length)return error("Servicio no disponible.");
  const durationMinutes=results[3].results[0]?.duration_minutes||null;
  const days=Array.from({length:7},(_,i)=>({date:new Date((start+i*DAY-OFFSET)*1000).toISOString().slice(0,10),weekday:i+1}));
  const ranges=hours.map(h=>[h.start_minute,h.end_minute]);
  for(let i=0;i<7;i++){
    const day=start+i*DAY;
    if(day<today||day>today+90*DAY)continue;
    for(const b of busy){
      if(b.starts_at<day+DAY&&b.ends_at>day&&!(b.starts_at<=day&&b.ends_at>=day+DAY))ranges.push([Math.max(0,(b.starts_at-day)/60),Math.min(1440,(b.ends_at-day)/60)]);
    }
  }
  const rows=[];
  if(ranges.length){
    const min=Math.floor(Math.min(...ranges.map(r=>r[0]))/SLOT_MINUTES)*SLOT_MINUTES;
    const max=Math.ceil(Math.max(...ranges.map(r=>r[1]))/SLOT_MINUTES)*SLOT_MINUTES;
    for(let minute=min;minute<max;minute+=SLOT_MINUTES){
      const cells=days.map((d,i)=>{
        const day=start+i*DAY,starts_at=day+minute*60;
        const overlaps=finish=>busy.some(b=>b.starts_at<finish&&b.ends_at>starts_at);
        const intervals=hours.filter(h=>h.weekday===d.weekday&&minute>=h.start_minute&&minute<h.end_minute);
        let status;
        if(starts_at<=current||day>today+90*DAY)status="closed";
        else if(durationMinutes&&intervals.some(h=>minute+durationMinutes<=h.end_minute)&&!overlaps(starts_at+durationMinutes*60))status="available";
        else if(overlaps(starts_at+SLOT_MINUTES*60))status="busy";
        else if(!intervals.length)status="closed";
        else if(!durationMinutes)status="free";
        else status="unfit";
        return {status,starts_at};
      });
      rows.push({minute,cells});
    }
  }
  return json({days,rows,hasHours:hours.length>0,durationMinutes});
}


// Private weekly agenda: exact appointment and block intervals, including cancelled history.
export async function ownerWeek(db,params){
  const start=parseDate(params.get("date"));
  const today=Math.floor((now()-OFFSET)/DAY)*DAY+OFFSET;
  const first=t=>t-((new Date((t-OFFSET)*1000).getUTCDay()+6)%7)*DAY;
  if(start===null||first(start)!==start||start<first(today-90*DAY)||start>first(today+366*DAY))return error("Semana inválida.");
  const end=start+7*DAY;
  const result=await db.batch([
    db.prepare("SELECT weekday,start_minute,end_minute FROM weekly_hours ORDER BY weekday,start_minute"),
    db.prepare("SELECT id,service_id,service_name,duration_minutes,starts_at,ends_at,customer_name,customer_email,customer_phone,status,is_test FROM appointments WHERE starts_at<? AND ends_at>? ORDER BY starts_at").bind(end,start),
    db.prepare("SELECT id,starts_at,ends_at,reason FROM availability_blocks WHERE starts_at<? AND ends_at>? ORDER BY starts_at").bind(end,start)
  ]);
  return json({start,hours:result[0].results,appointments:result[1].results,blocks:result[2].results});
}
