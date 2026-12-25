import test from "node:test";
import assert from "node:assert/strict";
import {diagnostic,audioError,appendDiagnostic,readRemoteDiagnostic,formatDiagnostics,safeText,forWorld} from "../scripts/diagnostics.mjs";
test("HTMLAudio codes give distinct explanations",()=>{
 assert.match(audioError(2),/Сетевая/);assert.match(audioError(3),/декодирования/);assert.match(audioError(4),/формат/);
});
test("diagnostics remove URL query and credentials",()=>{
 const e=diagnostic({code:"MEDIA_4",message:"Unable https://example.test/a?token=secret#fragment",detail:"authorization: abc",source:"https://user:pass@files.test/a.mp3?sig=private"});
 assert.doesNotMatch(formatDiagnostics([e]),/secret|fragment|abc|pass|private/);
 assert.equal(e.source,"https://files.test/a.mp3");
});
test("repeated errors dedupe and retry after cooldown",()=>{
 const e=diagnostic({id:"one",at:1000,code:"YT_5",message:"error"});
 const log=appendDiagnostic([],e);
 assert.strictEqual(appendDiagnostic(log,{...e,at:40000}),log);
 assert.strictEqual(appendDiagnostic(log,{...e,id:"two",at:5000}),log);
 assert.equal(appendDiagnostic(log,{...e,id:"three",at:20000}).length,2);
});
test("journal is bounded",()=>{
 let log=[];for(let i=0;i<80;i++)log=appendDiagnostic(log,diagnostic({id:String(i),code:"X"+i,message:"error"}));
 assert.equal(log.length,60);assert.equal(log[0].id,"79");
});
test("validate and sanitize remote error data",()=>{
 const e=diagnostic({id:"a",code:"YT_153",message:"error"});
 assert.equal(readRemoteDiagnostic(e).code,"YT_153");
 assert.equal(readRemoteDiagnostic({...e,message:"a".repeat(301)}),null);
 assert.equal(readRemoteDiagnostic({...e,detail:{token:"secret"}}),null);
 assert.ok(formatDiagnostics([diagnostic({...e,at:1e100})]));
});

test("world messages omit paths, credentials and raw browser details",()=>{const e=diagnostic({code:"MEDIA_4",message:"error",kind:"audio",source:"https://example.test/a/private/b.ogg?token=abc",detail:"browser text",origin:"Name"});const w=forWorld(e);assert.equal(w.source,"b.ogg");assert.equal(w.detail,"");assert.equal(w.origin,"");});
