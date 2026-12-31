import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {inspectFixtureInventory} from '../scripts/lib/fixture-preflight.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
const item=path=>({path,size:1,sha256:hash('x')});
const contract=()=>({schema:1,sourceEpoch:'synthetic-review-epoch',files:[item('base/a.txt'),item('base/b.txt')],tests:[{id:'first',requires:['base/a.txt']},{id:'second',requires:['base/b.txt','base/a.txt']}]});
async function setup(t){const root=await mkdtemp(join(tmpdir(),'fixture-review-'));t.after(()=>rm(root,{recursive:true,force:true}));await mkdir(join(root,'base'));for(const i of contract().files)await writeFile(join(root,i.path),'x');return root;}
test('empty unlisted directory is reported, not silently accepted',async t=>{const root=await setup(t);await mkdir(join(root,'unexpected'));const r=await inspectFixtureInventory(root,contract());assert.equal(r.status,'blocked');assert.deepEqual(r.extraDirectories,['unexpected']);assert.equal(r.testExecutionAuthorized,false);});
test('directory spellings are consistent across manifest paths',async t=>{const root=await setup(t),m=contract();m.files[1].path='BASE/b.txt';m.tests[1].requires[0]='BASE/b.txt';await assert.rejects(inspectFixtureInventory(root,m),/invalid fixture contract/);});
test('decomposed Unicode names must be normalized before manifest preparation',async t=>{const root=await setup(t),m=contract();m.files[0].path='base/cafe\u0301.txt';m.tests[0].requires[0]=m.files[0].path;m.tests[1].requires[1]=m.files[0].path;await assert.rejects(inspectFixtureInventory(root,m),/invalid fixture contract/);});
test('missing staging root produces a blocked result without authorization',async t=>{const root=await setup(t),r=await inspectFixtureInventory(join(root,'absent'),contract());assert.equal(r.status,'blocked');assert.deepEqual(r.errors,['staging_unavailable']);assert.equal(r.testExecutionAuthorized,false);});
test('canonical declarative identity ignores order of equivalent entries and dependencies',async t=>{const root=await setup(t),m=contract(),n={tests:m.tests.map(x=>({requires:[...x.requires].reverse(),id:x.id})).reverse(),files:m.files.map(x=>({sha256:x.sha256,size:x.size,path:x.path})).reverse(),sourceEpoch:m.sourceEpoch,schema:1};const a=await inspectFixtureInventory(root,m),b=await inspectFixtureInventory(root,n);assert.equal(a.status,'fixture_ready');assert.equal(b.status,'fixture_ready');assert.equal(a.manifestSha256,b.manifestSha256);assert.equal(a.testExecutionAuthorized,false);});
test('contract rejects an excessive total number of dependency references before filesystem inspection',async t=>{const root=await setup(t);const files=Array.from({length:101},(_,i)=>item(`base/f${i}.txt`));const m={schema:1,sourceEpoch:'synthetic-limit',files,tests:Array.from({length:1000},(_,i)=>({id:`t${i}`,requires:files.map(x=>x.path)}))};await assert.rejects(inspectFixtureInventory(join(root,'absent'),m),/invalid fixture contract/);});
