import {MODULE as M,DEFAULT_TABS,inspectVideo,pasteVideo,position,clampVolume,validVideo,inspectAudio,playable,fitPanel,videoDock,youtubeError,trackSources,seekSession,STATUS_LABELS,listenerCode,reconnectState} from "./core.mjs";
import {audioError,diagnostic,appendDiagnostic,readRemoteDiagnostic,formatDiagnostics,forWorld} from "./diagnostics.mjs";

const youtubeLoads=new WeakMap();
let youtube, ytKey, ytDock, ytMount, dockFrame, videoHost, popup, popupUI, popupReady, popupButton, hasVideoPlayed=false, timelineReady=false, seekTimer, adminSeek, library, state, volume, tab, root, player, interval, serial=Promise.resolve(), localError="";
let joined=false, blocked=false, pending=false, lastSeek=0, generation=0, playAttempt=0;
let optedOut=false, didInteract=false, statusKey="", statusesTimer;
const listeners=new Map();
const CHANNEL="module."+M;
let roster, badge, panelOpen=false;
let controls, admin, showAdmin=false, joinBtn, trackLabel, status, slider, sliderOut;
const newId=()=>foundry.utils.randomID(12);
const clock=()=>Number.isFinite(game.time?.serverTime) ? game.time.serverTime : Date.now();
const isGM=()=>!!game.user?.isGM;
const isVideo=()=>!playable(state)&&validVideo(state?.video);
const isActive=()=>(playable(state)||isVideo()) && ["playing","paused"].includes(state?.mode);
let diagnostics=[], latestIssue=null, diagBox, diagText, diagButton, diagCounter=0;
const storageKey=()=>M+".diagnostics."+(game.world?.id||"world")+"."+(game.user?.id||"client");
function restoreDiagnostics(){
  try{const list=JSON.parse(globalThis.localStorage?.getItem(storageKey())||"[]");diagnostics=Array.isArray(list)?list.slice(0,60).map(readRemoteDiagnostic).filter(Boolean):[];}catch{diagnostics=[];}
}
function persistDiagnostics(){try{globalThis.localStorage?.setItem(storageKey(),JSON.stringify(diagnostics));}catch{}}
function refreshDiagnostics(){
  if(diagButton)diagButton.textContent="Ошибки"+(diagnostics.length?" ("+diagnostics.length+")":"");
  if(diagText)diagText.value=formatDiagnostics(diagnostics)||"Ошибок пока нет.";
}
function saveIssue(entry){
  const next=appendDiagnostic(diagnostics,entry);
  if(next===diagnostics)return false;
  diagnostics=next;persistDiagnostics();refreshDiagnostics();return true;
}
function reportIssue(code,message,{detail="",severity="error",kind=isVideo()?"youtube":playable(state)?"audio":"module",fatal=false,popupNotice=true}={}){
  const entry=diagnostic({code,message,detail,severity,kind,track:state?.title||"",source:kind==="youtube"?state?.video:kind==="audio"?state?.audio:"",id:Date.now()+"-"+(++diagCounter),origin:game.user?.name||"Этот клиент"});
  if(fatal)localError="["+entry.code+"] "+entry.message;
  const fresh=saveIssue(entry);
  if(fatal||severity==="warning")latestIssue=entry;
  if(fresh){
    const text="Саундтрек ["+entry.code+"]: "+entry.message;
    if(popupNotice){if(severity==="warning")ui.notifications?.warn(text);else ui.notifications?.error(text);}
    if(!isGM()&&game.user?.id)try{game.socket?.emit?.(CHANNEL,{type:"diagnostic",id:game.user.id,track:stamp(),issue:forWorld(entry)});}catch{}
    console[severity==="warning"?"warn":"error"]?.("[Soundtrack Tabs]",entry);
  }
  return entry;
}
const notify=e=>reportIssue("MODULE_ACTION",e?.message||String(e),{kind:"module",detail:e?.name||""});
async function copyDiagnostics(host=globalThis){
  const output="Soundtrack Tabs "+(game.modules?.get?.(M)?.version||"0.1.10")+" · Foundry "+(game.version||"неизвестно")+"\n\n"+(formatDiagnostics(diagnostics)||"Ошибок пока нет.");
  try{await host.navigator.clipboard.writeText(output);ui.notifications?.info("Журнал ошибок скопирован.");}
  catch{if(diagBox){setPanel(true);diagBox.hidden=false;diagText?.focus?.();diagText?.select?.();}
    ui.notifications?.info("Журнал открыт. Выдели текст и скопируй Ctrl+C.");}
}
function toggleDiagnostics(){if(diagBox){diagBox.hidden=!diagBox.hidden;refreshDiagnostics();}}

const clone=(o)=>foundry.utils.deepClone(o);
function node(tag, name, cls) { const n=document.createElement(tag); if (name) n.textContent=name; if(cls)n.className=cls; return n; }
function button(text, cb, title) {
  const b=node("button",text); b.type="button"; if(title)b.title=title; 
  b.addEventListener("click", e=>{ e.stopPropagation(); Promise.resolve().then(cb).catch(notify); });
  return b;
}
function directly(text, cb, title) {
  const b=node("button",text); b.type="button"; if(title)b.title=title;
  b.addEventListener("click",e=>{ e.stopPropagation(); try{cb()}catch(x){notify(x)} });
  return b;
}
function textInput(label, placeholder) { const t=node("input"); t.type="text"; t.placeholder=placeholder||""; t.setAttribute("aria-label",label); return t; }
function validTitle(v) { return String(v ?? "").trim().slice(0,100); }
function sync(force=false) {
  try{syncInternal(force);}catch(e){reportIssue("AUDIO_SYNC","Не удалось синхронизировать аудио.",{detail:e?.message,fatal:true});updateLabels();}
}
function syncInternal(force=false) {
  if(isVideo()){syncVideo(force);return;}
  if(!player||!joined||!isActive()||localError) return;
  if(player.readyState>=1 && (force || (state.mode==="playing" && !player.paused && Date.now()-lastSeek>5500))){
    const target=position(state,clock());
    const limit=Number.isFinite(player.duration)?Math.min(target,Math.max(0,player.duration-.1)):target;
    if(Math.abs(player.currentTime-limit)>(force ? .25 : 3.5)){
      try{player.currentTime=limit;lastSeek=Date.now();}catch(e){reportIssue("AUDIO_SEEK","Не удалось перемотать аудио.",{detail:e?.message,severity:"warning"});}
    }
  }
  if(state.mode==="paused"){
    playAttempt++;pending=false;blocked=false;player.pause();
  } else if(force && player.paused && !pending && !blocked) {
    const current=player,attempt=++playAttempt;
    pending=true;
    current.play().catch(e=>{
      if(player!==current || attempt!==playAttempt || state.mode!=="playing")return;
      if(e.name==="NotAllowedError"){blocked=true;reportIssue("AUDIO_AUTOPLAY_BLOCKED","Браузер заблокировал автозапуск. Нажми «Разрешить звук».",{severity:"warning",detail:e.message});}
      else if(e.name!=="AbortError")reportIssue("AUDIO_PLAY_FAILED","Не удалось проиграть аудио.",{detail:e.name+": "+e.message,fatal:true});
    }).finally(()=>{if(player===current&&attempt===playAttempt){pending=false;updateLabels();}});
  }
}
function isPlaying(){
  return isVideo()?youtube?.getPlayerState?.()===1:!!player&&!player.paused&&player.readyState>=3;
}
function placeVideo(){
  if(!ytDock||ytDock.hidden)return;
  const c=globalThis.canvas;
  const r=c?.dimensions?.rect||c?.dimensions?.sceneRect;
  const matrix=c?.stage?.worldTransform;
  let bounds;
  if(r&&matrix?.apply){
    const first=matrix.apply({x:r.x,y:r.y});
    const last=matrix.apply({x:r.x+r.width,y:r.y+r.height});
    const surface=(c.app?.renderer?.canvas||c.app?.view)?.getBoundingClientRect?.();
    const screen=c.app?.renderer?.screen;
    const sx=surface?.width&&screen?.width?surface.width/screen.width:1;
    const sy=surface?.height&&screen?.height?surface.height/screen.height:1;
    bounds={left:(surface?.left||0)+Math.min(first.x,last.x)*sx,top:(surface?.top||0)+Math.min(first.y,last.y)*sy,
      right:(surface?.left||0)+Math.max(first.x,last.x)*sx,bottom:(surface?.top||0)+Math.max(first.y,last.y)*sy};
  }
  const sidebar=document.querySelector?.("#sidebar")?.getBoundingClientRect?.();
  const maxRight=sidebar&&sidebar.width>100&&sidebar.right>=window.innerWidth-12 ? sidebar.left : window.innerWidth;
  const pos=videoDock(bounds,window.innerWidth,window.innerHeight,maxRight);
  ytDock.style.left=pos.x+"px";ytDock.style.top=pos.y+"px";
}
function scheduleDock(){
  if(dockFrame||!ytDock||ytDock.hidden)return;
  if(typeof requestAnimationFrame!=="function"){placeVideo();return;}
  dockFrame=requestAnimationFrame(()=>{dockFrame=0;placeVideo();});
}
function popupOpen(){return !!popup&&!popup.closed;}
function closePopup(){
  const old=popup;popup=null;popupUI=null;popupReady=null;
  try {if(old&&!old.closed)old.close();}catch{}
}
function togglePopup(){
  if(popupOpen()){
    if(videoHost===popup)endPlayer();
    closePopup();
    if(isVideo()&&isActive()&&joined)startLocal();
    else updateLabels();
    return;
  }
  // The desktop client sends arbitrary URLs to the system browser; this is its own detached-window route.
  const route=foundry.utils.getRoute("detached/index.html");
  const child=window.open(route,"_blank","popup,width=360,height="+(isGM()?355:300)+",resizable=yes");
  if(!child||child.closed){
    reportIssue("POPUP_BLOCKED","Браузер заблокировал окно. Разреши всплывающие окна для Foundry или используй плеер у карты.",{kind:"youtube",severity:"warning"});
    return;
  }
  popup=child;
  popupReady=preparePopup(child,new URL(route,location.href||location.origin).pathname);
  popupReady.catch(e=>{if(popup===child){reportIssue("POPUP_INIT",e.message,{kind:"youtube",detail:e.name});closePopup();if(isVideo()&&isActive()&&joined)startLocal();else updateLabels();}});
  if(isVideo()&&isActive())startLocal();
  else if(!joined){joined=true;optedOut=false;if(isActive())startLocal();else updateLabels();}
  else updateLabels();
}
function checkPopup(){
  if(!popup||popupOpen())return;
  const wasVideo=videoHost===popup&&isVideo()&&isActive();popup=null;popupUI=null;popupReady=null;
  if(wasVideo){joined=false;optedOut=true;localError="";endPlayer();}
  updateLabels();
}
function popupText(title){
  if(popupOpen()&&popupUI)popupUI.label.textContent=title;
}
function applyVolume(value,userChange=false){
  volume=clampVolume(value);
  if(slider){slider.value=volume;sliderOut.textContent=volume+"%";}
  if(popupUI){popupUI.volume.value=volume;popupUI.percent.textContent=volume+"%";}
  if(player)player.volume=volume/100;
  youtube?.setVolume?.(volume);
  if(userChange&&volume>0&&youtube?.isMuted?.())youtube.unMute();
}
function saveVolume(){game.settings.set(M,"myVolume",volume).catch(notify);}
function wireVolume(input){
  input.addEventListener("input",()=>{applyVolume(input.value,true);updateLabels();});
  input.addEventListener("change",saveVolume);
}
function preparePopup(host,pathname){
  return new Promise((resolve,reject)=>{
    const deadline=Date.now()+6000;
    function check(){
      if(host.closed||popup!==host){reject(new Error("Окно YouTube закрыто."));return;}
      try{
        if(host.location.pathname===pathname&&host.document.readyState!=="loading"){
          popupUI=buildPopup(host);resolve(popupUI);updateLabels();return;
        }
      }catch(e){reject(e);return;}
      if(Date.now()>deadline){reject(new Error("Не удалось открыть отдельное окно YouTube."));return;}
      setTimeout(check,40);
    }
    check();
  });
}
function buildPopup(host){
  // Populate Foundry’s empty, same-origin detached window with the player.
  const doc=host.document;
  doc.title="Музыка Foundry · YouTube";
  const meta=doc.createElement("meta");meta.name="viewport";meta.content="width=device-width, initial-scale=1";
  const ref=doc.createElement("meta");ref.name="referrer";ref.content="strict-origin-when-cross-origin";
  const css=doc.createElement("link");css.rel="stylesheet";
  css.href=new URL(foundry.utils.getRoute("modules/"+M+"/styles/player-window.css"),location.href||location.origin).href;
  doc.head.append(meta,ref,css);
  const label=doc.createElement("header");label.setAttribute("role","status");label.textContent="Нет активного видео";
  const mount=doc.createElement("main");mount.setAttribute("aria-label","Плеер YouTube");
  const controls=doc.createElement("div");controls.className="window-volume";
  const name=doc.createElement("label");name.htmlFor="soundtrack-window-volume";name.textContent="Моя громкость";
  const input=doc.createElement("input");input.id=name.htmlFor;input.type="range";input.min="0";input.max="100";input.value=volume;
  const percent=doc.createElement("output");percent.textContent=volume+"%";
  const hint=doc.createElement("p");hint.textContent="Окно можно свернуть обычной кнопкой Windows или убрать с экрана через Alt+Tab.";
  wireVolume(input);
  const seek=isGM()?makeSeek(doc,"popup"):null;
  const errors=doc.createElement("button");errors.type="button";errors.textContent="Скопировать журнал ошибок";errors.addEventListener("click",()=>copyDiagnostics(host));
  controls.append(name,input,percent);doc.body.replaceChildren(label,controls,...(seek?[seek.row]:[]),mount,hint,errors);
  return {label,mount,volume:input,percent,seek};
}
function getYouTube(host){
  if(host.YT?.Player)return Promise.resolve(host.YT);
  if(!youtubeLoads.has(host)){
    const loading=new Promise((resolve,reject)=>{
      const doc=host.document;
      const script=doc.createElement("script");script.src="https://www.youtube.com/iframe_api";script.async=true;
      const stop=()=>{clearInterval(watch);clearTimeout(timeout);};
      const fail=(code)=>{stop();script.remove();const e=new Error("YouTube недоступен. Для этого игрока нужен доступ к YouTube.");e.code=code;reject(e);};
      const watch=setInterval(()=>{if(host.closed){fail("YT_WINDOW_CLOSED");return;}if(host.YT?.Player){stop();resolve(host.YT);}},100);
      const timeout=setTimeout(()=>fail("YT_API_TIMEOUT"),12000);script.addEventListener("error",()=>fail("YT_API_NETWORK"),{once:true});doc.head.append(script);
    }).catch(e=>{youtubeLoads.delete(host);throw e;});
    youtubeLoads.set(host,loading);
  }
  return youtubeLoads.get(host);
}
function endVideo(){
  const old=youtube;youtube=null;ytKey=null;hasVideoPlayed=false;timelineReady=false;
  const host=videoHost;videoHost=null;
  if(host&&host!==globalThis){
    if(host===popup)popupUI?.mount.replaceChildren();
    popupText("Нет активного видео");
  }
  try {old?.destroy();}catch{}
  ytMount?.replaceChildren();
}
function syncVideo(force=false){
  try{syncVideoInternal(force);}catch(e){reportIssue("YT_SYNC","Не удалось синхронизировать YouTube.",{detail:e?.message,fatal:true});updateLabels();}
}
function syncVideoInternal(force=false){
  if(!youtube||!joined||!isActive()||localError||pending)return;
  const wanted=position(state,clock());
  const duration=youtube.getDuration?.()||0;
  const target=duration?Math.min(wanted,Math.max(0,duration-.1)):wanted;
  if(ytKey!==state.token){
    ytKey=state.token;hasVideoPlayed=false;timelineReady=false;
    const options={videoId:state.video,startSeconds:target};
    if(state.mode==="playing")youtube.loadVideoById(options);
    else youtube.cueVideoById(options);
    lastSeek=Date.now();return;
  }
  if(force){
    if(Math.abs((youtube.getCurrentTime?.()||0)-target)>1){youtube.seekTo(target,true);lastSeek=Date.now();}
    if(state.mode==="playing")youtube.playVideo();
    else youtube.pauseVideo();
  } else if(state.mode==="playing"&&youtube.getPlayerState?.()===1&&Date.now()-lastSeek>5500
    &&Math.abs((youtube.getCurrentTime?.()||0)-target)>3.5){youtube.seekTo(target,true);lastSeek=Date.now();}
}
function finishVideo(){
  if(!isGM()||state.controller!==game.user.id||state.mode!=="playing")return;
  const token=state.token;
  queue(async()=>{
    const cur=game.settings.get(M,"session");
    if(cur?.token!==token||cur.mode!=="playing")return;
    const next=nextPlayable(game.settings.get(M,"library"),cur.tabId,cur.trackId);
    if(next)await playInternal(cur.tabId,next.id);
    else await sendState({mode:"stopped",token:newId()});
  }).catch(notify);
}
async function startYouTube(g){
  const host=videoHost=popupOpen()?popup:globalThis;
  const local=host===globalThis;
  pending=true;updateLabels();scheduleDock();
  const live=()=>generation===g&&joined&&isVideo()&&(local||(!host.closed&&host===popup));
  try{
    const container=local?ytMount:(await popupReady)?.mount;
    if(!container)throw new Error("Не удалось открыть содержимое отдельного окна.");
    if(!live())return;
    if(!local)popupText("Загружается: "+(state.title||"YouTube"));
    const Y=await getYouTube(host);if(!live())return;
    const mount=(local?document:host.document).createElement("div");container.replaceChildren(mount);
    youtube=new Y.Player(mount,{width:local?200:320,height:200,videoId:state.video,playerVars:{autoplay:0,controls:1,playsinline:1,origin:location.origin},events:{
      onReady(e){
        if(!live())return;
        youtube=e.target;pending=false;
        const iframe=e.target.getIframe?.();
        if(iframe){
          iframe.title="Видео YouTube";
          if(!/(^|; *)autoplay(?=[: ;]|$)/i.test(iframe.allow||""))iframe.allow=[iframe.allow,"autoplay"].filter(Boolean).join("; ");
        }
        youtube.setVolume(volume);syncVideo();updateLabels();
      },
      onAutoplayBlocked(){if(live()&&state.mode==="playing"){blocked=true;reportIssue("YT_AUTOPLAY_BLOCKED","Браузер заблокировал автозапуск YouTube. Нажми ▶ в видео.",{severity:"warning"});updateLabels();}},
      onStateChange(e){
        if(!live())return;
        if(e.data===1||e.data===5)timelineReady=true;
        if(e.data===1){
          blocked=false;hasVideoPlayed=true;
          if(state.mode==="paused")e.target.pauseVideo();
        }
        if(e.data===0&&hasVideoPlayed)finishVideo();
        updateLabels();
      },
      onError(e){if(live()){pending=false;reportIssue("YT_"+e.data,youtubeError(e.data),{detail:"YouTube IFrame API, onError="+e.data,fatal:true});endPlayer();updateLabels();}},
    }});
    setTimeout(()=>{if(live()&&pending){endPlayer();reportIssue("YT_READY_TIMEOUT","YouTube не ответил. Нажми «Повторить подключение».",{fatal:true});updateLabels();}},16000);
  }catch(e){if(live()){endPlayer();reportIssue(e.code||"YT_INIT",e.message||"Не удалось запустить плеер YouTube.",{detail:e.name,fatal:true});updateLabels();}}
}
function endPlayer() {
  generation++;playAttempt++;pending=false;blocked=false;
  endVideo();
  const old=player;player=null;
  if(old){old.pause();old.removeAttribute("src");old.load();}
}
function selfCode(){
  return listenerCode({optedOut,joined,active:isActive(),error:!!localError,
    paused:state?.mode==="paused",blocked,localPaused:isVideo()&&hasVideoPlayed&&youtube?.getPlayerState?.()===2,playing:isPlaying(),volume});
}
function stamp(){return isActive()?String(state.token||"")+":"+String(state.refresh||""):"idle";}
function sendReport(force=false){
  if(!game.user?.id)return;
  const code=selfCode(), track=stamp(), issue=["error","click"].includes(code)?latestIssue:null,key=code+"/"+track+"/"+(issue?.id||"");
  if(!force&&key===statusKey)return;
  statusKey=key;
  try{game.socket?.emit?.(CHANNEL,{type:"listener",id:game.user.id,code,track,issue:forWorld(issue)});}catch(e){reportIssue("SOCKET_REPORT","Не удалось отправить статус мастеру.",{kind:"module",detail:e.message,severity:"warning"});}
}
function renderRoster(){
  if(!roster||!isGM()||!showAdmin)return;
  const users=(game.users?.contents||[]).filter(u=>!u.isGM);
  const items=users.map(u=>{
    const report=listeners.get(u.id);
    let code,text;
    if(!u.active){code="offline";text="Не в мире";}
    else if(!report||Date.now()-report.seen>47000){code="unknown";text="Нет свежего статуса";}
    else if(report.track!==stamp()&&!["off","optedout"].includes(report.code)){code="loading";text="Обновляется";}
    else {code=report.code;text=STATUS_LABELS[code];if(report.issue&&["error","click"].includes(code))text+=" · ["+report.issue.code+"] "+report.issue.message;}
    const row=node("li",null,"st-listener");
    row.append(node("strong",u.name),node("span",text,"st-chip st-"+code));
    return row;
  });
  const ul=node("ul",null,"st-roster");
  ul.append(...items);
  const count=items.filter(x=>["playing","muted","paused","localpause","waiting"].some(c=>x.children[1]?.className==="st-chip st-"+c)).length;
  roster.replaceChildren(node("h4","Подключение игроков"+(items.length?" · "+count+"/"+items.length:"")),items.length?ul:node("p","В этом мире ещё нет игроков.","st-muted"));
}
function storeRemoteIssue(u,issue){
  if(!issue)return;
  const entry={...issue,origin:u.name||u.id,at:Date.now()};
  if(saveIssue(entry)){
    const msg="Саундтрек · "+entry.origin+" ["+entry.code+"]: "+entry.message;
    if(entry.severity==="warning")ui.notifications?.warn(msg);else ui.notifications?.error(msg);
  }
}
function listenPacket(p){
  if(p?.type==="status-request"){if(!isGM())sendReport(true);return;}
  if(!isGM()||!p||typeof p.id!=="string"||p.id.length>128)return;
  if(p.type==="diagnostic"){
    const u=game.users?.get?.(p.id),issue=readRemoteDiagnostic(p.issue);
    if(u&&!u.isGM&&issue)storeRemoteIssue(u,issue);
    return;
  }
  if(p.type!=="listener"||typeof p.id!=="string"||!Object.hasOwn(STATUS_LABELS,p.code)||typeof p.track!=="string"||p.track.length>128)return;
  const u=game.users?.get?.(p.id);if(!u||u.isGM)return;
  const issue=readRemoteDiagnostic(p.issue);storeRemoteIssue(u,issue);
  listeners.set(u.id,{code:p.code,track:p.track,issue,seen:Date.now()});renderRoster();
}
function earlyGesture(e){
  if(e.isTrusted===false||e.target?.closest?.('.soundtrack-tabs,[data-control="soundtrack-tabs"]'))return;
  didInteract=true;
  if(isVideo()||optedOut||!joined||!blocked||localError)return;
  blocked=false;sync(true);updateLabels();
}
function updateLabels(){
  if(!root)return;
  trackLabel.textContent=isActive()?state.title||"Аудиотрек":"Сейчас ничего не играет";
  if(ytDock)ytDock.hidden=popupOpen()||!isVideo()||!joined||!isActive()||!!localError;
  if(popupButton)popupButton.textContent=popupOpen()?"Вернуть YouTube к карте":"YouTube в отдельном окне";
  joinBtn.classList.toggle("st-needs-listen",!optedOut&&(!joined||blocked||!!localError));
  joinBtn.textContent=!joined?"Слушать":localError?"Повторить подключение":blocked?"Разрешить звук":"Отключить у себя";
  status.textContent=localError||(!joined?"Нажми «Слушать», чтобы включить музыку.":!isActive()?"Подключено. Ждём трек.":blocked?"Браузер ждёт клика. Нажми «Разрешить звук».":state.mode==="paused"?"Мастер поставил паузу.":isPlaying()?"Играет":isVideo()&&hasVideoPlayed&&youtube?.getPlayerState?.()===2?"Пауза в плеере YouTube. Нажми ▶ в окне видео.":isVideo()?"Подключается YouTube… Если видео на паузе, нажми ▶ в его окне.":"Загружается аудио…");
  if(popupOpen())popupText(isVideo()&&joined&&isActive()?(state.title||"YouTube")+" · "+(state.mode==="paused"?"Пауза":blocked?"Нажми ▶ в окне видео":localError||(isPlaying()?"Играет":"Подключается…")):"Нет активного видео");
  refreshMusicButton();
  sendReport();
  paintSeeks();
  if(isGM() && admin && !admin.hidden){updateTransport();renderRoster();}
}
function startLocal() {
  joined=true;optedOut=false;localError="";latestIssue=null;
  if(!isActive()){updateLabels();return;}
  endPlayer();
  const g=generation;
  if(isVideo()){startYouTube(g);return;}
  const audio=player=new Audio();
  audio.preload="auto";audio.volume=volume/100;
  const live=()=>g===generation&&audio===player;
  audio.addEventListener("loadedmetadata",()=>{if(live())sync(true);});
  for(const name of ["playing","pause","waiting","canplay"])audio.addEventListener(name,()=>{if(live())updateLabels();});
  audio.addEventListener("error",()=>{
    if(!live())return;
    const media=audio.error;reportIssue("MEDIA_"+(media?.code||"UNKNOWN"),audioError(media?.code),{detail:media?.message||"HTMLAudioElement error",fatal:true});
    updateLabels();
  });
  audio.addEventListener("ended",()=>{
    if(!live()||!isGM()||state.controller!==game.user.id||state.mode!=="playing")return;
    const finished=state.token;
    queue(async()=>{
      const cur=game.settings.get(M,"session");
      if(cur?.token!==finished||cur.mode!=="playing")return;
      const next=nextPlayable(game.settings.get(M,"library"),cur.tabId,cur.trackId);
      if(next)await playInternal(cur.tabId,next.id);
      else await sendState({mode:"stopped",token:newId()});
    }).catch(notify);
  });
  const absolute=/^https?:/i.test(state.audio);
  audio.src=absolute?state.audio:foundry.utils.getRoute(state.audio.replace(/^[/]+/,""));
  sync(true);updateLabels();
  const watchdog=setTimeout(()=>{if(live()&&isActive()&&!localError&&audio.readyState<2){reportIssue("AUDIO_LOAD_TIMEOUT","Аудио не загрузилось за 20 секунд. Проверь доступ к источнику.",{severity:"warning"});updateLabels();}},20000);
  watchdog?.unref?.();
}
function handleJoin(){
  if(blocked&&(player||youtube)&&!localError){blocked=false;sync(true);updateLabels();return;}
  if(joined&&!localError){joined=false;optedOut=true;endPlayer();closePopup();updateLabels();return;}
  didInteract=true;optedOut=false;startLocal();
}
function receive(s) {
  const old=state; state=s||{};
  if(!isActive()){endPlayer();localError="";latestIssue=null;updateLabels();return;}
  const changed=old?.token!==state.token||old?.audio!==state.audio||old?.video!==state.video;
  const reset=!!state.refresh&&state.refresh!==old?.refresh;
  if(changed&&!reset&&youtube&&!pending&&!localError&&isVideo()&&validVideo(old?.video)&&!playable(old)){
    blocked=false;latestIssue=null;syncVideo();updateLabels();return;
  }
  if(changed||reset){endPlayer();localError="";latestIssue=null;}
  if(!optedOut&&(joined||(didInteract&&!isGM()&&!isVideo()))&&!player&&!youtube&&!pending&&!localError)startLocal();
  else if(old?.mode!==state.mode||old?.seek!==state.seek)sync(true);
  updateLabels();
}
function nextPlayable(list,tabId,trackId){
  const tracks=list.find(t=>t.id===tabId)?.tracks||[];
  const idx=tracks.findIndex(t=>t.id===trackId);
  return idx<0?null:tracks.slice(idx+1).find(t=>trackSources(t).length)||null;
}
function queue(job) {
  if(!isGM())return Promise.resolve();
  const run=serial.then(job); serial=run.catch(()=>{}); return run;
}
function changeLibrary(fn){
  return queue(async()=>{
    const cur=clone(game.settings.get(M,"library"));
    if(fn(cur)===false)return;
    await game.settings.set(M,"library",cur); library=cur; renderAdmin();
  });
}
async function sendState(s){await game.settings.set(M,"session",s);if(state?.token!==s.token||state?.mode!==s.mode||state?.refresh!==s.refresh||state?.seek!==s.seek)receive(s);}
async function playInternal(tabId,trackId,kind){
  const cur=game.settings.get(M,"library");
  const t=cur.find(x=>x.id===tabId)?.tracks.find(x=>x.id===trackId);
  const sources=trackSources(t);
  const source=sources.find(x=>x.kind===(kind||sources[0]?.kind));
  if(!source)throw new Error("У трека нет доступного источника воспроизведения.");
  const {kind:type,...value}=source;
  await sendState({mode:"playing",...value,title:t.title,tabId,trackId,controller:game.user.id,base:type==="youtube" ? Number(t.start)||0 : 0,at:clock(),token:newId()});
  if(!joined)startLocal();
}
function pauseOrResume(){
  return queue(async()=>{
    const s=game.settings.get(M,"session"); if(!trackSources(s).length)return;
    await sendState({...s,mode:s.mode==="playing"?"paused":"playing",base:position(s,clock()),at:clock()});
  });
}
function nextTrack(){
  return queue(async()=>{
    const s=game.settings.get(M,"session");
    const t=nextPlayable(game.settings.get(M,"library"),s.tabId,s.trackId);
    if(t)await playInternal(s.tabId,t.id);
    else ui.notifications?.info("В этой вкладке больше нет треков.");
  });
}
function stopTrack(){return queue(()=>sendState({mode:"stopped",token:newId()}));}
function resetListeners(){
  return queue(async()=>{
    const s=game.settings.get(M,"session");
    const updated=reconnectState(s,clock(),newId());
    game.socket?.emit?.(CHANNEL,{type:"status-request"});
    if(!updated){ui.notifications?.info("Статусы обновляются. Активного трека нет.");return;}
    await sendState(updated);
    ui.notifications?.info("Плееры переподключаются к текущему месту трека.");
  });
}
function updateTransport(){
  const p=admin.querySelector("[data-pause]"), n=admin.querySelector("[data-next]"), s=admin.querySelector("[data-stop]");
  if(p){p.textContent=state?.mode==="paused"?"Продолжить всем":"Пауза всем";p.disabled=!isActive();}
  if(n)n.disabled=!isActive()||!nextPlayable(library,state.tabId,state.trackId);
  if(s)s.disabled=!isActive();
  for(const row of admin.querySelectorAll("[data-track]"))row.classList.toggle("st-active",isActive()&&row.dataset.track===state.trackId);
}
function getSelected(){return library.find(x=>x.id===tab)||library[0];}
function renderAdmin(){
  if(!admin||!isGM()||!showAdmin)return;
  const selected=getSelected();tab=selected?.id;
  admin.replaceChildren();
  const head=node("div",null,"st-strip st-panel-header");
  head.append(node("strong","Плейлисты мастера"),button("✕",()=>{showAdmin=false;admin.hidden=true;},"Закрыть список, не останавливая музыку"));
  const transport=node("div",null,"st-row");
  const pp=button("Пауза всем",pauseOrResume);pp.dataset.pause="yes";
  const nx=button("Следующий",nextTrack);nx.dataset.next="yes";
  const off=button("Стоп всем",stopTrack);off.dataset.stop="yes";
  transport.append(pp,nx,off,button("Переподключить плееры",resetListeners,"Сохранить текущий трек и позицию, заново открыть плееры"));
  const tabs=node("div",null,"st-tabs");
  tabs.setAttribute("aria-label","Вкладки музыки");
  for(const t of library){
    const b=button(t.name,()=>{tab=t.id;renderAdmin();});b.setAttribute("aria-pressed",String(t.id===tab));tabs.append(b);
  }
  const addtab=node("form",null,"st-form");
  const name=textInput("Название новой вкладки","Название вкладки");name.maxLength=100;
  const create=node("button","＋ Вкладка");create.type="submit";addtab.append(name,create);
  addtab.addEventListener("submit",e=>{e.preventDefault();const title=validTitle(name.value);if(!title)return;changeLibrary(l=>{if(l.length>=30)throw new Error("Достигнут предел: 30 вкладок.");tab=newId();l.push({id:tab,name:title,tracks:[]});}).catch(notify);});
  roster=node("section",null,"st-listeners");
  const body=node("div",null,"st-panel-body");
  adminSeek=makeSeek(document,"gm");
  body.append(transport,adminSeek.row,roster,tabs,addtab);
  admin.append(head,body);renderRoster();
  wirePanelHandle(admin,head,"playlist");
  if(!selected)return;
  const rename=node("form",null,"st-form");
  const rn=textInput("Название текущей вкладки","Название вкладки");rn.value=selected.name;rn.maxLength=100;
  const rb=node("button","Переименовать");rb.type="submit";
  rename.append(rn,rb,button("Удалить вкладку",()=>{
    if(!window.confirm("Удалить вкладку «"+selected.name+"» и её список треков?"))return;
    return changeLibrary(l=>{const i=l.findIndex(x=>x.id===selected.id);if(i<0)return false;l.splice(i,1);});
  }));
  rename.addEventListener("submit",e=>{e.preventDefault();const label=validTitle(rn.value);if(!label||label===selected.name)return;changeLibrary(l=>{const t=l.find(x=>x.id===selected.id);if(!t)return false;t.name=label;}).catch(notify);});
  const form=node("form",null,"st-form");
  const link=textInput("Аудиофайл или ссылка на YouTube","Путь к MP3 / OGG или ссылка");
  link.autocomplete="off"; link.spellcheck=false; link.inputMode="url";
  link.addEventListener("paste",e=>{
    if(!e.clipboardData)return;
    const value=pasteVideo(e.clipboardData);
    if(value && value!==e.clipboardData.getData("text/plain")){e.preventDefault();link.value=value;}
  });
  const title=textInput("Название трека по желанию","Название необязательно");title.maxLength=100;
  const save=node("button","＋ Трек");save.type="submit"; form.append(link,title,button("Выбрать файл",()=>pickAudio(path=>{link.value=path;})),save);
  form.addEventListener("submit",e=>{
    e.preventDefault();const audio=inspectAudio(link.value);
    const parsed=audio?{audio,start:0}:inspectVideo(link.value);
    if(parsed.error){
      const messages={
        empty:"Поле «Ссылка на ролик YouTube» пустое. Вставь туда адрес, не в поле названия.",
        playlist:"В ссылке только плейлист. Открой нужный ролик и скопируй его адрес через «Поделиться».",
        host:"Нужен аудиофайл (например, MP3 или OGG) или ссылка на ролик YouTube.",
        video:"В ссылке YouTube не найден ролик. Открой само видео и скопируй его адрес через «Поделиться».",
        format:"Не удалось разобрать адрес. Вставь одну ссылку на ролик."
      };
      notify(new Error(messages[parsed.error]));return;
    }
    const label=validTitle(title.value)||validTitle(audio?audio.split("/").pop().split("?")[0]:"YouTube · "+parsed.video);
    changeLibrary(l=>{const target=l.find(x=>x.id===selected.id);if(!target)return false;if(target.tracks.length>=200)throw new Error("В плейлисте уже 200 треков."); target.tracks.push({...parsed,id:newId(),title:label});}).catch(notify);
  });
  const list=node("ol",null,"st-list");
  for(const [index,t] of selected.tracks.entries()){
    const item=node("li");item.dataset.track=t.id;
    if(playable(t))item.append(button("▶ Аудио",()=>queue(()=>playInternal(selected.id,t.id,"audio")),"Включить аудио всем: "+t.title));
    if(validVideo(t.video)){
      item.append(button("▶ YouTube",()=>queue(()=>playInternal(selected.id,t.id,"youtube")),"Включить YouTube всем: "+t.title));
      if(!playable(t))item.append(button("Привязать аудио",()=>pickAudio(path=>{
        const audio=inspectAudio(path);if(!audio){notify(new Error("Выбери поддерживаемый аудиофайл."));return;}
        changeLibrary(l=>{const track=l.find(x=>x.id===selected.id)?.tracks.find(x=>x.id===t.id);if(!track)return false;track.audio=audio;}).catch(notify);
      })));
    }
    item.append(node("span",t.title));
    for(const [delta,char,tooltip] of [[-1,"↑","Выше"],[1,"↓","Ниже"]]){
      const move=button(char,()=>changeLibrary(l=>{const tracks=l.find(x=>x.id===selected.id)?.tracks;if(!tracks)return false;const i=tracks.findIndex(x=>x.id===t.id),j=i+delta;if(i<0||j<0||j>=tracks.length)return false;[tracks[i],tracks[j]]=[tracks[j],tracks[i]];}),tooltip);
      move.disabled=(index+delta<0||index+delta>=selected.tracks.length);item.append(move);
    }
    item.append(button("✕",()=>changeLibrary(l=>{const target=l.find(x=>x.id===selected.id);if(!target)return false;target.tracks=target.tracks.filter(x=>x.id!==t.id);}),"Убрать из плейлиста: "+t.title));
    list.append(item);
  }
  body.append(rename,form,node("p","Аудиофайлы играют без видео. YouTube открывает компактное видео у края карты.","st-muted"),selected.tracks.length?list:node("p","Вкладка пока пуста.","st-muted"));
  updateTransport();paintSeeks();
}
function setPanel(open){
  panelOpen=!!open;
  if(controls)controls.hidden=!panelOpen;
  if(admin)admin.hidden=!panelOpen||!showAdmin;
  if(panelOpen&&showAdmin)renderAdmin();
  if(panelOpen){restorePanel(controls,"controls");if(showAdmin)restorePanel(admin,"playlist");}
  updateLabels();
}
function needsMusic(){
  return !isGM()&&!optedOut&&(!optedOut&&(!joined||blocked||!!localError));
}
function refreshMusicButton(){
  const urgent=needsMusic();
  for(const b of [badge,document.querySelector?.('[data-control="soundtrack-tabs"]')]){
    if(!b)continue;
    b.classList.toggle("st-music-alert",urgent);
    b.setAttribute("aria-expanded",String(panelOpen));
    b.setAttribute("aria-label",urgent?"Музыка: нажми, чтобы подключить звук":"Музыка: открыть или свернуть настройки");
  }
}
Hooks.on?.("getSceneControlButtons", controls=>{
  controls[M]={name:M,title:"Музыка",icon:"fa-solid fa-music",order:-100,visible:true,tools:{},onChange(_event,active){if(active)setPanel(!panelOpen);}};
});
Hooks.on?.("renderSceneControls",()=>{
  const b=document.querySelector('[data-control="soundtrack-tabs"]');
  if(b&&!b.dataset.stBound){
    b.dataset.stBound="1";
    b.addEventListener("click",event=>{event.preventDefault();event.stopPropagation();setPanel(!panelOpen);});
  }
  refreshMusicButton();
});
function seekDuration(){
  if(!isActive())return 0;
  const n=playable(state)?player?.duration:timelineReady?youtube?.getDuration?.():0;
  return Number.isFinite(n)&&n>=1?n:0;
}
function timeLabel(seconds){
  const n=Math.max(0,Math.floor(seconds))||0;
  const m=Math.floor(n/60),s=String(n%60).padStart(2,"0");
  if(m<60)return m+":"+s;
  return Math.floor(m/60)+":"+String(m%60).padStart(2,"0")+":"+s;
}
function makeSeek(doc,id){
  const row=doc.createElement("div");row.className="st-seek";
  const label=doc.createElement("label");label.textContent="Перемотать всем";label.htmlFor="soundtrack-seek-"+id;
  const input=doc.createElement("input");input.id=label.htmlFor;input.type="range";input.min="0";input.max="1";input.step="1";input.disabled=true;
  const out=doc.createElement("output");out.textContent="—";
  const ui={row,input,out,token:null,draft:false,editToken:null};
  input.title="Отпусти бегунок, чтобы перемотать трек всем слушателям";
  function preview(){out.textContent=timeLabel(Number(input.value))+" / "+timeLabel(seekDuration());}
  input.addEventListener("pointerdown",()=>{if(!input.disabled)ui.editToken=ui.token;});
  input.addEventListener("pointercancel",()=>{ui.editToken=null;ui.draft=false;paintSeeks();});
  input.addEventListener("input",()=>{
    if(input.disabled)return;
    ui.editToken??=ui.token;ui.draft=true;preview();
  });
  input.addEventListener("change",()=>{
    const token=ui.editToken??ui.token,seconds=Number(input.value),duration=seekDuration();
    ui.draft=false;ui.editToken=null;
    if(input.disabled)return;
    queue(async()=>{
      const next=seekSession(game.settings.get(M,"session"),token,seconds,duration,clock(),newId());
      if(next)await sendState(next);
    }).catch(notify);
  });
  input.addEventListener("blur",()=>{ui.draft=false;ui.editToken=null;paintSeeks();});
  row.append(label,input,out);
  return ui;
}
function paintSeeks(){
  if(!isGM())return;
  const duration=seekDuration();
  for(const seek of [adminSeek,popupUI?.seek]){
    if(!seek)continue;
    if(seek.token!==state?.token){seek.token=state?.token;seek.draft=false;}
    seek.input.disabled=!duration;
    seek.input.max=String(Math.max(1,Math.floor(duration)));
    if(!duration){seek.out.textContent="—";seek.input.value=0;continue;}
    if(seek.draft)continue;
    const pos=Math.floor(Math.min(duration,position(state,clock())));
    seek.input.value=pos;seek.out.textContent=timeLabel(pos)+" / "+timeLabel(duration);
  }
}
function pickAudio(callback) {
  const Picker=foundry.applications?.apps?.FilePicker?.implementation;
  if(!Picker)throw new Error("Не удалось открыть список файлов Foundry. Вставь путь к файлу вручную.");
  new Picker({type:"audio",callback}).render({force:true});
}
let panelLayout={}, frontPanel=0;
const sizes={controls:[260,145],playlist:[320,200]};
function applyBox(panel,key,box) {
  if(!box||!["x","y","width","height"].every(k=>Number.isFinite(box[k])))return;
  const fitted=fitPanel(box,window.innerWidth,window.innerHeight,...sizes[key]);
  Object.assign(panel.style,{position:"fixed",right:"auto",bottom:"auto",left:fitted.x+"px",top:fitted.y+"px",
    width:fitted.width+"px",height:fitted.height+"px"});
}
function restorePanel(panel,key){if(panel&&!panel.hidden)applyBox(panel,key,panelLayout[key]);}
function wirePanelHandle(panel,header,key){
  if(!panel.dataset.focusBound){
    panel.dataset.focusBound="1";
    panel.addEventListener("pointerdown",()=>{panel.style.zIndex=String(++frontPanel);},true);
  }
  const grip=directly("⤡",()=>{},"Изменить размер (или стрелками с клавиатуры)");
  grip.className="st-grip";
  panel.append(grip);
  const rect=()=>{const {left:x,top:y,width,height}=panel.getBoundingClientRect();return {x,y,width,height};};
  const save=()=>{
    panelLayout={...panelLayout,[key]:rect()};
    game.settings.set(M,"panelLayout",panelLayout).catch(notify);
  };
  function bind(handle,mode){
    let drag;
    handle.addEventListener("pointerdown",e=>{
      if(e.button!==0||(mode==="move"&&e.target.closest?.("button,a,input")))return;
      e.preventDefault();e.stopPropagation();
      drag={id:e.pointerId,x:e.clientX,y:e.clientY,box:rect(),moved:false};
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener("pointermove",e=>{
      if(drag?.id!==e.pointerId)return;
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
      if(!dx&&!dy&&!drag.moved)return;
      drag.moved=true;
      const b=drag.box;
      applyBox(panel,key,mode==="move"?{...b,x:b.x+dx,y:b.y+dy}:{...b,width:b.width+dx,height:b.height+dy});
    });
    function finish(e){if(drag?.id!==e.pointerId)return;const {moved}=drag;drag=null;if(moved)save();}
    for(const event of ["pointerup","pointercancel","lostpointercapture"])handle.addEventListener(event,finish);
  }
  bind(header,"move");bind(grip,"size");
  grip.addEventListener("keydown",e=>{
    const d={ArrowLeft:[-16,0],ArrowRight:[16,0],ArrowUp:[0,-16],ArrowDown:[0,16]}[e.key];if(!d)return;
    const b=rect();e.preventDefault();e.stopPropagation();applyBox(panel,key,{...b,width:b.width+d[0],height:b.height+d[1]});save();
  });
}
function createUI(){
  root=node("div",null,"soundtrack-tabs");
  root.id="soundtrack-tabs-ui";
  badge=directly("♫",()=>setPanel(!panelOpen),"Открыть или свернуть музыку");
  badge.className="st-music-badge";
  controls=node("div",null,"st-dock");
  controls.hidden=true;
  const titleBar=node("div",null,"st-panel-header");
  titleBar.append(node("strong","Музыка"),directly("×",()=>setPanel(false),"Свернуть настройки музыки"));
  const body=node("div",null,"st-panel-body");
  controls.append(titleBar,body);
  wirePanelHandle(controls,titleBar,"controls");
  const line=node("div",null,"st-row st-personal-volume");
  const volLabel=node("label","Моя громкость");
  slider=node("input");slider.type="range";slider.min="0";slider.max="100";slider.value=volume; slider.id="soundtrack-tabs-volume";volLabel.htmlFor=slider.id;
  sliderOut=node("output",volume+"%");
  wireVolume(slider);
  line.append(volLabel,slider,sliderOut);body.append(line);
  if(isGM())body.append(button("Плейлисты",()=>{showAdmin=!showAdmin;admin.hidden=!showAdmin||!panelOpen;if(showAdmin){renderAdmin();restorePanel(admin,"playlist");admin.style.zIndex=String(++frontPanel);}}));
  trackLabel=node("strong");
  joinBtn=directly("Слушать",handleJoin);
  status=node("p",null,"st-muted");status.role="status";
  popupButton=directly("YouTube в отдельном окне",togglePopup,"Открывает одно окно для всех следующих роликов");
  const song=node("div",null,"st-song");song.append(trackLabel,joinBtn,popupButton,status);
  diagButton=directly("Ошибки",toggleDiagnostics,"Открыть журнал ошибок воспроизведения");
  song.append(diagButton);
  diagBox=node("section",null,"st-diagnostics");diagBox.hidden=true;
  const header=node("div",null,"st-row");header.append(node("strong","Журнал ошибок"),button("Копировать",()=>copyDiagnostics()),
    button("Очистить",()=>{diagnostics=[];persistDiagnostics();refreshDiagnostics();},"Очистить локальный журнал"));
  diagText=node("textarea");diagText.readOnly=true;diagText.rows=8;diagText.setAttribute("aria-label","Технический журнал ошибок");
  diagBox.append(header,diagText);body.append(song,diagBox);refreshDiagnostics();
  admin=node("section",null,"st-admin");admin.hidden=true;admin.setAttribute("aria-label","Плейлисты мастера");
  ytDock=node("aside",null,"st-youtube-dock");ytDock.hidden=true;ytDock.setAttribute("aria-label","Видео YouTube");
  ytMount=node("div",null,"st-youtube-mount");ytDock.append(ytMount);
  root.append(badge,admin,controls,ytDock);
  document.body.append(root);updateLabels();
}
Hooks.once("init",()=>{
  game.settings.register(M,"library",{scope:"world",config:false,type:Array,default:DEFAULT_TABS,onChange(v){library=v;renderAdmin();}});
  game.settings.register(M,"session",{scope:"world",config:false,type:Object,default:{mode:"stopped"},onChange:receive});
  game.settings.register(M,"panelLayout",{scope:"client",config:false,type:Object,default:{}});
  game.settings.register(M,"myVolume",{scope:"client",config:false,type:Number,default:35,onChange(n){applyVolume(n);updateLabels();}});
});
Hooks.once("ready",()=>{
  library=game.settings.get(M,"library");state=game.settings.get(M,"session");volume=clampVolume(game.settings.get(M,"myVolume"));
  panelLayout=game.settings.get(M,"panelLayout")||{};
  restoreDiagnostics();createUI();
  game.socket?.on?.(CHANNEL,listenPacket);
  game.socket?.on?.("connect",()=>{
    if(isGM())game.socket.emit(CHANNEL,{type:"status-request"});else sendReport(true);
  });
  Hooks.on?.("userConnected",(u,active)=>{
    if(!active)listeners.delete(u.id);
    else if(isGM()&&!u.isGM)game.socket?.emit?.(CHANNEL,{type:"status-request"});
    renderRoster();
  });
  if(isGM())game.socket?.emit?.(CHANNEL,{type:"status-request"});
  else sendReport(true);
  statusesTimer=setInterval(()=>{if(isGM())renderRoster();else sendReport(true);},15000);
  document.addEventListener("pointerdown",earlyGesture,true);
  document.addEventListener("keydown",earlyGesture,true);
  interval=setInterval(()=>{try{checkPopup();sync();}catch(e){reportIssue("SYNC_TICK","Ошибка фоновой синхронизации.",{detail:e.message,severity:"warning"});}},4500);
  if(isGM())seekTimer=setInterval(paintSeeks,500);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden){checkPopup();sync();scheduleDock();}updateLabels();});
  window.addEventListener("resize",()=>{restorePanel(controls,"controls");restorePanel(admin,"playlist");scheduleDock();});
  Hooks.on?.("canvasPan",scheduleDock);
  Hooks.on?.("canvasReady",scheduleDock);
  window.addEventListener("pagehide",e=>{if(!e.persisted){clearInterval(interval);clearInterval(statusesTimer);clearInterval(seekTimer);endPlayer();closePopup();}},{once:true});
});
