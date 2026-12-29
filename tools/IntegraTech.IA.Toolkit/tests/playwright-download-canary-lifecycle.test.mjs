import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,symlink,unlink,readFile,chmod,link} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {constants} from 'node:fs';
const posix=typeof process.getuid==='function'&&Number.isInteger(constants.O_NOFOLLOW)&&constants.O_NOFOLLOW!==0&&Number.isInteger(constants.O_NONBLOCK)&&constants.O_NONBLOCK!==0;
import {downloadBinding,downloadControl,inspectDownloadDiagnostic} from '../scripts/lib/browser-download-diagnostic.mjs';
import {runPlaywrightDownloadCanary} from '../scripts/lib/playwright-download-canary.mjs';
const binding=downloadBinding({executorRunId:randomBytes(16).toString('hex'),browserSha256:'2'.repeat(64),driver:'playwright',driverVersion:'1.65.0',launchProfileSha256:'3'.repeat(64),contextProfileSha256:'4'.repeat(64),sandbox:true});
async function fixture(t){const dir=await mkdtemp(join(tmpdir(),'diagnostic-owned-'));t.after(()=>rm(dir,{recursive:true,force:true}));return dir;}
const run=(dir,context)=>runPlaywrightDownloadCanary({context,binding,downloadDirectory:dir});
const diagnose=probe=>inspectDownloadDiagnostic({binding,probe,applicationStatus:'failed'});
// Synthetic driver for lifecycle/ownership regressions only. No browser claim.
function driver(dir,{pathOverride,createArtifact,deleteFails=false,closeFails=false}={}){
 const calls={newPage:0,delete:0,close:0,click:0};let index=0,resolve;
 const page={goto:async()=>{},waitForEvent:()=>new Promise(r=>{resolve=r}),locator:()=>({click:async()=>{
  calls.click++;const kind=index++===0?'blob':'http_attachment';const file=pathOverride?.(kind)??join(dir,kind+'.txt');
  if(createArtifact)await createArtifact(file);else if(!pathOverride)await writeFile(file,downloadControl(kind).body,{mode:0o600});
  resolve({failure:async()=>null,path:async()=>file,delete:async()=>{calls.delete++;if(deleteFails)throw Error('private delete failure');await unlink(file)},cancel:async()=>{}});
 }}),close:async()=>{calls.close++;if(closeFails)throw Error('private close failure')}};
 return {context:{newPage:async()=>{calls.newPage++;return page}},calls,page};
}
test('owned direct regular files verified exactly and removed only by tracked download delete',{skip:posix?false:'POSIX private-file proof unavailable; adapter reports unsupported'},async t=>{
 const dir=await fixture(t),d=driver(dir),p=await run(dir,d.context);
 assert.equal(p.schema,'browser-download-canary-v2');assert.equal(p.cleanupStatus,'clean');assert.equal(p.contextReuse,'allowed');
 assert.deepEqual(p.observations.map(x=>x.status),['passed','passed']);assert.equal(d.calls.delete,2);assert.equal(d.calls.close,1);
 assert.equal(diagnose(p).status,'application_failure_not_reproduced_by_canary');
});
test('delete/close failures never yield clean reuse or apparent passing comparison',{skip:posix?false:'POSIX private-file proof unavailable; adapter reports unsupported'},async t=>{
 for(const opts of [{deleteFails:true},{closeFails:true}]){
  const dir=await fixture(t),d=driver(dir,opts),p=await run(dir,d.context);
  assert.equal(p.cleanupStatus,'uncertain');assert.equal(p.contextReuse,'reset_required');assert.equal(diagnose(p).status,'canary_cleanup_uncertain');assert.equal(diagnose(p).applicationStatus,'failed');
  assert.doesNotMatch(JSON.stringify(p),/private delete|private close|diagnostic-owned/);
 }
});
test('late newPage timeout cannot leak page silently: cleanup attempted, context reset required',{skip:posix?false:'POSIX private-file proof unavailable; adapter reports unsupported'},async t=>{
 const dir=await fixture(t),d=driver(dir);let release;
 const p=await run(dir,{newPage:()=>new Promise(r=>{release=r})});
 assert.equal(p.cleanupStatus,'uncertain');assert.equal(p.contextReuse,'reset_required');assert.equal(d.calls.click,0);
 release(d.page);await new Promise(r=>setImmediate(r));assert.equal(d.calls.close,1);
});
test('private directory must be existing owned canonical and private: no page opened on unsafe directory',{skip:posix?false:'POSIX private-file proof unavailable; adapter reports unsupported'},async t=>{
 const dir=await fixture(t),d=driver(dir);await chmod(dir,0o755);const p=await run(dir,d.context);
 assert.equal(d.calls.newPage,0);assert.equal(p.cleanupStatus,'uncertain');assert.equal(p.contextReuse,'reset_required');
});
test('pre-existing path, symlink and outside path never read or deleted; reset required',{skip:posix?false:'POSIX private-file proof unavailable; adapter reports unsupported'},async t=>{
 const outside=await fixture(t),outsideFile=join(outside,'secret.txt');await writeFile(outsideFile,'fictional secret',{mode:0o600});
 for(const type of ['outside','preexisting','symlink']){
  const dir=await fixture(t);const existing=join(dir,'old.txt');
  if(type==='preexisting')await writeFile(existing,'fictional old',{mode:0o600});
  const d=driver(dir,{pathOverride:()=>type==='outside'?outsideFile:existing});
  if(type==='symlink')await symlink(outsideFile,existing);
  const p=await run(dir,d.context);
  assert.equal(p.cleanupStatus,'uncertain');assert.equal(p.contextReuse,'reset_required');assert.equal(d.calls.delete,0);
  assert.equal(p.observations.some(x=>x.status==='passed'),false);assert.doesNotMatch(JSON.stringify(p),/secret|old\.txt/);
  assert.equal(await readFile(outsideFile,'utf8'),'fictional secret');
  if(type==='preexisting')assert.equal(await readFile(existing,'utf8'),'fictional old');
 }
});

test('uncertain context is poisoned and cannot be reused for another canary',{skip:posix?false:'POSIX private-file proof unavailable; adapter reports unsupported'},async t=>{
 const dir=await fixture(t),d=driver(dir,{closeFails:true});
 const one=await run(dir,d.context);assert.equal(one.contextReuse,'reset_required');
 const prior=d.calls.newPage,two=await run(dir,d.context);
 assert.equal(two.contextReuse,'reset_required');assert.equal(d.calls.newPage,prior);
});
test('newly created symlink, hardlink and FIFO are denied before reading/deleting even within directory',{skip:posix?false:'POSIX private-file proof unavailable; adapter reports unsupported'},async t=>{
 const outside=await fixture(t),secret=join(outside,'source.txt');await writeFile(secret,'fictional canary unrelated',{mode:0o600});
 for(const kind of ['symlink','hardlink','fifo']){
  const dir=await fixture(t);
  const d=driver(dir,{createArtifact:async file=>{
   if(kind==='symlink')await symlink(secret,file);
   else if(kind==='hardlink')await link(secret,file);
   else assert.equal(spawnSync('mkfifo',[file],{timeout:1000}).status,0);
  }});
  const p=await run(dir,d.context);assert.equal(p.cleanupStatus,'uncertain');assert.equal(p.contextReuse,'reset_required');
  assert.equal(d.calls.delete,0);assert.deepEqual(p.observations.map(x=>x.status),['failed','failed']);
  assert.equal(await readFile(secret,'utf8'),'fictional canary unrelated');
 }
});

test('platform without private file proof reports unsupported and performs no page operation',{skip:posix?'POSIX capability present':false},async t=>{
 const dir=await fixture(t),d=driver(dir),p=await run(dir,d.context);
 assert.equal(d.calls.newPage,0);assert.deepEqual(p.observations.map(x=>x.status),['unsupported','unsupported']);
 assert.equal(p.cleanupStatus,'clean');assert.equal(diagnose(p).status,'canary_inconclusive');
});
