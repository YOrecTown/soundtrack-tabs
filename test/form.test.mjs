import test from "node:test";
import assert from "node:assert/strict";
class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.handlers={};this.attributes={};this.dataset={};this.style={};this.value="";this.classList={toggle(){}};}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;}
  setPointerCapture(){}
  getBoundingClientRect(){const n=(k,d)=>parseFloat(this.style[k])||d;return {left:n("left",60),top:n("top",150),width:n("width",340),height:n("height",280)};}
  setAttribute(k,v){this.attributes[k]=v;}
  addEventListener(k,f){this.handlers[k]=f;}
  querySelectorAll(selector){
    const key={"[data-pause]":"pause","[data-next]":"next","[data-stop]":"stop","[data-track]":"track"}[selector];
    return this.all(e=>key in e.dataset);
  }
  querySelector(s){return this.querySelectorAll(s)[0]??null;}
  all(pred){return this.children.flatMap(e=>[...(pred(e)?[e]:[]),...e.all(pred)]);}
  fire(type,extra={}){this.handlers[type]({preventDefault(){},stopPropagation(){},...extra});}
}
test("GM add form saves browser and rich clipboard URLs but rejects a playlist by itself",async()=>{
  const ready={},events={},reg=new Map(),values=new Map(),errors=[],socketHandlers={},players=[{id:"player",name:"Тестовый игрок",isGM:false,active:true}];
  globalThis.Hooks={once:(k,f)=>ready[k]=f,on:(k,f)=>events[k]=f};
  const docEvents={};
  globalThis.document={body:new Element("body"),createElement:t=>new Element(t),addEventListener:(name,fn)=>{docEvents[name]=fn;}};
  globalThis.window={addEventListener(){},innerWidth:1000,innerHeight:750};
  globalThis.foundry={utils:{deepClone:structuredClone,randomID:()=>String(Math.random())}};
  const warnings=[];
  globalThis.ui={notifications:{error:t=>errors.push(t),warn:t=>warnings.push(t)}};
  globalThis.game={user:{id:"gm",isGM:true},users:{contents:players,get:id=>players.find(u=>u.id===id)},socket:{on:(n,f)=>socketHandlers[n]=f,emit(){}},settings:{
    register:(m,k,c)=>{reg.set(k,c);values.set(k,c.default);},
    get:(m,k)=>values.get(k),
    set:async(m,k,v)=>{values.set(k,v);reg.get(k).onChange?.(v);}
  }};
  const setInterval0=globalThis.setInterval;
  globalThis.setInterval=(...args)=>{const timer=setInterval0(...args);timer.unref();return timer;};
  try {await import("../scripts/main.mjs");ready.init();ready.ready();}
  finally{globalThis.setInterval=setInterval0;}
  const controls={};
  events.getSceneControlButtons(controls);
  assert.equal(controls["soundtrack-tabs"].icon,"fa-solid fa-music");
  assert.equal(controls["soundtrack-tabs"].order,-100);
  const dock=document.body.all(e=>e.className==="st-dock")[0];
  assert.equal(document.body.all(e=>["iframe","video"].includes(e.tagName)).length,0);
  assert.equal(dock.hidden,true);
  controls["soundtrack-tabs"].onChange(null,true);
  assert.equal(dock.hidden,false);
  assert.equal(document.body.all(e=>e.tagName==="input"&&e.type==="range").length,1);
  document.body.all(e=>e.tagName==="button"&&e.textContent==="Плейлисты")[0].fire("click");
  await new Promise(setImmediate);
  for(const [css,key] of [["st-admin","playlist"],["st-dock","controls"]]){
    const panel=document.body.all(e=>e.className===css)[0];
    const head=panel.all(e=>e.className?.includes("st-panel-header"))[0];
    const grip=panel.all(e=>e.className==="st-grip")[0];
    const start={pointerId:5,button:0,clientX:80,clientY:180,target:head};
    head.fire("pointerdown",start);
    head.fire("pointermove",{...start,clientX:183,clientY:214});
    head.fire("pointerup",start);
    assert.deepEqual(values.get("panelLayout")[key],{x:163,y:184,width:340,height:280});
    grip.fire("pointerdown",{...start,target:grip});
    grip.fire("pointermove",{...start,clientX:128,clientY:208});
    grip.fire("pointerup",start);
    assert.deepEqual(values.get("panelLayout")[key],{x:163,y:184,width:388,height:308});
  }
  const getForm=()=>document.body.all(e=>e.tagName==="form"&&e.children.some(x=>x.inputMode==="url"))[0];
  const submit=async(input)=>{const form=getForm();assert.ok(form,errors.join(" | "));form.children[0].value=input;form.fire("submit");await new Promise(setImmediate);};
  const id="3gR-OWDBQDQ";
  await submit("https://www.youtube.com/watch?v="+id+"&list=PLabc&t=22s");
  assert.equal(values.get("library")[0].tracks[0].video,id);
  assert.equal(values.get("library")[0].tracks[0].start,22);
  await submit("https://www.youtube.com/playlist?list=PLabc");
  assert.match(errors[0],/только плейлист/);
  assert.equal(values.get("library")[0].tracks.length,1);
  const form=getForm(),field=form.children[0];let intercepted=false;
  field.fire("paste",{preventDefault(){intercepted=true;},clipboardData:{getData:key=>key==="text/plain"?"Track":"<a href='https://youtu.be/"+id+"'>Track</a>"}});
  assert.equal(intercepted,true);form.fire("submit");await new Promise(setImmediate);
  assert.equal(values.get("library")[0].tracks.length,2);
  await submit("sounds/river night.ogg");
  assert.equal(values.get("library")[0].tracks[2].audio,"sounds/river night.ogg");
  const play=document.body.all(e=>e.tagName==="button"&&e.textContent==="▶ Аудио");
  assert.equal(play.length,1,"Only MP3/OGG gets the audio-only action");
  const videos=document.body.all(e=>e.tagName==="button"&&e.textContent==="▶ YouTube");
  assert.equal(videos.length,2,"Saved YouTube links get their own play action");
  const played=[];
  globalThis.foundry.utils.getRoute=s=>"/"+s;
  globalThis.Audio=class {
    constructor(){this.paused=true;this.readyState=3;this.currentTime=0;this.events={};played.push(this);}
    addEventListener(name,fn){this.events[name]=fn;}
    async play(){this.paused=false;}
    pause(){this.paused=true;}
    removeAttribute(){delete this.src;}
    load(){}
  };
  play[0].fire("click");await new Promise(setImmediate);
  assert.equal(played[0].src,"/sounds/river night.ogg");
  assert.equal(played[0].paused,false);
  const slider=document.body.all(e=>e.id==="soundtrack-tabs-volume")[0];
  slider.value="72";slider.fire("input");
  assert.equal(played[0].volume,.72);
  controls["soundtrack-tabs"].onChange(null,true);assert.equal(dock.hidden,true);
  assert.equal(played[0].paused,false,"closing the panel does not stop audio");
  assert.equal(document.body.all(e=>["iframe","video"].includes(e.tagName)).length,0);

  const ytDock=document.body.all(e=>e.className==="st-youtube-dock")[0];
  assert.equal(ytDock.hidden,true,"The video dock is not shown for native audio");
  const yt=[];
  globalThis.location={origin:"https://table.example"};
  globalThis.YT={Player:class {
    constructor(mount,options){this.options=options;this.current=0;this.iframe={};yt.push(this);}
    getIframe(){return this.iframe;}
    getPlayerState(){return this.current;}
    getDuration(){return 120;}
    setVolume(n){this.volume=n;}
    loadVideoById(v){this.loaded=v;this.current=1;}
    pauseVideo(){this.current=2;}
    playVideo(){this.current=1;}
    seekTo(n){this.seconds=n;}
    destroy(){this.destroyed=true;}
  }};
  globalThis.canvas={dimensions:{rect:{x:0,y:0,width:590,height:650}},stage:{worldTransform:{apply:p=>p}}};
  const realTimeout=globalThis.setTimeout;
  globalThis.setTimeout=(...args)=>{const timer=realTimeout(...args);timer.unref();return timer;};
  try{videos[0].fire("click");await new Promise(setImmediate);}
  finally{globalThis.setTimeout=realTimeout;}
  assert.equal(played[0].paused,true,"Switching sources stops previous audio");
  assert.equal(ytDock.hidden,false);
  assert.equal(yt[0].options.width,200);
  assert.equal(yt[0].options.height,200);
  assert.equal(ytDock.style.left,"598px");
  assert.equal(values.get("session").video,id);
  yt[0].options.events.onReady({target:yt[0]});
  assert.equal(yt[0].loaded.videoId,id);
  assert.ok(yt[0].loaded.startSeconds>=22);
  assert.equal(yt[0].volume,72);
  document.hidden=true;docEvents.visibilitychange();
  assert.equal(yt[0].current,1,"Minimizing Foundry does not issue a pause");
  document.hidden=false;docEvents.visibilitychange();
  controls["soundtrack-tabs"].onChange(null,true);
  controls["soundtrack-tabs"].onChange(null,true);
  assert.equal(ytDock.hidden,false,"Playing YouTube remains visible when other panels collapse");
  await game.settings.set("soundtrack-tabs","session",{mode:"stopped"});
  assert.equal(ytDock.hidden,true);
  assert.equal(yt[0].destroyed,true);

  controls["soundtrack-tabs"].onChange(null,true);
  const popButton=document.body.all(e=>e.textContent==="YouTube в отдельном окне")[0];
  const childBody=new Element("body");
  const child={closed:false,location:{pathname:"/detached/index.html"},YT:globalThis.YT,document:{
    createElement:t=>new Element(t),body:childBody,head:new Element("head")
  },close(){this.closed=true;}};
  const opens=[];
  window.open=(...args)=>{opens.push(args);return null;};
  popButton.fire("click");
  assert.match(warnings[0],/заблокировал окно/);
  window.open=(...args)=>{opens.push(args);return child;};
  popButton.fire("click");
  assert.equal(opens.length,2);
  assert.match(opens[1][0],/detached[/]index[.]html$/);
  const [popLabel,audioUI,popupSeek,popMount]=childBody.children;
  assert.equal(popMount.tagName,"main","The player is mounted in a real document, not a loaded module HTML file");
  const popupVolume=audioUI.children[1];
  assert.equal(popupVolume.value,72);
  assert.equal(ytDock.hidden,true,"The popup replaces the map player");
  const remote={mode:"playing",video:"3gR-OWDBQDQ",title:"Первый",token:"remote-1",base:10,at:Date.now()};
  globalThis.setTimeout=(...args)=>{const timer=realTimeout(...args);timer.unref();return timer;};
  try{
    await game.settings.set("soundtrack-tabs","session",remote);
    await new Promise(setImmediate);
    const small=yt[1];small.options.events.onReady({target:small});
    assert.equal(small.options.width,320);
    assert.ok(popMount.children.length);
    popupVolume.value="85";popupVolume.fire("input");popupVolume.fire("change");
    assert.equal(small.volume,85);
    assert.equal(values.get("myVolume"),85);
    assert.equal(slider.value,85);
    assert.equal(small.loaded.videoId,"3gR-OWDBQDQ");
    const shared=popupSeek.children[1];
    assert.equal(shared.disabled,true,"Wait for the video duration");
    small.options.events.onStateChange({target:small,data:1});
    assert.equal(shared.disabled,false);
    shared.value="45";shared.fire("input");
    assert.equal(values.get("session").seek,undefined,"Preview does not change the session");
    shared.fire("change");await new Promise(setImmediate);
    assert.equal(values.get("session").base,45);
    assert.ok(small.seconds>=45&&small.seconds<=46);
    assert.equal(values.get("session").token,"remote-1","Shared seek does not recreate the player");
    document.hidden=true;
    await game.settings.set("soundtrack-tabs","session",{...remote,video:"faFaPCqA5Xw",title:"Второй",token:"remote-2"});
    assert.equal(small.loaded.videoId,"faFaPCqA5Xw","Changing the shared track updates the existing window and iframe");
    assert.equal(opens.length,2);
    assert.match(popLabel.textContent,/Второй/);
    await game.settings.set("soundtrack-tabs","session",{...game.settings.get("soundtrack-tabs","session"),mode:"paused"});
    assert.equal(small.current,2);
    small.options.events.onStateChange({target:small,data:5});
    shared.value="70";shared.fire("input");shared.fire("change");await new Promise(setImmediate);
    assert.equal(values.get("session").base,70);
    assert.equal(values.get("session").mode,"paused");
    assert.equal(small.current,2);
    document.hidden=false;
    popButton.fire("click");await new Promise(setImmediate);
    assert.equal(child.closed,true);
    assert.equal(small.destroyed,true);
    assert.equal(ytDock.hidden,false);
    assert.equal(yt[2].options.width,200);
    await game.settings.set("soundtrack-tabs","session",{mode:"stopped"});
  }finally{globalThis.setTimeout=realTimeout;}

  // The actual UI displays error codes from HTMLAudio and YouTube, with persistent journal and remote diagnostics.
  play[0].fire("click");await new Promise(setImmediate);
  const broken=played.at(-1);
  broken.error={code:4,message:"Invalid source https://example.com/song.ogg?token=SECRET"};
  broken.events.error();
  assert.match(errors.at(-1),/MEDIA_4/);
  const journal=document.body.all(e=>e.tagName==="textarea")[0];
  assert.match(journal.value,/MEDIA_4/);
  assert.doesNotMatch(journal.value,/SECRET/);
  assert.match(journal.value,/river night.ogg/);
  const issue={id:"remote-err-1",at:Date.now(),code:"YT_150",kind:"youtube",severity:"error",message:"Автор запретил встраивание",detail:"onError=150",track:"Example",source:"abcdefghijk",origin:"fake"};
  socketHandlers["module.soundtrack-tabs"]({type:"diagnostic",id:"player",track:"remote",issue});
  socketHandlers["module.soundtrack-tabs"]({type:"listener",id:"player",track:values.get("session").token+":",code:"error",issue});
  assert.match(journal.value,/Тестовый игрок/);
  assert.match(errors.at(-1),/Тестовый игрок.*YT_150/);
  assert.equal((journal.value.match(/YT_150/g)||[]).length,1,"same remote report is deduplicated");
  assert.doesNotMatch(journal.value,/fake/);
  socketHandlers["module.soundtrack-tabs"]({type:"diagnostic",id:"player",issue:{...issue,id:"bad",message:"x".repeat(301)}});
  assert.doesNotMatch(journal.value,/x{301}/);
  globalThis.setTimeout=(...args)=>{const timer=realTimeout(...args);timer.unref();return timer;};
  try{
    videos[0].fire("click");await new Promise(setImmediate);
    const failed=yt.at(-1);
    failed.options.events.onReady({target:failed});
    failed.options.events.onAutoplayBlocked();
    assert.match(warnings.at(-1),/YT_AUTOPLAY_BLOCKED/);
    failed.options.events.onError({data:153});
    assert.match(errors.at(-1),/YT_153/);
    assert.match(journal.value,/onError=153/);
    assert.match(journal.value,/YT_AUTOPLAY_BLOCKED/);
    assert.equal(failed.destroyed,true);
    const before=journal.value;
    failed.options.events.onError({data:100});
    assert.equal(journal.value,before,"stale destroyed player must not emit new errors");
    assert.equal(ytDock.hidden,true);
    await game.settings.set("soundtrack-tabs","session",{mode:"stopped"});
    assert.match(journal.value,/YT_153/,"stopping does not erase the journal");
  }finally{globalThis.setTimeout=realTimeout;}

});
