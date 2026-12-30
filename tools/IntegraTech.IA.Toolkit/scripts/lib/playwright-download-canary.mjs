// Optional trusted-driver adapter. Current filesystem proof is POSIX-only.
// No dependencies, browser launch, permission changes, or generic deletion.
import {createServer} from 'node:http';
import {open,lstat,realpath,opendir} from 'node:fs/promises';
import {constants} from 'node:fs';
import {dirname,isAbsolute,resolve,basename} from 'node:path';
import {createHash} from 'node:crypto';
import {downloadBinding,downloadControl,inspectDownloadDiagnostic} from './browser-download-diagnostic.mjs';
const H=b=>createHash('sha256').update(b).digest('hex'),TIME=5000,CLEAN=1000,MAX=4096;
const kinds=['blob','http_attachment'],poisonedContexts=new WeakSet();
const result=(kind,status,observedBytes=null,observedSha256=null)=>({kind,status,observedBytes,observedSha256});
const fail=()=>{throw Error('canary_resource_unverified')};
const need=x=>{if(!x)fail()};
const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino;
const sameFile=(a,b)=>same(a,b)&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs&&a.nlink===b.nlink;
const supportedFilesystem=()=>typeof process.getuid==='function'&&Number.isInteger(constants.O_NOFOLLOW)&&constants.O_NOFOLLOW!==0&&Number.isInteger(constants.O_NONBLOCK)&&constants.O_NONBLOCK!==0;
const timeout=e=>e?.message==='canary_timeout'||e?.name==='TimeoutError';
const bounded=(promise,ms=TIME,onLate)=>{let timer,expired=false;const work=Promise.resolve(promise);work.then(v=>{if(expired&&onLate)Promise.resolve().then(()=>onLate(v)).catch(()=>{});},()=>{});return Promise.race([work,new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;reject(Error('canary_timeout'))},ms)})]).finally(()=>clearTimeout(timer));};
async function proveDirectory(dir){
 // No portable O_NOFOLLOW/uid proof on Windows; do not weaken the adapter.
 need(supportedFilesystem());
 need(typeof dir==='string'&&dir.length<=4096&&isAbsolute(dir)&&resolve(dir)===dir&&dir!==dirname(dir)&&!dir.includes('\0')&&await realpath(dir)===dir);
 // Exact canonical path and no symlink in components.
 for(let p=dir;;p=dirname(p)){const s=await lstat(p,{bigint:true});need(s.isDirectory()&&!s.isSymbolicLink());if(dirname(p)===p)break;}
 const id=await lstat(dir,{bigint:true});need(id.uid===BigInt(process.getuid())&&(id.mode&0o077n)===0n);
 return {dir,id};
}
async function directoryNames(p){
 const s=await lstat(p.dir,{bigint:true});need(s.isDirectory()&&same(p.id,s)&&s.uid===BigInt(process.getuid())&&(s.mode&0o077n)===0n&&await realpath(p.dir)===p.dir);
 const entries=[],d=await opendir(p.dir);try{for(;;){const e=await d.read();if(!e)break;need(entries.length<256);entries.push(e.name);}}finally{await d.close();}return entries.sort();
}
async function proveFile(p,file,before){
 need(typeof file==='string'&&file.length<=4096&&resolve(file)===file&&dirname(file)===p.dir&&!before.includes(basename(file)));
 await directoryNames(p);
 const st=await lstat(file,{bigint:true});need(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1n&&st.uid===BigInt(process.getuid()));
 return st;
}
async function readOwned(p,file,before,known){
 const st=await proveFile(p,file,before);need(sameFile(st,known)&&st.size<=BigInt(MAX));
 const f=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const first=await f.stat({bigint:true});need(first.isFile()&&sameFile(st,first));
  const n=Number(first.size),buf=Buffer.alloc(n),extra=Buffer.alloc(1);let total=0;
  while(total<n){const {bytesRead}=await f.read(buf,total,n-total,total);need(bytesRead>0);total+=bytesRead;}
  need((await f.read(extra,0,1,total)).bytesRead===0);
  const last=await f.stat({bigint:true}),pathAfter=await proveFile(p,file,before);need(sameFile(first,last)&&sameFile(first,pathAfter));
  return buf;
 }finally{await f.close();}
}
export async function runPlaywrightDownloadCanary(input){
 const {context,binding,downloadDirectory}=input??{};
 need(input&&Object.keys(input).length===3&&Object.hasOwn(input,'context')&&Object.hasOwn(input,'binding')&&Object.hasOwn(input,'downloadDirectory'));
 const {bindingSha256,...config}=binding??{},b=downloadBinding(config);
 if(b.bindingSha256!==bindingSha256||b.driver!=='playwright')throw Error('browser_download_diagnostic_invalid');
 let uncertain=false,proof,page,observations=[],server,serverStarted=false;
 const dirty=()=>{uncertain=true;if(context!==null&&(typeof context==='object'||typeof context==='function'))poisonedContexts.add(context)};
 const report=()=>({schema:'browser-download-canary-v2',bindingSha256,observations:kinds.map(k=>observations.find(o=>o.kind===k)??result(k,'failed')),cleanupStatus:uncertain?'uncertain':'clean',contextReuse:uncertain?'reset_required':'allowed'});
 // Report cleanup uncertainty without leaving reject handlers or raw errors.
 const cleanup=async(fn)=>{try{await bounded(Promise.resolve().then(fn),CLEAN);return true}catch{dirty();return false}};
 const closePage=async(p)=>{if(!p||typeof p.close!=='function'){dirty();return;}await cleanup(()=>p.close());};
 // Only a tracked artifact handle may delete, and an observed path must be
 // the freshly created exact owned direct regular file. Never unlink by path.
 const deleteDownload=async(d,before,file,known)=>{
  if(!d||typeof d.delete!=='function'){dirty();return;}
  if(file!==undefined){
   try{const now=await bounded(proveFile(proof,file,before));need(sameFile(known,now));}catch{dirty();return;}
  }
  if(!await cleanup(()=>d.delete()))return;
  try{need(JSON.stringify(await bounded(directoryNames(proof)))===JSON.stringify(before));}catch{dirty();}
 };
 try{
  if(!supportedFilesystem()){observations=kinds.map(k=>result(k,'unsupported'));return report()}
  if(context!==null&&(typeof context==='object'||typeof context==='function')&&poisonedContexts.has(context)){dirty();return report()}
  proof=await bounded(proveDirectory(downloadDirectory));
  if(!context||typeof context.newPage!=='function')observations=kinds.map(k=>result(k,'unsupported'));
  else{
   const blob=downloadControl('blob'),http=downloadControl('http_attachment');
   const html='<meta charset="utf-8"><button id="blob">Blob</button><a id="http" href="/attachment">HTTP</a><script>document.getElementById("blob").onclick=()=>{const a=document.createElement("a");a.href=URL.createObjectURL(new Blob(['+JSON.stringify(blob.body.toString('utf8'))+'],{type:"application/octet-stream"}));a.download="integratech-canary.txt";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}</script>';
   server=createServer((req,res)=>{if(req.method==='GET'&&req.url==='/'){res.writeHead(200,{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store'});res.end(html);}else if(req.method==='GET'&&req.url==='/attachment'){res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename=integratech-canary.txt','Content-Length':http.bytes,'Cache-Control':'no-store'});res.end(http.body);}else{res.writeHead(404);res.end();}});
   server.requestTimeout=TIME;server.headersTimeout=TIME;
   await bounded(new Promise((r,j)=>{server.once('error',j);server.listen(0,'127.0.0.1',()=>{serverStarted=true;r();});}),TIME,()=>{server.closeAllConnections();return cleanup(()=>new Promise((r,j)=>server.close(error=>error?j(error):r())));});
   page=await bounded(Promise.resolve().then(()=>context.newPage()),TIME,closePage);
   if(!page||typeof page.goto!=='function'||typeof page.waitForEvent!=='function'||typeof page.locator!=='function')observations=kinds.map(k=>result(k,'unsupported'));
   else{
    await bounded(page.goto('http://127.0.0.1:'+server.address().port+'/',{waitUntil:'domcontentloaded',timeout:TIME}));
    for(const [kind,selector] of [['blob','#blob'],['http_attachment','#http']]){
     if(uncertain)break;
     let d,file,known,before,failed,waiter,caught=false;
     try{
      before=await bounded(directoryNames(proof));
      waiter=Promise.resolve(page.waitForEvent('download',{timeout:TIME}));
      // Keep the waiter independently, so a click rejection does not lose a
      // later tracked artifact. Such races still require context reset.
      waiter.then(v=>{d=v;if(caught){dirty();void lateArtifact(v,before);}},()=>{});
      [d]=await bounded(Promise.all([waiter,Promise.resolve().then(()=>page.locator(selector).click({timeout:TIME}))]));
      if(!d||typeof d.failure!=='function'||typeof d.path!=='function'||typeof d.delete!=='function'){dirty();observations.push(result(kind,'unsupported'));continue;}
      failed=await bounded(d.failure());
      if(failed!==null){observations.push(result(kind,failed==='canceled'?'canceled':'failed'));continue;}
      file=await bounded(d.path());known=await bounded(proveFile(proof,file,before));
      const bytes=await bounded(readOwned(proof,file,before,known)),actual=H(bytes),expected=downloadControl(kind);
      observations.push(result(kind,bytes.length===expected.bytes&&actual===expected.sha256?'passed':'bytes_mismatch',bytes.length,actual));
     }catch(e){caught=true;dirty();observations.push(result(kind,timeout(e)?'timeout':'failed'));}
     finally{
      // An unsafe / unavailable path never causes arbitrary deletion.
      if(d&&before){
       if(known||failed!==undefined&&failed!==null)await deleteDownload(d,before,file,known);
       else dirty();
      }
     }
    }
   }
  }
 }catch(e){dirty();for(const k of kinds)if(!observations.some(o=>o.kind===k))observations.push(result(k,timeout(e)?'timeout':'failed'));}
 finally{
  if(page)await closePage(page);
  if(server){await cleanup(()=>server.closeAllConnections());if(serverStarted||server.listening)await cleanup(()=>new Promise((r,j)=>server.close(error=>error?j(error):r())));else dirty();}
 }
 const value=report();inspectDownloadDiagnostic({binding:b,probe:value,applicationStatus:'not_run'});return value;
 async function lateArtifact(d,before){
  try{
   if(!d||typeof d.failure!=='function'||typeof d.path!=='function')return;
   const failed=await bounded(d.failure());
   if(failed!==null){await deleteDownload(d,before);return;}
   const file=await bounded(d.path()),known=await bounded(proveFile(proof,file,before));
   await deleteDownload(d,before,file,known);
  }catch{dirty();}
 }
}
