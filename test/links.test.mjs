import test from "node:test";
import assert from "node:assert/strict";
import {parseVideo,inspectVideo,pasteVideo,position} from "../scripts/core.mjs";
const id="3gR-OWDBQDQ";
const watch="https://www.youtube.com/watch?v="+id;
const cases=[
  [watch,0],[watch+"&list=PLabc&index=3&t=1m32s",92],
  ["https://music.youtube.com/watch?list=PLabc&v="+id,0],
  ["https://m.youtube.com/watch?v="+id+"#t=1m",60],
  ["https://youtu.be/"+id+"?si=abc&t=42",42],
  ["www.youtube.com/watch?v="+id+"&si=abc",0],
  ["https://www.youtube-nocookie.com/embed/"+id+"?start=19",19],
  ["https://www.youtube.com/attribution_link?u="+encodeURIComponent("/watch?v="+id+"&t=7"),7],
  ["[Track]("+watch+")",0],["\u200B<"+watch+">\u200E",0],
  ["https://www.youtube.com/watch?list=PLabc&amp;v="+id,0],
  ["https://www.youtube.com/live/"+id,0],["https://www.youtube.com/shorts/"+id,0],[id,0]
];
for(const [input,start] of cases)test("accept "+JSON.stringify(input).replace(/[^\x20-\x7E]/g,"?"),()=>assert.deepEqual(parseVideo(input),{video:id,start}));
for(const [input,error] of [
  ["","empty"],["https://www.youtube.com/playlist?list=PLabc","playlist"],
  ["https://www.youtube.com/watch?v=wrong","video"],["https://www.youtube.com/@channel","video"],
  ["https://youtube.com.example.org/watch?v="+id,"host"],["https://youtube.com@evil.example/watch?v="+id,"host"],
  ["https://youtube.com:8080/watch?v="+id,"host"],["https://www.youtube.com/attribution_link?u="+encodeURIComponent("//example.org/watch?v="+id),"video"]
])test("explain "+input,()=>assert.deepEqual(inspectVideo(input),{error}));
test("pasted rich link uses its YouTube address when plain text is only the title",()=>{
  const data={"text/plain":"A title","text/html":'<a href="'+watch+'&amp;t=2">A title</a>'};
  assert.deepEqual(parseVideo(pasteVideo({getData:key=>data[key]})),{video:id,start:2});
});
test("pasted clipboard with multiple links does not silently pick one",()=>{
  const data={"text/plain":"Two tracks","text/html":'<a href="'+watch+'">First</a><a href="'+watch+'">Second</a>'};
  assert.equal(pasteVideo({getData:key=>data[key]}),"Two tracks");
});
test("playback offset retains existing semantics",()=>assert.equal(position({mode:"playing",base:10,at:1e3},2.5e3),11.5));

