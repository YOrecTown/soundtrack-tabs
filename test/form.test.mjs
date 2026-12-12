import test from "node:test";
import assert from "node:assert/strict";
class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.handlers={};this.attributes={};this.dataset={};this.value="";this.classList={toggle(){}};}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;}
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
  globalThis.window={addEventListener(){}};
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
  const video=document.body.all(e=>e.className==="st-video")[0];
  assert.equal(dock.hidden,true);
  controls["soundtrack-tabs"].onChange(null,true);
  assert.equal(dock.hidden,false);
  assert.equal(video.hidden,true);
  document.body.all(e=>e.tagName==="button"&&e.textContent==="Плейлисты")[0].fire("click");
  await new Promise(setImmediate);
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
  controls["soundtrack-tabs"].onChange(null,true);assert.equal(dock.hidden,true);
});
