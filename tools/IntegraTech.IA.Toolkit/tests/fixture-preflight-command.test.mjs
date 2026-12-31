import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,mkdir,rm,readFile,readdir,link,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {main} from '../scripts/toolkit.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
const cli=fileURLToPath(new URL('../scripts/toolkit.mjs',import.meta.url));
const files={'base/historical.txt':'massa técnica fictícia','host/helper.txt':'fixture de prontidão fictícia'};
async function setup(t){
 const repo=await mkdtemp(join(tmpdir(),'integra-fixture-command-'));
 t.after(()=>rm(repo,{recursive:true,force:true}));
 const root=join(repo,'staging');
 for(const [name,body] of Object.entries(files)){
  await mkdir(join(root,name.split('/')[0]),{recursive:true});await writeFile(join(root,name),body);
 }
 const manifest={schema:1,sourceEpoch:'historical-fictional-v1',files:Object.entries(files).map(([path,body])=>({path,size:Buffer.byteLength(body),sha256:sha(body)})),tests:[{id:'migration',requires:['base/historical.txt']},{id:'startup',requires:['base/historical.txt','host/helper.txt']}]};
 const put=async(value=manifest)=>{
  const bytes=typeof value==='string'?value:JSON.stringify(value)+'\n';
  await writeFile(join(repo,'manifest.json'),bytes);return sha(bytes);
 };
 const manifestHash=await put();
 const args=(overrides={})=>['fixture-preflight','--repo',repo,'--staging',overrides.staging??'staging','--manifest-file',overrides.file??'manifest.json','--manifest-sha256',overrides.hash??manifestHash];
 const go=overrides=>main(args(overrides));
 return {repo,root,manifest,manifestHash,args,go,put};
}
function advisory(r){assert.equal(r.authority,'none');assert.equal(r.gate_effect,'none');assert.equal(r.testExecutionAuthorized,false);}
test('manual preflight checks declared bytes, states scope, and makes no changes',async t=>{
 const x=await setup(t);const before=await readdir(x.repo);
 const r=await x.go();
 assert.equal(r.status,'fixture_ready');advisory(r);assert.equal(r.manifestFileSha256,x.manifestHash);assert.equal(r.matched,2);assert.equal(r.sourceEpoch,x.manifest.sourceEpoch);
 assert.deepEqual(r.tests.map(a=>a.status),['ready_for_review','ready_for_review']);
 assert.deepEqual(await readdir(x.repo),before);
 for(const [name,body] of Object.entries(files))assert.equal(await readFile(join(x.root,name),'utf8'),body);
});
test('missing fixture reports exact dependent test and never authorizes it',async t=>{
 const x=await setup(t);await rm(join(x.root,'host/helper.txt'));const r=await x.go();
 assert.equal(r.status,'blocked');advisory(r);assert.deepEqual(r.missing,['host/helper.txt']);assert.deepEqual(r.tests.map(a=>a.status),['ready_for_review','blocked']);
 assert.match(r.next_action,/recupere/i);
});
test('changed bytes and unexpected files block without copying or deleting them',async t=>{
 const x=await setup(t);const body=await readFile(join(x.root,'base/historical.txt'));
 const changed=Buffer.alloc(body.length,120);
 await writeFile(join(x.root,'base/historical.txt'),changed);
 await writeFile(join(x.root,'unlisted.txt'),'preservar');
 const r=await x.go();assert.equal(r.status,'blocked');advisory(r);
 assert.deepEqual(r.different,['base/historical.txt']);assert.deepEqual(r.extra,['unlisted.txt']);
 assert.deepEqual(await readFile(join(x.root,'base/historical.txt')),changed);
 assert.equal(await readFile(join(x.root,'unlisted.txt'),'utf8'),'preservar');
});
test('manifest identity must exactly match supplied SHA, even with equivalent parsed JSON',async t=>{
 const x=await setup(t);await x.put(JSON.stringify(x.manifest,null,2));
 const r=await x.go();assert.equal(r.status,'blocked');advisory(r);assert.equal(r.reason_code,'fixture_preflight_manifest_digest');
});
test('rejects missing manifest, traversal, absolute paths and staging overlap',async t=>{
 const x=await setup(t);
 for(const opts of [{file:'absent.json'},{file:'../manifest.json'},{staging:'../staging'},{staging:resolve(x.root)},{staging:'.'}]){
  const r=await x.go(opts);assert.equal(r.status,'blocked');advisory(r);
 }
 const h=await x.put(); // manifest must remain outside staging inventory
 await writeFile(join(x.root,'manifest.json'),JSON.stringify(x.manifest)+'\n');
 const r=await x.go({file:'staging/manifest.json',hash:h});assert.equal(r.status,'blocked');advisory(r);
});
test('nonportable declared or undeclared dependencies block before inspection',async t=>{
 const x=await setup(t);
 const m=structuredClone(x.manifest);m.tests[1].requires=['../host/helper.txt'];
 let h=await x.put(m);let r=await x.go({hash:h});assert.equal(r.status,'blocked');advisory(r);assert.equal(r.reason_code,'fixture_preflight_invalid_contract');
 m.tests[1].requires=['host/undeclared.txt'];h=await x.put(m);r=await x.go({hash:h});assert.equal(r.status,'blocked');advisory(r);assert.equal(r.reason_code,'fixture_preflight_invalid_contract');
});
test('manifest duplicate keys are not accepted as an unambiguous declaration',async t=>{
 const x=await setup(t);const body=JSON.stringify(x.manifest).replace('"schema":1','"schema":1,"schema":1');
 const h=await x.put(body);const r=await x.go({hash:h});assert.equal(r.status,'blocked');advisory(r);assert.equal(r.reason_code,'fixture_preflight_invalid_input');
});
test('staging root absent has a bounded blocked result',async t=>{
 const x=await setup(t);const r=await x.go({staging:'unavailable'});assert.equal(r.status,'blocked');advisory(r);
 assert.deepEqual(r.errors,['staging_unavailable']);
});
test('hardlinked declared fixture is not read or accepted as independently materialized bytes',async t=>{
 const x=await setup(t);const original=join(x.repo,'original.txt');await writeFile(original,files['host/helper.txt']);await rm(join(x.root,'host/helper.txt'));
 try{await link(original,join(x.root,'host/helper.txt'));}catch(error){if(['EPERM','ENOSYS','ENOTSUP','EACCES','EXDEV'].includes(error.code))return t.skip('host hardlink unavailable');throw error;}
 const r=await x.go();assert.equal(r.status,'blocked');advisory(r);assert.deepEqual(r.different,['host/helper.txt']);assert.equal(await readFile(original,'utf8'),files['host/helper.txt']);
});
test('staging ancestor and manifest symbolic links are blocked without returning outside content',async t=>{
 const x=await setup(t);
 try{await symlink(x.root,join(x.repo,'alias'),'junction');await symlink(join(x.repo,'manifest.json'),join(x.repo,'alias.json'),'file');}catch(error){if(['EPERM','ENOSYS','ENOTSUP','EACCES'].includes(error.code))return t.skip('host symlink unavailable');throw error;}
 for(const opts of [{staging:'alias/base'},{file:'alias.json'}]){const r=await x.go(opts);assert.equal(r.status,'blocked');advisory(r);}
});
test('actual CLI returns JSON advisory and nonzero for known blocked inventory',async t=>{
 const x=await setup(t);
 const first=spawnSync(process.execPath,[cli,...x.args()],{encoding:'utf8',timeout:10000});
 assert.equal(first.status,0,first.stderr);const ready=JSON.parse(first.stdout);advisory(ready);assert.equal(ready.status,'fixture_ready');
 await rm(join(x.root,'host/helper.txt'));
 const second=spawnSync(process.execPath,[cli,...x.args()],{encoding:'utf8',timeout:10000});
 assert.equal(second.status,2,second.stderr);const blocked=JSON.parse(second.stdout);advisory(blocked);assert.equal(blocked.status,'blocked');
});
test('manifest/staging overlap is rejected by portable case-folding before lookup',async t=>{
 const x=await setup(t);
 const r=await x.go({file:'STAGING/manifest.json'});
 assert.equal(r.reason_code,'fixture_preflight_invalid_path');advisory(r);
});
test('ambiguous control characters in source identities or labels block the contract',async t=>{
 const x=await setup(t);
 for(const change of [m=>m.sourceEpoch='historical\u0000epoch',m=>m.tests[0].id='migration\u0007case']){
  const m=structuredClone(x.manifest);change(m);const hash=await x.put(m);
  const r=await x.go({hash});assert.equal(r.reason_code,'fixture_preflight_invalid_contract');advisory(r);
 }
});
