import {MODULE as M,DEFAULT_TABS,inspectVideo,pasteVideo,position,nextInTab,clampVolume,youtubeError,validVideo,STATUS_LABELS,listenerCode,reconnectState} from "./core.mjs";

let apiPromise, apiScript, library, state, volume, tab, root, player, ytReady=false, generation=0, pending=false;
let joined=false, blocked=false, hasPlayed=false, previous="", lastSeek=0, interval, serial=Promise.resolve(), localError="";
let optedOut=false, didInteract=false, lastGesture=0, statusKey="", statusesTimer, playProbe=0;
const listeners=new Map();
const CHANNEL="module."+M;
let roster, badge, panelOpen=false;
let controls, admin, showAdmin=false, videoPanel, frame, joinBtn, trackLabel, status, slider, sliderOut, external;
const newId=()=>foundry.utils.randomID(12);
const clock=()=>Number.isFinite(game.time?.serverTime) ? game.time.serverTime : Date.now();
const isGM=()=>!!game.user?.isGM;
const isActive=()=>validVideo(state?.video) && ["playing","paused"].includes(state?.mode);
const notify=(e)=>ui.notifications?.error("Саундтрек: "+(e.message||e));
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
function getApi() {
  if (globalThis.YT?.Player) return Promise.resolve(globalThis.YT);
  if (!apiPromise) {
    apiPromise=new Promise((resolve,reject)=>{
      const s=apiScript=document.createElement("script"); s.src="https://www.youtube.com/iframe_api"; s.async=true;
      const watch=setInterval(()=>{if(globalThis.YT?.Player){clearInterval(watch);clearTimeout(timeout);resolve(globalThis.YT)}},100);
      const fail=()=>{clearInterval(watch);clearTimeout(timeout);s.remove();if(apiScript===s)apiScript=null;reject(new Error("Не удалось загрузить YouTube. Проверьте доступ к нему в браузере."))};
      const timeout=setTimeout(fail,12000); s.addEventListener("error",fail,{once:true}); document.head.append(s);
    }).catch(e=>{apiPromise=null;throw e;});
  }
  return apiPromise;
}
function sync(force=false) {
  if (!ytReady||!joined||!isActive()||document.hidden||localError) return;
  const target=position(state,clock());
  const duration=Number(player.getDuration?.())||0;
  const limit=duration?Math.min(target,Math.max(0,duration-.35)):target;
  const key=state.token;
  if(previous!==key) {
    previous=key;hasPlayed=false;blocked=false;lastSeek=Date.now();
    const params={videoId:state.video,startSeconds:limit};
    if(state.mode==="playing") player.loadVideoById(params);
    else player.cueVideoById(params);
    player.setVolume(volume);
    return;
  }
  if(force) {
    if(Math.abs((player.getCurrentTime?.()||0)-limit)>0.8) player.seekTo(limit,true);
    if(state.mode==="playing") player.playVideo();
    else player.pauseVideo();
    lastSeek=Date.now();
    return;
  }
  if (state.mode==="paused") return;
  if(!hasPlayed||blocked||player.getPlayerState?.()!==1) return;
  if(Date.now()-lastSeek>5500 && Math.abs((player.getCurrentTime?.()||0)-limit)>3.5) {
    player.seekTo(limit,true);lastSeek=Date.now();
  }
}
function endPlayer() {
  generation++;pending=false;ytReady=false;hasPlayed=false;previous="";blocked=false;
  try { player?.destroy(); } catch {}
  player=null;
  frame?.replaceChildren();
}
function selfCode(){
  return listenerCode({optedOut,joined,active:isActive(),error:!!localError,hidden:document.hidden,
    paused:state?.mode==="paused",blocked,localPaused:ytReady&&hasPlayed&&player.getPlayerState?.()===2,playing:ytReady&&player.getPlayerState?.()===1,volume});
}
function stamp(){return isActive()?String(state.token||"")+":"+String(state.refresh||""):"idle";}
function sendReport(force=false){
  if(!game.user?.id)return;
  const code=selfCode(), track=stamp(), key=code+"/"+track;
  if(!force&&key===statusKey)return;
  statusKey=key;
  game.socket?.emit?.(CHANNEL,{type:"listener",id:game.user.id,code,track});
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
    else {code=report.code;text=STATUS_LABELS[code];}
    const row=node("li",null,"st-listener");
    row.append(node("strong",u.name),node("span",text,"st-chip st-"+code));
    return row;
  });
  const ul=node("ul",null,"st-roster");
  ul.append(...items);
  const count=items.filter(x=>["playing","muted","paused","localpause","waiting"].some(c=>x.children[1]?.className==="st-chip st-"+c)).length;
  roster.replaceChildren(node("h4","Подключение игроков"+(items.length?" · "+count+"/"+items.length:"")),items.length?ul:node("p","В этом мире ещё нет игроков.","st-muted"));
}
function listenPacket(p){
  if(p?.type==="status-request"){if(!isGM())sendReport(true);return;}
  if(!isGM()||p?.type!=="listener"||typeof p.id!=="string"||!Object.hasOwn(STATUS_LABELS,p.code)||typeof p.track!=="string"||p.track.length>128)return;
  const u=game.users?.get?.(p.id);if(!u||u.isGM)return;
  listeners.set(u.id,{code:p.code,track:p.track,seen:Date.now()});renderRoster();
}
function watchAutoplay(){
  const n=++playProbe,g=generation;
  setTimeout(()=>{
    if(n===playProbe&&g===generation&&joined&&ytReady&&!document.hidden&&!localError&&state?.mode==="playing"&&[0,-1,5,undefined].includes(player.getPlayerState?.())){
      blocked=true;updateLabels();
    }
  },2800);
}
function earlyGesture(e){
  if(e.isTrusted===false||e.target?.closest?.('.soundtrack-tabs,[data-control="soundtrack-tabs"]'))return;
  didInteract=true;
  if(optedOut||!isActive()||document.hidden||Date.now()-lastGesture<650)return;
  lastGesture=Date.now();
  if(!joined)startLocal();
  else if(blocked&&ytReady&&!localError){blocked=false;sync(true);watchAutoplay();updateLabels();}
}
function updateLabels(){
  if(!root)return;
  trackLabel.textContent=isActive()?state.title||"Трек YouTube":"Сейчас ничего не играет";
  external.hidden=!isActive();
  if(isActive())external.href="https://www.youtube.com/watch?v="+state.video;
  joinBtn.hidden=false;
  joinBtn.classList.toggle("st-needs-listen",!optedOut&&(!joined||blocked||!!localError));
  joinBtn.textContent=!joined?"Слушать":localError?"Повторить подключение":blocked?"Включить воспроизведение":pending?"Подключение…":"Отключить у себя";
  joinBtn.disabled=pending;
  videoPanel.hidden=!joined||!isActive();
  const localState=ytReady ? player?.getPlayerState?.() : null;
  const localStatus=!document.hidden && state?.mode==="playing" && joined && !blocked?
    localState===3?"YouTube загружает звук…":localState===2&&hasPlayed?"Пауза у тебя. Нажми ▶ в плеере YouTube.":"":"";
  status.textContent=localError || localStatus || (!isActive()?(isGM()?"Открой «Плейлисты», чтобы выбрать трек.":!joined?"Нажми «Слушать», чтобы подключить музыку.":"Подключено. Жду трек от мастера."):!joined?"Нажми «Слушать», чтобы открыть плеер YouTube.":blocked?"Браузер ждёт нажатия. Можно нажать ▶ прямо в плеере.":state.mode==="paused"?"Мастер поставил паузу.":hasPlayed?"Подключено к общему треку.":"Подключаюсь к общему треку…");
  refreshMusicButton();
  sendReport();
  if(isGM() && admin && !admin.hidden){updateTransport();renderRoster();}
}
async function startLocal() {
  if(pending)return;
  joined=true;optedOut=false;localError="";
  if(!isActive()||document.hidden){updateLabels();return;}
  pending=true;
  const g=++generation;
  updateLabels();
  try{
    const Y=await getApi(); if(g!==generation||!joined||!isActive())return;
    if(frame.getBoundingClientRect().width<200||frame.getBoundingClientRect().height<200){throw new Error("Плеер должен быть видим. Увеличьте окно Foundry.")}
    const mount=node("div"); frame.replaceChildren(mount);
    player=new Y.Player(mount,{width:"100%",height:"200",videoId:state.video,playerVars:{autoplay:0,controls:1,playsinline:1,origin:location.origin},events:{
      onReady(e){
        if(g!==generation)return;
        pending=false;ytReady=true;e.target.setVolume(volume);
        const iframe=e.target.getIframe?.();
        if(iframe&&!/(^|;\s*)autoplay(?=[: ;]|$)/i.test(iframe.allow||"")) iframe.allow=[iframe.allow,"autoplay"].filter(Boolean).join("; ");
        sync();watchAutoplay();updateLabels();
      },
      onAutoplayBlocked(){if(g!==generation||state.mode!=="playing")return;blocked=true;updateLabels();},
      onStateChange(e){
        if(g!==generation)return;
        if(e.data===1){
          blocked=false;const first=!hasPlayed;hasPlayed=true;
          if(state.mode==="paused"||document.hidden){e.target.pauseVideo();updateLabels();return;}
          if(first && Math.abs((e.target.getCurrentTime?.()||0)-position(state,clock()))>4){
            e.target.seekTo(position(state,clock()),true);lastSeek=Date.now();
          }
          updateLabels();
        }
        if(e.data===2||e.data===3||e.data===5){updateLabels();}
        if(e.data===0&&isGM()&&state.controller===game.user.id&&state.mode==="playing"){
          const finished=state.token;
          queue(async()=>{
            const cur=game.settings.get(M,"session");
            if(cur?.token!==finished||cur.mode!=="playing")return;
            const next=nextInTab(game.settings.get(M,"library"),cur.tabId,cur.trackId);
            if(next)await playInternal(cur.tabId,next.id);
            else await sendState({mode:"stopped",token:newId()});
          }).catch(notify);
        }
      },
      onError(e){if(g!==generation)return;pending=false;localError=youtubeError(e.data);updateLabels();}
    }});
    setTimeout(()=>{if(g===generation&&pending){endPlayer();localError="YouTube не ответил. Нажми «Повторить подключение».";updateLabels();}},16000);
  }catch(e){if(g===generation){endPlayer();localError=e.message;updateLabels();}}
}
function handleJoin(){
  if(blocked&&ytReady&&!localError){
    blocked=false;sync(true);watchAutoplay();updateLabels();return;
  }
  if(joined&&!localError){joined=false;optedOut=true;endPlayer();updateLabels();return;}
  if(localError)endPlayer();
  didInteract=true;optedOut=false;startLocal();
}
function receive(s) {
  const old=state; state=s||{};
  if(!isActive()){if(player||pending)endPlayer();localError="";updateLabels();return;}
  if(state.mode==="paused")blocked=false;
  const changed=old?.token!==state.token;
  const reset=!!state.refresh&&state.refresh!==old?.refresh;
  if(reset||(changed&&localError)){endPlayer();localError="";}
  if(!optedOut&&!document.hidden&&(joined||(didInteract&&!isGM()))&&!player&&!pending)startLocal();
  else if(changed){sync();watchAutoplay();}
  else if(old?.mode!==state.mode){sync(true);watchAutoplay();}
  updateLabels();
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
async function sendState(s){await game.settings.set(M,"session",s);if(state?.token!==s.token||state?.mode!==s.mode||state?.refresh!==s.refresh)receive(s);}
async function playInternal(tabId,trackId){
  const cur=game.settings.get(M,"library");
  const t=cur.find(x=>x.id===tabId)?.tracks.find(x=>x.id===trackId);
  if(!t||!validVideo(t.video))return;
  await sendState({mode:"playing",video:t.video,title:t.title,tabId,trackId,controller:game.user.id,base:Number(t.start)||0,at:clock(),token:newId()});
  if(!joined)startLocal();
}
function pauseOrResume(){
  return queue(async()=>{
    const s=game.settings.get(M,"session"); if(!validVideo(s?.video))return;
    await sendState({...s,mode:s.mode==="playing"?"paused":"playing",base:position(s,clock()),at:clock()});
  });
}
function nextTrack(){
  return queue(async()=>{
    const s=game.settings.get(M,"session");
    const t=nextInTab(game.settings.get(M,"library"),s.tabId,s.trackId);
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
  if(n)n.disabled=!isActive()||!nextInTab(library,state.tabId,state.trackId);
  if(s)s.disabled=!isActive();
  for(const row of admin.querySelectorAll("[data-track]"))row.classList.toggle("st-active",isActive()&&row.dataset.track===state.trackId);
}
function getSelected(){return library.find(x=>x.id===tab)||library[0];}
function renderAdmin(){
  if(!admin||!isGM()||!showAdmin)return;
  const selected=getSelected();tab=selected?.id;
  admin.replaceChildren();
  const head=node("div",null,"st-strip");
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
  admin.append(head,transport,roster,tabs,addtab);renderRoster();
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
  const link=textInput("Ссылка на ролик YouTube","Ссылка на ролик YouTube");
  link.autocomplete="off"; link.spellcheck=false; link.inputMode="url";
  link.addEventListener("paste",e=>{
    if(!e.clipboardData)return;
    const value=pasteVideo(e.clipboardData);
    if(value && value!==e.clipboardData.getData("text/plain")){e.preventDefault();link.value=value;}
  });
  const title=textInput("Название трека по желанию","Название необязательно");title.maxLength=100;
  const save=node("button","＋ Трек");save.type="submit"; form.append(link,title,save);
  form.addEventListener("submit",e=>{
    e.preventDefault();const parsed=inspectVideo(link.value);
    if(parsed.error){
      const messages={
        empty:"Поле «Ссылка на ролик YouTube» пустое. Вставь туда адрес, не в поле названия.",
        playlist:"В ссылке только плейлист. Открой нужный ролик и скопируй его адрес через «Поделиться».",
        host:"Это не ссылка YouTube. Скопируй адрес ролика с youtube.com, music.youtube.com или youtu.be.",
        video:"В ссылке YouTube не найден ролик. Открой само видео и скопируй его адрес через «Поделиться».",
        format:"Не удалось разобрать адрес. Вставь одну ссылку на ролик."
      };
      notify(new Error(messages[parsed.error]));return;
    }
    const label=validTitle(title.value)||"YouTube · "+parsed.video;
    changeLibrary(l=>{const target=l.find(x=>x.id===selected.id);if(!target)return false;if(target.tracks.length>=200)throw new Error("В плейлисте уже 200 треков."); target.tracks.push({...parsed,id:newId(),title:label});}).catch(notify);
  });
  const list=node("ol",null,"st-list");
  for(const [index,t] of selected.tracks.entries()){
    const item=node("li");item.dataset.track=t.id;
    item.append(button("▶",()=>queue(()=>playInternal(selected.id,t.id)),"Запустить всем: "+t.title),node("span",t.title));
    for(const [delta,char,tooltip] of [[-1,"↑","Выше"],[1,"↓","Ниже"]]){
      const move=button(char,()=>changeLibrary(l=>{const tracks=l.find(x=>x.id===selected.id)?.tracks;if(!tracks)return false;const i=tracks.findIndex(x=>x.id===t.id),j=i+delta;if(i<0||j<0||j>=tracks.length)return false;[tracks[i],tracks[j]]=[tracks[j],tracks[i]];}),tooltip);
      move.disabled=(index+delta<0||index+delta>=selected.tracks.length);item.append(move);
    }
    item.append(button("✕",()=>changeLibrary(l=>{const target=l.find(x=>x.id===selected.id);if(!target)return false;target.tracks=target.tracks.filter(x=>x.id!==t.id);}),"Убрать из плейлиста: "+t.title));
    list.append(item);
  }
  admin.append(rename,form,selected.tracks.length?list:node("p","Пока пусто. Вставь ссылку на ролик и нажми «＋ Трек».","st-muted"));
  updateTransport();
}
function setPanel(open){
  panelOpen=!!open;
  if(controls)controls.hidden=!panelOpen;
  if(admin)admin.hidden=!panelOpen||!showAdmin;
  if(panelOpen&&showAdmin)renderAdmin();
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
function createUI(){
  root=node("div",null,"soundtrack-tabs");
  root.id="soundtrack-tabs-ui";
  badge=directly("♫",()=>setPanel(!panelOpen),"Открыть или свернуть музыку");
  badge.className="st-music-badge";
  controls=node("div",null,"st-dock");
  controls.hidden=true;
  const titleBar=node("div",null,"st-panel-header");
  titleBar.append(node("strong","Музыка"),directly("×",()=>setPanel(false),"Свернуть настройки музыки"));
  controls.append(titleBar);
  const line=node("div",null,"st-row st-personal-volume");
  const volLabel=node("label","Моя громкость");
  slider=node("input");slider.type="range";slider.min="0";slider.max="100";slider.value=volume; slider.id="soundtrack-tabs-volume";volLabel.htmlFor=slider.id;
  sliderOut=node("output",volume+"%");
  slider.addEventListener("input",()=>{volume=clampVolume(slider.value);sliderOut.textContent=volume+"%";if(ytReady)player.setVolume(volume);updateLabels();});
  slider.addEventListener("change",()=>{game.settings.set(M,"myVolume",volume).catch(notify);});
  line.append(volLabel,slider,sliderOut);controls.append(line);
  if(isGM())controls.append(button("Плейлисты",()=>{showAdmin=!showAdmin;admin.hidden=!showAdmin||!panelOpen;if(showAdmin)renderAdmin();}));
  trackLabel=node("strong");
  joinBtn=directly("Слушать",handleJoin);
  status=node("p",null,"st-muted");status.role="status";
  external=node("a","Открыть на YouTube");external.target="_blank";external.rel="noopener noreferrer";external.hidden=true;
  const song=node("div",null,"st-song");song.append(trackLabel,joinBtn,status,external);
  controls.append(song);
  videoPanel=node("div",null,"st-video");videoPanel.hidden=true;
  frame=node("div",null,"st-frame");videoPanel.append(frame);
  admin=node("section",null,"st-admin");admin.hidden=true;admin.setAttribute("aria-label","Плейлисты мастера");
  root.append(badge,admin,videoPanel,controls);
  document.body.append(root);updateLabels();
}
Hooks.once("init",()=>{
  game.settings.register(M,"library",{scope:"world",config:false,type:Array,default:DEFAULT_TABS,onChange(v){library=v;renderAdmin();}});
  game.settings.register(M,"session",{scope:"world",config:false,type:Object,default:{mode:"stopped"},onChange:receive});
  game.settings.register(M,"dockLeft",{scope:"client",config:false,type:Boolean,default:false,onChange(left){root?.classList.toggle("st-left",left);}});
  game.settings.register(M,"myVolume",{scope:"client",config:false,type:Number,default:35,onChange(n){volume=clampVolume(n);if(slider){slider.value=volume;sliderOut.textContent=volume+"%";}if(ytReady)player.setVolume(volume);}});
});
Hooks.once("ready",()=>{
  library=game.settings.get(M,"library");state=game.settings.get(M,"session");volume=clampVolume(game.settings.get(M,"myVolume"));
  createUI();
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
  interval= setInterval(()=>sync(),4500);
  document.addEventListener("visibilitychange",()=>{
    if(joined&&isActive()){
      if(ytReady){if(document.hidden)player.pauseVideo();else {sync(true);watchAutoplay();}}
      else if(!document.hidden&&!player&&!pending&&!localError)startLocal();
    }
    updateLabels();
  });
  window.addEventListener("pagehide",e=>{if(!e.persisted){clearInterval(interval);clearInterval(statusesTimer);endPlayer();}},{once:true});
});
