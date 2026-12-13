import test from "node:test";
import assert from "node:assert/strict";
import {inspectAudio,fitPanel,reconnectState,videoDock,trackSources,seekSession} from "../scripts/core.mjs";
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

test("YouTube uses a visible margin when it fits and the corner otherwise",()=>{
  assert.deepEqual(videoDock({left:0,top:0,right:590,bottom:650},1000,750),{x:598,y:478});
  assert.deepEqual(videoDock({left:300,top:0,right:980,bottom:748},1000,750),{x:92,y:478});
  assert.deepEqual(videoDock({left:-200,top:-200,right:1300,bottom:1000},1000,750,700),{x:492,y:478});
  assert.deepEqual(videoDock({left:0,top:0,right:1000,bottom:300},1000,750),{x:792,y:308});
});
test("A track can keep both sources without making YouTube the default",()=>{
  assert.deepEqual(trackSources({audio:"sounds/rain.ogg",video:"3gR-OWDBQDQ"}),[
    {kind:"audio",audio:"sounds/rain.ogg"},{kind:"youtube",video:"3gR-OWDBQDQ"}
  ]);
});

test("shared seek preserves pause and rejects stale or invalid input",()=>{
  const playing={audio:"sounds/rain.ogg",mode:"playing",token:"track",base:1,at:0};
  assert.deepEqual(seekSession(playing,"track",30,90,1000,"s1"),{...playing,base:30,at:1000,seek:"s1"});
  assert.equal(seekSession({...playing,mode:"paused"},"track",900,80,1000,"s2").mode,"paused");
  assert.equal(seekSession(playing,"track",900,80,1000,"s2").base,79.9);
  assert.equal(seekSession(playing,"previous",40,90,1000,"s3"),null);
  assert.equal(seekSession(playing,"track",Infinity,90,1000,"s3"),null);
});
