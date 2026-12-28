// Adapted from the MIT-licensed arena-cloudflare browser-first demo (engine.mjs):
// bounded, non-executing static inventory. Never runs Python; never uploads local files.
export const LIMITS = Object.freeze({files:32,fileBytes:65_536,totalBytes:524_288,folders:24,pages:20,depth:5,requests:60,ttlMs:180_000,batchFiles:15,batchBytes:2_000_000});
export function retryDelay(value, now=Date.now()) {
 if (typeof value === "string" && /^\d+$/.test(value)) return Math.max(1000,Number(value)*1000);
 const when=typeof value==="string"?Date.parse(value):NaN;
 return Number.isFinite(when)?Math.max(1000,when-now):60_000;
}
export function postpone(ms,signal) {
 return new Promise((resolve,reject)=>{
  if(signal?.aborted){reject(signal.reason);return;}
  const abort=()=>{clearTimeout(timer);reject(signal.reason);};
  const timer=setTimeout(()=>{signal?.removeEventListener("abort",abort);resolve();},ms);
  signal?.addEventListener("abort",abort,{once:true});
 });
}
export function browserBudget({capacity=20,windowMs=60_000,ratio=.9,now=Date.now,sleep=postpone}={}) {
 if(!Number.isInteger(capacity)||capacity<2||!(ratio>0&&ratio<1)||!Number.isFinite(windowMs)||windowMs<=0) throw Error("Invalid budget");
 const headroom=Math.floor(capacity*ratio);
 if(headroom<1) throw Error("Invalid budget");
 const stamps=[];
 return {async take({signal,expires=Infinity}={}) {
  for(;;) {
   signal?.throwIfAborted();
   const t=now();
   while(stamps.length && t-stamps[0]>=windowMs) stamps.shift();
   if(t>=expires) throw Error("Queue expired");
   if(stamps.length<headroom){stamps.push(t);return;}
   const ms=stamps[0]+windowMs-t;
   if(t+ms>=expires) throw Error("Queue will expire before next budget window");
   await sleep(ms,signal);
  }
 },headroom};
}
export function checkTrustedBase(raw) {
 const u=new URL(raw);
 const local=(u.hostname==="127.0.0.1"||u.hostname==="localhost")&&u.protocol==="http:";
 if(!(u.protocol==="https:"||local)||u.username||u.password||u.pathname!=="/"||u.search||u.hash) throw Error("Use a trusted HTTPS API origin (or local Wrangler)");
 return u.origin;
}
export function makeApi(base,{budget,signal,expires,onWait=()=>{},fetcher=fetch,now=Date.now,sleep=postpone}={}) {
 const origin=checkTrustedBase(base);
 let requests=0;
 return async (route,query={})=>{
  if(!["/capabilities","/github/tree","/github/file","/github/batch"].includes(route)) throw Error("Unsupported API route");
  const batch=route==="/github/batch";
  const u=new URL(route,origin);
  if(!batch) for(const [k,v] of Object.entries(query)) if(v!==undefined) u.searchParams.set(k,String(v));
  const init={signal,redirect:"error",credentials:"omit",cache:"no-store",
   headers:batch?{Accept:"application/json","Content-Type":"application/json"}:{Accept:"application/json"}};
  if(batch){init.method="POST";init.body=JSON.stringify(query);}
  for(let attempt=0;attempt<3;attempt++) {
   signal?.throwIfAborted();
   if(now()>=expires || requests>=LIMITS.requests) throw Error("Queue limit reached");
   await budget.take({signal,expires});
   requests++;
   const res=await fetcher(u,init);
   if((res.status===429||res.status===503)&&attempt<2) {
    void res.body?.cancel().catch(()=>{});
    const ms=retryDelay(res.headers.get("Retry-After"),now());
    if(!Number.isFinite(ms)||now()+ms>=expires) throw Error("API unavailable within queue expiry");
    onWait(ms);await sleep(ms,signal);continue;
   }
   if(!res.ok) {void res.body?.cancel().catch(()=>{});throw Error("API HTTP "+res.status);}
   return JSON.parse(await boundedText(res.body,batch?LIMITS.batchBytes:400_000));
  }
 };
}
export async function boundedText(stream,cap) {
 if(!stream) throw Error("Missing response stream");
 const reader=stream.getReader(), decoder=new TextDecoder("utf-8",{fatal:true});
 let size=0,out="";
 try {for(;;){
  const {done,value}=await reader.read();if(done) break;
  size+=value.byteLength;if(size>cap) throw Error("Byte limit reached");
  out+=decoder.decode(value,{stream:true});
 } return out+decoder.decode();}
 catch(e){void reader.cancel().catch(()=>{});throw e;}
 finally{reader.releaseLock();}
}
export function staticMetrics(text) {
 if(typeof text!=="string") throw Error("Expected text");
 const bytes=new TextEncoder().encode(text).byteLength;
 if(bytes>LIMITS.fileBytes || text.includes("\0")) throw Error("Unsupported file content");
 const lines=text?text.replace(/\r\n?/g,"\n").split("\n"):[];
 if(lines.at(-1)==="") lines.pop();
 let blank=0,commentLike=0,leadingTab=0,maxLineLength=0;
 for(const l of lines) {
  const t=l.trim();if(!t) blank++;else if(t.startsWith("#")) commentLike++;
  if(/^ *\t/.test(l)) leadingTab++;
  maxLineLength=Math.max(maxLineLength,l.length);
 }
 return {bytes,lines:lines.length,blank,commentLike,leadingTab,maxLineLength};
}
export async function collectRepo({call,owner,repo,branch,onFile,shouldStop=()=>false,batch=false}) {
 if(!/^[A-Za-z0-9-]{1,39}$/.test(owner)||!/^[-A-Za-z0-9_.]{1,100}$/.test(repo)) throw Error("Invalid repository");
 const dirs=[{path:"",depth:0}]; const seen=new Set();let commit,usedBranch,files=0,bytes=0,folders=0,partial=false;
 let batchEnabled=batch===true;
 function pin(x) {
  if(typeof x?.commit!=="string"||!/^([a-f0-9]{40}|[a-f0-9]{64})$/.test(x.commit)||typeof x.branch!=="string"||!x.branch)throw Error("Missing revision provenance");
  if(commit&&(commit!==x.commit||usedBranch!==x.branch))throw Error("Branch changed during queue; run again");
  if(branch&&branch!==x.branch)throw Error("Unexpected branch");
  commit=x.commit;usedBranch=x.branch;
 }
 const validContent=(content,size)=>typeof content==="string"&&new TextEncoder().encode(content).length===size;
 const legacyFile=async(e)=>{
  const f=await call("/github/file",{owner,repo,branch:usedBranch,path:e.path});
  pin(f);
  if(f.path!==e.path||f.encoding!=="utf-8"||typeof f.content!=="string"||f.size!==e.size||!validContent(f.content,f.size))throw Error("Invalid file response");
  await onFile(e.path,f.content);
  files++;bytes+=f.size;
 };
 const unsupportedBatch=(e)=>/Unsupported API route|API HTTP (?:400|404|405|501)/i.test(String(e?.message||e));
 const tryBatch=async(entries)=>{
  if(!batchEnabled||!entries.length)return null;
  let r;
  try { r=await call("/github/batch",{owner,repo,commit_sha:commit,paths:entries.map(e=>e.path)}); }
  catch(e) {
   if(!unsupportedBatch(e)) throw e;
   batchEnabled=false;
   return null;
  }
  if(!r||r.commit!==commit||!Array.isArray(r.files)||r.files.length!==entries.length){batchEnabled=false;return null;}
  const out=new Array(entries.length).fill(null);
  for(let i=0;i<entries.length;i++){
   const item=r.files[i],e=entries[i];
   if(!item||item.path!==e.path){batchEnabled=false;return null;}
   if(item.status==="error"){out[i]=null;continue;}
   if(item.status!=="ok"||typeof item.content!=="string"||item.size!==e.size||!validContent(item.content,item.size))throw Error("Invalid file response");
   out[i]=item.content;
  }
  return out;
 };
 while(dirs.length&&!shouldStop()) {
  const dir=dirs.shift();if(seen.has(dir.path))continue;seen.add(dir.path);
  if(++folders>LIMITS.folders){partial=true;break;}
  let page=1;
  while(page&&page<=LIMITS.pages&&!shouldStop()){
   const r=await call("/github/tree",{owner,repo,branch:usedBranch??branch,path:dir.path,page});
   pin(r);
   if(r.mode!=="files"||r.path!==dir.path||r.page!==page||!Array.isArray(r.entries)||r.entries.length>50)throw Error("Invalid directory response");
   let pending=[],pendingBytes=0;
   const flush=async()=>{
    if(!pending.length)return;
    const entries=pending;pending=[];pendingBytes=0;
    const contents=await tryBatch(entries);
    for(let i=0;i<entries.length;i++){
     const e=entries[i];
     if(contents&&contents[i]!==null){
      await onFile(e.path,contents[i]);
      files++;bytes+=e.size;
     } else {
      await legacyFile(e);
     }
    }
   };
   for(const e of r.entries){
    if(shouldStop()) break;
    if(typeof e.path!=="string"||typeof e.name!=="string"||e.name.includes("/")||e.path!==(dir.path?dir.path+"/":"")+e.name)throw Error("Invalid directory entry path");
    if(e.type==="dir"){ if(dir.depth<LIMITS.depth){if(dirs.length<LIMITS.folders)dirs.push({path:e.path,depth:dir.depth+1});else partial=true;} else partial=true;continue;}
    if(e.type!=="file"||!e.path.endsWith(".py"))continue;
    if(!Number.isSafeInteger(e.size)||e.size<0)throw Error("Invalid file size");
    if(e.size>LIMITS.fileBytes||bytes+pendingBytes+e.size>LIMITS.totalBytes){partial=true;continue;}
    if(files+pending.length>=LIMITS.files){
     await flush();
     if(files>=LIMITS.files)return {commit,branch:usedBranch,files,bytes,partial:true};
    }
    if(!batchEnabled){ await legacyFile(e); continue; }
    pending.push(e);pendingBytes+=e.size;
    if(pending.length>=LIMITS.batchFiles) await flush();
   }
   if(shouldStop()){pending=[];pendingBytes=0;} else {await flush();}
   if(r.next_page!==null&&r.next_page!==page+1) throw Error("Invalid pagination");
   if(page===LIMITS.pages){partial=true;break;}
   page=r.next_page;
  }
 }
 return {commit,branch:usedBranch,files,bytes,partial:partial||shouldStop()};
}
