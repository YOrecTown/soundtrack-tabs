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
  const ready={},events={},reg=new Map(),values=new Map(),errors=[];
  globalThis.Hooks={once:(k,f)=>ready[k]=f,on:(k,f)=>events[k]=f};
  globalThis.document={body:new Element("body"),createElement:t=>new Element(t),addEventListener(){}};
  globalThis.window={addEventListener(){},innerWidth:1000,innerHeight:750};
  globalThis.foundry={utils:{deepClone:structuredClone,randomID:()=>String(Math.random())}};
  globalThis.ui={notifications:{error:t=>errors.push(t)}};
  globalThis.game={user:{id:"gm",isGM:true},users:{contents:[]},settings:{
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
  const slider=document.body.all(e=>e.type==="range")[0];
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
    setVolume(n){this.volume=n;}
    loadVideoById(v){this.loaded=v;this.current=1;}
    pauseVideo(){this.current=2;}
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
  controls["soundtrack-tabs"].onChange(null,true);
  controls["soundtrack-tabs"].onChange(null,true);
  assert.equal(ytDock.hidden,false,"Playing YouTube remains visible when other panels collapse");
  await game.settings.set("soundtrack-tabs","session",{mode:"stopped"});
  assert.equal(ytDock.hidden,true);
  assert.equal(yt[0].destroyed,true);

});
