const MAX=60;
const MAX_TEXT=300;
const str=(v,n=MAX_TEXT)=>String(v??"").replace(/[\x00-\x1f\x7f]/g," ").slice(0,n);
// Strip credentials, query strings and fragments. Avoid storing private link tokens, cookies or stacks.
export function safeText(value,n=MAX_TEXT){
  return str(value,2000).replace(/https?:\/\/[^\s<>"']+/gi,x=>{
    try{const u=new URL(x);return u.origin+u.pathname;}catch{return "[URL]";}
  }).replace(/([?&][\w.-]+=)[^\s&]+/g,"$1…").replace(/\b((?:bearer|token|password|authorization|cookie)\s*[:= ]\s*)[^\s,;]+/gi,"$1…").slice(0,n);
}
export function audioError(code){
  switch(Number(code)){
    case 1:return "Загрузка аудио прервана.";
    case 2:return "Сетевая ошибка при загрузке аудио. Проверь доступ к файлу.";
    case 3:return "Ошибка декодирования аудио. Проверь формат или целостность файла.";
    case 4:return "Источник аудио недоступен или формат не поддерживается (в том числе возможен HTTP 404).";
    default:return "Не удалось загрузить аудиофайл.";
  }
}
export function diagnostic({code,message,detail="",kind="module",severity="error",track="",source="",at=Date.now(),id="",origin=""}={}){
  return {id:str(id,100),at:Number.isFinite(at)&&at>=0&&at<=8640000000000000?at:Date.now(),code:str(code,45),kind:str(kind,20),
    severity:severity==="warning"?"warning":"error",message:safeText(message),detail:safeText(detail),
    track:safeText(track,100),source:safeText(source,160),origin:safeText(origin,100)};
}
export function appendDiagnostic(log,entry){
  if(!entry.code||!entry.message)return log;
  if(entry.id&&log.some(e=>e.id===entry.id&&e.origin===entry.origin))return log;
  const last=log.find(e=>e.origin===entry.origin&&e.code===entry.code&&e.message===entry.message&&e.detail===entry.detail&&e.track===entry.track&&e.source===entry.source);
  if(last&&Math.abs(entry.at-last.at)<15000)return log;
  return [entry,...log].slice(0,MAX);
}
// Foundry module sockets broadcast within a world. Transmit only the shared media identifier,
 // bounded code and public-facing explanation; private URLs and browser exception text stay local.
export function forWorld(entry){
  if(!entry)return null;
  const source=entry.kind==="youtube"?entry.source:entry.kind==="audio"?entry.source.split("/").pop()?.split(/[?#]/)[0]:"";
  const message=["MODULE_ACTION","POPUP_INIT","YT_INIT"].includes(entry.code)?"Ошибка модуля; подробности в локальном журнале игрока.":entry.message;
  return {...entry,message,origin:"",source:source||"",detail:entry.kind==="youtube"&&/^YT_\d+$/.test(entry.code)?"YouTube onError="+entry.code.slice(3):""};
}
export function readRemoteDiagnostic(value){
  if(!value||typeof value!=="object"||Array.isArray(value)||typeof value.code!=="string"||typeof value.message!=="string"||typeof value.id!=="string"||!value.id||!Number.isFinite(value.at))return null;
  if(value.code.length>45||value.message.length>MAX_TEXT||value.id.length>100)return null;
  // Only accept bounded strings; never use reports to execute actions or interpolate HTML.
  for(const key of ["kind","severity","detail","track","source"])if(typeof value[key]!=="string"||value[key].length>MAX_TEXT)return null;
  return diagnostic(value);
}
export function formatDiagnostics(entries){
  return entries.map(e=>[
    new Date(e.at).toISOString()+" | "+(e.origin||"Этот клиент")+" | "+e.severity+" | "+e.kind+" "+e.code,
    e.track&&"Трек: "+e.track,e.source&&"Источник: "+e.source,e.message,e.detail&&"Детали: "+e.detail
  ].filter(Boolean).join("\n")).join("\n\n");
}
