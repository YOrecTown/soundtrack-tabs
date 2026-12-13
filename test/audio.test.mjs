import test from "node:test";
import assert from "node:assert/strict";
import {inspectAudio,fitPanel,reconnectState} from "../scripts/core.mjs";
test("audio sources accept Foundry paths and direct audio only",()=>{
  assert.equal(inspectAudio("sounds/river.ogg"),"sounds/river.ogg");
  assert.equal(inspectAudio("https://cdn.example.test/river.mp3?sig=foo"),"https://cdn.example.test/river.mp3?sig=foo");
  for(const s of ["https://youtu.be/abcd", "https://youtube.com/file.mp3", "https://r1.googlevideo.com/audio.ogg", "javascript:p.mp3","//cdn.test/a.wav","C:/music/x.ogg","https://user@cdn.test/x.mp3","sounds/a.mp4"])assert.equal(inspectAudio(s),null,s);
});
test("both panels stay inside the screen and recover after narrowing the viewport",()=>{
  assert.deepEqual(fitPanel({x:900,y:-10,width:500,height:300},800,520,260,145),{x:292,y:8,width:500,height:300});
  assert.deepEqual(fitPanel({x:900,y:900,width:500,height:300},280,160,320,200),{x:8,y:8,width:264,height:144});
});
test("reconnect preserves a native track and resumes from current shared position",()=>{
  const s={audio:"music/a.ogg",mode:"playing",base:2,at:1000,token:"one"};
  assert.deepEqual(reconnectState(s,7000,"new"),{...s,base:8,at:7000,refresh:"new"});
});
