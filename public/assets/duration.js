// Duration inputs use elapsed hours and minutes, not a time of day.
// Storage and scheduling continue using integer minutes.
export function formatDuration(minutes){
  if(!Number.isInteger(minutes)||minutes<0)return "";
  return Math.floor(minutes/60)+":"+String(minutes%60).padStart(2,"0");
}
export function durationLabel(minutes){
  const value=formatDuration(minutes);
  return value?value+" h":"";
}
export function parseDuration(value){
  const match=/^(\d{1,2})(?::([0-5]\d))?$/.exec(String(value).trim());
  if(!match)return NaN;
  const minutes=Number(match[1])*60+Number(match[2]||0);
  return minutes>=5&&minutes<=720?minutes:NaN;
}
