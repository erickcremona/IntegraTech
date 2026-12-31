import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,mkdir,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {inspectFixtureInventory} from '../scripts/lib/fixture-preflight.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const files={'base/source.txt':'versão histórica fictícia','media/calibration.txt':'fixture técnica fictícia'};
const entries=Object.entries(files).map(([path,txt])=>({path,size:Buffer.byteLength(txt),sha256:sha(txt)}));
const contract=()=>({schema:1,sourceEpoch:'qa-epoch-exata',files:structuredClone(entries),tests:[{id:'migration',requires:[entries[0].path]},{id:'media',requires:entries.map(x=>x.path)}]});
async function setup(t){const root=await mkdtemp(join(tmpdir(),'integra-fixture-off-'));t.after(()=>rm(root,{recursive:true,force:true}));for(const [n,b] of Object.entries(files)){await mkdir(join(root,n.split('/')[0]),{recursive:true});await writeFile(join(root,n),b)}return root;}
test('exact materialized inventory is ready for review, never permission to run',async t=>{
 const root=await setup(t),r=await inspectFixtureInventory(root,contract());assert.equal(r.status,'fixture_ready');assert.equal(r.sourceEpoch,'qa-epoch-exata');assert.equal(r.matched,2);assert.equal(r.testExecutionAuthorized,false);assert.deepEqual(r.tests.map(x=>x.status),['ready_for_review','ready_for_review']);
});
test('missing fixture blocks dependent cases while preserving unrelated evidence',async t=>{
 const root=await setup(t);await rm(join(root,entries[1].path));const r=await inspectFixtureInventory(root,contract());assert.equal(r.status,'blocked');assert.deepEqual(r.missing,[entries[1].path]);assert.deepEqual(r.tests.map(x=>x.status),['ready_for_review','blocked']);assert.equal(r.testExecutionAuthorized,false);
});
test('changed fixture is blocked and left unchanged',async t=>{
 const root=await setup(t);const p=join(root,entries[0].path);await writeFile(p,'x'.repeat(entries[0].size));const r=await inspectFixtureInventory(root,contract());assert.equal(r.status,'blocked');assert.deepEqual(r.different,[entries[0].path]);assert.equal(await readFile(p,'utf8'),'x'.repeat(entries[0].size));
});
test('unexpected file blocks exact staging without removing it',async t=>{
 const root=await setup(t);await writeFile(join(root,'unrelated.txt'),'intact');const r=await inspectFixtureInventory(root,contract());assert.equal(r.status,'blocked');assert.deepEqual(r.extra,['unrelated.txt']);assert.equal(await readFile(join(root,'unrelated.txt'),'utf8'),'intact');assert.equal(r.testExecutionAuthorized,false);
});
test('duplicate or incomplete declarations cannot give a ready status',async t=>{
 const root=await setup(t);for(const edit of [m=>m.files.push(m.files[0]),m=>m.tests[0].requires=['unknown'],m=>m.files=[],m=>m.sourceEpoch='',m=>m.files[0].sha256='short']){
  const m=contract();edit(m);await assert.rejects(inspectFixtureInventory(root,m),/invalid fixture contract/);
 }
});
test('case-equivalent names are rejected before inspection, to keep Windows portability',async t=>{
 const root=await setup(t),m=contract();m.files.push({...m.files[0],path:m.files[0].path.toUpperCase()});await assert.rejects(inspectFixtureInventory(root,m),/invalid fixture contract/);
});
