import assert from "node:assert/strict";
import { test } from "node:test";
import {LIMITS,boundedText,browserBudget,checkTrustedBase,collectRepo,makeApi,retryDelay,staticMetrics} from "../assets/js/diagnostic-engine.mjs";
const sha="a".repeat(40), branch="main";
const config={owner:"GraoMelo",repo:"3lowball-arena"};
test("counts non-executing lexical metrics including CRLF",()=>{
 assert.deepEqual(staticMetrics("x=1\r\n\r\n # note\n\tz()\n"),{bytes:20,lines:4,blank:1,commentLike:1,leadingTab:1,maxLineLength:7});
 assert.throws(()=>staticMetrics("x".repeat(LIMITS.fileBytes+1)),/unsupported/i);
});
test("rolling window is capped at 18 then waits; burst attempts count",async()=>{
 let t=0;const waits=[];
 const b=browserBudget({now:()=>t,sleep:async ms=>{waits.push(ms);t+=ms;}});
 assert.equal(b.headroom,18);
 for(let i=0;i<19;i++)await b.take({expires:70_000});
 assert.deepEqual(waits,[60_000]);
});
test("budget cancels/does not wait past expiry",async()=>{
 const b=browserBudget({capacity:2,now:()=>10,sleep:async()=>{throw Error("slept");}});
 await b.take({});
 await assert.rejects(b.take({expires:100}),/expire/);
 const c=new AbortController();c.abort(Error("user canceled"));
 await assert.rejects(b.take({signal:c.signal}),/canceled/);
});
test("refuses non-HTTPS or credentialed runtime origin; allows local Wrangler",()=>{
 assert.equal(checkTrustedBase("https://arena.example/"),"https://arena.example");
 assert.equal(checkTrustedBase("http://127.0.0.1:8787"),"http://127.0.0.1:8787");
 for (const x of ["http://evil.example","file:///tmp/f","https://alice:secret@example.com/","https://arena.example/api","https://arena.example/?a=1"])assert.throws(()=>checkTrustedBase(x));
});
test("retries with Retry-After using original explicit origin, never follows redirects",async()=>{
 let t=1,takes=0,requests=0;const pauses=[];
 const read=makeApi("https://arena.example",{budget:{take:async()=>takes++},expires:5000,now:()=>t,sleep:async ms=>{pauses.push(ms);t+=ms;},fetcher:async(u,opts)=>{
   assert.equal(u.origin,"https://arena.example");assert.equal(opts.redirect,"error");assert.equal(opts.credentials,"omit");
   return ++requests===1?new Response("wait",{status:429,headers:{"Retry-After":"2"}}):Response.json({github_public_reads:true});
 }});
 assert.deepEqual(await read("/capabilities"),{github_public_reads:true});
 assert.equal(takes,2);assert.deepEqual(pauses,[2000]);
 await assert.rejects(read("//other.example/anything"),/unsupported/i);
});
test("defaults safe wait when Retry-After hidden by CORS; respects expiry",async()=>{
 assert.equal(retryDelay(null),60_000);
 assert.equal(retryDelay("Thu, 01 Jan 1970 00:00:10 GMT",0),10000);
 const read=makeApi("https://arena.example",{budget:{take:async()=>{}},expires:2000,now:()=>0,fetcher:async()=>new Response(null,{status:503})});
 await assert.rejects(read("/capabilities"),/expiry/i);
});
test("caps streamed responses and rejects invalid UTF-8",async()=>{
 await assert.rejects(boundedText(new Response("abc").body,2),/byte limit/i);
 await assert.rejects(boundedText(new Response(Uint8Array.of(0xff)).body,4));
});
test("paginates GitHub response, skips non-python and pins all subsequent calls",async()=>{
 const received=[],calls=[];let pages=0;
 const r=await collectRepo({...config,onFile:async (...x)=>received.push(x),call:async (route,q)=>{
   calls.push(q);
   if(route==="/github/file")return {branch,commit:sha,path:q.path,encoding:"utf-8",content:"x=1",size:3};
   if(++pages===1)return {mode:"files",branch,commit:sha,path:q.path,page:1,next_page:2,entries:[{name:"no.md",path:"no.md",size:1,type:"file"}]};
   return {mode:"files",branch,commit:sha,path:q.path,page:2,next_page:null,entries:[{name:"yes.py",path:"yes.py",size:3,type:"file"}]};
 }});
 assert.deepEqual(received,[["yes.py","x=1"]]);
 assert.deepEqual(r,{commit:sha,branch,files:1,bytes:3,partial:false});
 assert(calls.slice(1).every(x=>x.branch===branch));
});
test("moving branch refuses mismatched content before emitting a result",async()=>{
 let seen=0;
 await assert.rejects(collectRepo({...config,onFile:async()=>seen++,call:async(route)=>{
   if(route==="/github/tree")return {mode:"files",branch,commit:sha,path:"",page:1,next_page:null,entries:[{name:"file.py",path:"file.py",size:3,type:"file"}]};
   return {branch,commit:"b".repeat(40),path:"file.py",size:3,encoding:"utf-8",content:"x=1"};
 }}),/branch changed/i);
 assert.equal(seen,0);
});
test("makeApi allows /github/batch as POST JSON with retry",async()=>{
 const seen=[];const pauses=[];let calls=0;let now=1;
 const api=makeApi("https://arena.example",{budget:{take:async()=>{}},expires:100000,now:()=>now,sleep:async ms=>{pauses.push(ms);now+=ms;},fetcher:async(u,opts)=>{
  seen.push({url:u.href,method:opts.method,ct:opts.headers["Content-Type"],body:opts.body});
  if(++calls===1)return new Response(null,{status:429,headers:{"Retry-After":"1"}});
  return Response.json({owner:"GraoMelo",repo:"3lowball-arena",commit:sha,branch:null,files:[{path:"a.py",status:"ok",size:3,content:"x=1"}],bytes:3});
 }});
 const payload={owner:"GraoMelo",repo:"3lowball-arena",commit_sha:sha,paths:["a.py"]};
 const out=await api("/github/batch",payload);
 assert.equal(out.files[0].content,"x=1");
 assert.equal(seen.length,2);
 assert.equal(seen[0].url,"https://arena.example/github/batch");
 assert.equal(seen[0].method,"POST");
 assert.equal(seen[0].ct,"application/json");
 assert.deepEqual(JSON.parse(seen[0].body),payload);
 assert.deepEqual(pauses,[1000]);
 await assert.rejects(api("/other",{}),/unsupported/i);
});
test("collectRepo batch mode fetches pages in bounded batches using pinned commit",async()=>{
 const calls=[],received=[];
 const r=await collectRepo({...config,batch:true,onFile:async (...x)=>received.push(x),call:async (route,q)=>{
  calls.push({route,q});
  if(route==="/github/tree"){
   if(q.path==="")return {mode:"files",branch,commit:sha,path:"",page:1,next_page:null,entries:[
    {name:"a.py",path:"a.py",size:3,type:"file"},{name:"b.py",path:"b.py",size:3,type:"file"},
    {name:"pkg",path:"pkg",size:0,type:"dir"},{name:"note.md",path:"note.md",size:2,type:"file"}]};
   return {mode:"files",branch,commit:sha,path:"pkg",page:1,next_page:null,entries:[{name:"c.py",path:"pkg/c.py",size:3,type:"file"}]};
  }
  if(route==="/github/batch"){
   assert.equal(q.commit_sha,sha);assert.equal(q.owner,config.owner);assert.equal(q.repo,config.repo);
   return {owner:q.owner,repo:q.repo,commit:sha,branch:null,bytes:q.paths.length*3,files:q.paths.map(path=>({path,status:"ok",size:3,content:"x=1"}))};
  }
  throw Error("Unexpected route "+route);
 }});
 assert.deepEqual(received,[["a.py","x=1"],["b.py","x=1"],["pkg/c.py","x=1"]]);
 assert.deepEqual(r,{commit:sha,branch,files:3,bytes:9,partial:false});
 assert.deepEqual(calls.filter(c=>c.route==="/github/batch").map(c=>c.q.paths),[["a.py","b.py"],["pkg/c.py"]]);
 assert.equal(calls.filter(c=>c.route==="/github/file").length,0);
});
test("collectRepo batch falls back to per-file on unsupported route or item error",async()=>{
 const received=[],calls=[];
 const r=await collectRepo({...config,batch:true,onFile:async (...x)=>received.push(x),call:async (route,q)=>{
  calls.push(route);
  if(route==="/github/tree")return {mode:"files",branch,commit:sha,path:"",page:1,next_page:null,entries:[
   {name:"a.py",path:"a.py",size:3,type:"file"},{name:"b.py",path:"b.py",size:3,type:"file"}]};
  if(route==="/github/batch")return {owner:config.owner,repo:config.repo,commit:sha,branch:null,bytes:3,files:[
   {path:"a.py",status:"ok",size:3,content:"x=1"},{path:"b.py",status:"error",code:"not_found",message:"missing"}]};
  if(route==="/github/file")return {branch,commit:sha,path:q.path,encoding:"utf-8",size:3,content:"y=2"};
  throw Error("Unexpected "+route);
 }});
 assert.deepEqual(received,[["a.py","x=1"],["b.py","y=2"]]);
 assert.equal(r.files,2);
 assert.equal(calls.filter(r=>r==="/github/file").length,1);

 const routeCalls=[],got=[];
 const r2=await collectRepo({...config,batch:true,onFile:async (...x)=>got.push(x),call:async (route,q)=>{
  routeCalls.push(route);
  if(route==="/github/tree")return {mode:"files",branch,commit:sha,path:"",page:1,next_page:null,entries:[
   {name:"a.py",path:"a.py",size:3,type:"file"},{name:"b.py",path:"b.py",size:3,type:"file"}]};
  if(route==="/github/batch")throw Error("API HTTP 404");
  if(route==="/github/file")return {branch,commit:sha,path:q.path,encoding:"utf-8",size:3,content:"x=1"};
  throw Error("Unexpected "+route);
 }});
 assert.deepEqual(got,[["a.py","x=1"],["b.py","x=1"]]);
 assert.equal(r2.files,2);
 assert.equal(routeCalls.filter(r=>r==="/github/batch").length,1);
 assert.equal(routeCalls.filter(r=>r==="/github/file").length,2);
});
