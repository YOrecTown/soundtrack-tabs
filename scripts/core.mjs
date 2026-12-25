export const MODULE = "soundtrack-tabs";
export const DEFAULT_TABS = [
  {id:"ambient",name:"Атмосфера",tracks:[]},
  {id:"combat",name:"Бой",tracks:[]},
  {id:"tension",name:"Напряжение",tracks:[]},
  {id:"rest",name:"Отдых",tracks:[]}
];
const VIDEO = /^[A-Za-z0-9_-]{11}$/;
export const validVideo = v => typeof v === "string" && VIDEO.test(v);
export function parseSeconds(t) {
  if (!t) return 0;
  if (/^\d+$/.test(t)) return Math.min(Number(t), 43200);
  const x = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
  return x ? Math.min((+x[1]||0)*3600+(+x[2]||0)*60+(+x[3]||0),43200) : 0;
}
export function inspectVideo(input, depth=0) {
  let source = String(input ?? "").replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g,"").trim();
  if (!source) return {error:"empty"};
  if (source.length>4096) return {error:"format"};
  source = source.replace(/&(?:amp;|#38;|#x26;)/gi,"&");
  const markdown=source.match(/^\[[^\]\r\n]*\]\(\s*<?([^<>\s]+)>?\s*\)$/);
  if(markdown)source=markdown[1];
  else if(/^[<"]/.test(source) && /[>"]$/.test(source))source=source.slice(1,-1).trim();
  if(validVideo(source))return {video:source,start:0};
  try {
    if(source.startsWith("//"))source="https:"+source;
    if(!/^https?:\/\//i.test(source))source="https://"+source;
    const url=new URL(source);
    if(url.username||url.password||url.port)return {error:"host"};
    const hosts=["youtube.com","www.youtube.com","m.youtube.com","music.youtube.com"];
    const short=url.hostname==="youtu.be";
    const privacy=["www.youtube-nocookie.com","youtube-nocookie.com"].includes(url.hostname);
    if(!short&&!privacy&&!hosts.includes(url.hostname))return {error:"host"};
    const p=url.pathname.split("/").filter(Boolean);
    let id;
    if(short && p.length===1)id=p[0];
    else if(privacy && p[0]==="embed" && p.length===2)id=p[1];
    else if(!privacy && !short){
      if(p[0]==="watch" && p.length===1)id=url.searchParams.get("v");
      if(["embed","shorts","live","v"].includes(p[0]) && p.length===2)id=p[1];
      if(p[0]==="attribution_link" && depth===0){
        const target=url.searchParams.get("u");
        if(target?.startsWith("/")&&!/^\/[/\\]/.test(target))return inspectVideo(new URL(target,"https://www.youtube.com").href,1);
      }
    }
    if(id)id=decodeURIComponent(id);
    if(!validVideo(id))return {error:url.searchParams.has("list")&&!id?"playlist":"video"};
    return {video:id,start:parseSeconds(url.searchParams.get("t") || url.searchParams.get("start") || new URLSearchParams(url.hash.slice(1)).get("t"))};
  } catch {return {error:"format"};}
}
export function parseVideo(input) {
  const result=inspectVideo(input);
  return result.error ? null : result;
}
export function pasteVideo(clipboard) {
  const plain=clipboard?.getData("text/plain")||"";
  if(parseVideo(plain))return plain;
  const html=clipboard?.getData("text/html")||"";
  // Read only the href attribute. Never render pasted HTML or load its resources.
  const links=[...html.slice(0,32768).matchAll(/<a\b[^>]*?\shref\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>/gi)];
  if(links.length!==1)return plain;
  const href=links[0][1]??links[0][2];
  return parseVideo(href)?href:plain;
}
export function position(state, now) {
  if (!Number.isFinite(state?.base)) return 0;
  return Math.max(0, state.base + (state.mode === "playing" && Number.isFinite(state.at) ? Math.max(0,now-state.at)/1000 : 0));
}
export function nextInTab(library, tabId, trackId) {
  const tracks=library.find(t=>t.id===tabId)?.tracks || [];
  const at=tracks.findIndex(t=>t.id===trackId);
  return at>=0 ? tracks[at+1] || null : null;
}
export function clampVolume(n) { return Math.min(100,Math.max(0,Math.round(Number.isFinite(+n)?+n:35))); }
export function youtubeError(code) {
  switch(code){
    case 2: return "Ссылка не подходит для плеера YouTube.";
    case 5: return "Браузер не смог воспроизвести это видео.";
    case 100: return "Видео удалено, закрыто или недоступно.";
    case 101: case 150: return "Автор запретил встраивание видео. Мастер может выбрать другой трек.";
    case 153: return "YouTube не получил HTTP Referer или идентификацию клиента. Проверь настройки встраивания и браузера.";
    default: return "YouTube не смог воспроизвести трек. Проверьте доступ у себя в браузере.";
  }
}

export const STATUS_LABELS = Object.freeze({
  off:"Не подключал музыку",
  optedout:"Выключил у себя",
  waiting:"Подключён · ожидает трек",
  loading:"Подключается",
  click:"Браузер ждёт нажатия",
  playing:"Плеер играет",
  muted:"Плеер играет · громкость 0%",
  paused:"Общая пауза",
  localpause:"Пауза у игрока",
  hidden:"Вкладка свёрнута",
  error:"Плеер сообщил об ошибке"
});
export function listenerCode(x) {
  if (x.optedOut) return "optedout";
  if (!x.joined) return "off";
  if (!x.active) return "waiting";
  if (x.error) return "error";
  if (x.hidden) return "hidden";
  if (x.paused) return "paused";
  if (x.blocked) return "click";
  if (x.localPaused) return "localpause";
  if (x.playing) return x.volume===0 ? "muted" : "playing";
  return "loading";
}
export function reconnectState(state, now, refresh) {
  if((!playable(state)&&!validVideo(state?.video)) || !["playing","paused"].includes(state?.mode)) return null;
  return {...state,refresh,base:position(state,now),at:now};
}


export function inspectAudio(value) {
  const s=typeof value==="string"?value.trim():"";
  if(!s||s.length>2048||/[\u0000-\u001f\\]/.test(s)||/^\/\//.test(s))return null;
  try {
    const u=new URL(s,"https://soundtrack.invalid/");
    if(!/^https?:$/.test(u.protocol)||u.username||u.password||u.hash)return null;
    if(/(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com|googlevideo\.com)$/i.test(u.hostname))return null;
    if(!/\.(mp3|ogg|opus|wav|flac|aac|m4a|webm)$/i.test(u.pathname))return null;
    return s;
  }catch{return null;}
}
export const playable = t => !!inspectAudio(t?.audio);
export function fitPanel(box,w,h,minW,minH) {
  const clip=(n,lo,hi)=>Math.min(Math.max(lo,hi),Math.max(lo,n));
  const usableW=Math.max(1,w-16),usableH=Math.max(1,h-16);
  const width=clip(box.width,Math.min(minW,usableW),usableW);
  const height=clip(box.height,Math.min(minH,usableH),usableH);
  return {x:clip(box.x,8,w-width-8),y:clip(box.y,8,h-height-8),width,height};
}

export function trackSources(track) {
  const sources=[];
  if(playable(track))sources.push({kind:"audio",audio:track.audio});
  if(validVideo(track?.video))sources.push({kind:"youtube",video:track.video});
  return sources;
}
export function videoDock(bounds,w,h,right=w) {
  const size=200,gap=8;
  const end=Math.min(w,Math.max(size+2*gap,right));
  const maxX=Math.max(gap,end-size-gap),maxY=Math.max(gap,h-size-72);
  if(bounds&&[bounds.left,bounds.top,bounds.right,bounds.bottom].every(Number.isFinite)){
    if(bounds.right+gap<=maxX)return {x:Math.max(gap,Math.ceil(bounds.right+gap)),y:maxY};
    if(bounds.left-size-gap>=gap)return {x:Math.min(maxX,Math.floor(bounds.left-size-gap)),y:maxY};
    if(bounds.bottom+gap<=maxY)return {x:maxX,y:Math.max(gap,Math.ceil(bounds.bottom+gap))};
    if(bounds.top-size-gap>=gap)return {x:maxX,y:Math.min(maxY,Math.floor(bounds.top-size-gap))};
  }
  return {x:maxX,y:maxY};
}

export function seekSession(state, token, seconds, duration, now, revision){
  if(!token||state?.token!==token||!trackSources(state).length||!["playing","paused"].includes(state.mode))return null;
  if(!Number.isFinite(seconds)||!Number.isFinite(duration)||duration<1||!Number.isFinite(now)||!revision)return null;
  return {...state,base:Math.max(0,Math.min(seconds,duration-.1)),at:now,seek:revision};
}
