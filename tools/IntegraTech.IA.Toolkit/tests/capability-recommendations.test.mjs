import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fullContext} from './domain-fixture.mjs';
import {normalizeInitialContext} from '../scripts/lib/business-context.mjs';
import {digest} from '../scripts/lib/domain-specialist.mjs';
import {capabilityRecommendationsStatus} from '../scripts/lib/capability-recommendations.mjs';
import {precheck} from '../scripts/lib/governance.mjs';
import {formatOperationalError} from '../scripts/toolkit.mjs';
import {preparationFor,researchRequest} from './domain-fixture.mjs';
import {refreshCapabilityRecommendations} from '../scripts/lib/capability-report.mjs';

function fixture(t){
 const repo=mkdtempSync(join(tmpdir(),'capability-status-'));t.after(()=>rmSync(repo,{recursive:true,force:true}));mkdirSync(join(repo,'references'));
 const context=normalizeInitialContext(fullContext),contextHash=digest(JSON.stringify(context));
 writeFileSync(join(repo,'project.json'),JSON.stringify({name:'Example',is_model:false}));
 writeFileSync(join(repo,'references/project-state.json'),JSON.stringify({context_path:'references/business-context.json',scope_status:'defined',plan_gate:'pending'}));
 writeFileSync(join(repo,'references/business-context.json'),JSON.stringify(context));
 const report=`# Recomendações\n\nEste relatório está vinculado ao contexto SHA-256 \`${contextHash}\`.\n`;
 writeFileSync(join(repo,'references/capability-recommendations.md'),report);
 const state=JSON.parse(readFileSync(join(repo,'references/project-state.json'),'utf8'));state.capability_recommendations_sha256=digest(report);writeFileSync(join(repo,'references/project-state.json'),JSON.stringify(state));
 return {repo,context,report};
}

test('capability report status verifies current context and report bytes',t=>{
 const f=fixture(t);assert.equal(capabilityRecommendationsStatus({repo:f.repo}).status,'current');assert.equal(capabilityRecommendationsStatus({repo:f.repo}).path,'references/capability-recommendations.md');
 writeFileSync(join(f.repo,'references/capability-recommendations.md'),f.report+'local edit\n');
 assert.equal(capabilityRecommendationsStatus({repo:f.repo}).status,'stale');
});

test('context changes mark capability recommendations stale and block design precheck',t=>{
 const f=fixture(t);const changed={...f.context,problem:`${f.context.problem} Updated`};
 writeFileSync(join(f.repo,'references/business-context.json'),JSON.stringify(changed));
 assert.equal(capabilityRecommendationsStatus({repo:f.repo}).status,'stale');
 const result=precheck(f.repo,'design');assert.equal(result.status,'blocked');assert.match(result.reason,/recomendações.*stale/);
});

test('refresh archives the old report and binds the new verified recommendation to changed context',async t=>{
 const f=fixture(t);const changed={...f.context,problem:`${f.context.problem} Updated`};
 writeFileSync(join(f.repo,'references/business-context.json'),JSON.stringify(changed));
 const result=await refreshCapabilityRecommendations({repo:f.repo,preparation:preparationFor(changed),request:researchRequest});
 assert.equal(result.status,'refreshed');assert.equal(capabilityRecommendationsStatus({repo:f.repo}).status,'current');
 const archive=join(f.repo,'references/history/capability-recommendations',`${digest(f.report)}.md`);
 assert.equal(existsSync(archive),true);assert.equal(readFileSync(archive,'utf8'),f.report);
});

test('operational CLI errors expose sanitized code and recovery without exception details',()=>{
 const message=formatOperationalError('sdd-plan',Object.assign(new Error('private file contents'),{code:'EPERM'}));
 assert.match(message,/sdd-plan.*EPERM/);assert.match(message,/permissões/);assert.ok(!message.includes('private file contents'));
 assert.match(formatOperationalError('capability-report',Object.assign(new Error('collision'),{code:'EEXIST'})),/EEXIST.*destino já existe/);
 assert.equal(formatOperationalError('sdd-plan',new Error('validation')),null);
});

const paths={state:'references/project-state.json',context:'references/business-context.json',identity:'project.json',report:'references/capability-recommendations.md',preparation:'references/domain-preparation.json',lock:'references/.capability-report.lock'};
const bytes=(repo,key)=>existsSync(join(repo,paths[key]))?readFileSync(join(repo,paths[key])):null;
const put=(repo,key,value)=>writeFileSync(join(repo,paths[key]),JSON.stringify(value,null,2)+'\n');
const historyDirectory=repo=>join(repo,'references/history/capability-recommendations');
function heldResearch(){
 let enter,release,calls=0;
 const started=new Promise(r=>enter=r),hold=new Promise(r=>release=r);
 const request=async(...args)=>{calls++;if(calls===1){enter();await hold;}return researchRequest(...args);};
 return {request,started,release,get calls(){return calls;}};
}
for(const changed of ['state','context','identity','report','stored_preparation','input_preparation','catalog','skill']){
 test('refresh rejects '+changed+' mutation during asynchronous verification without touching newer records',async t=>{
  const f=fixture(t),preparation=preparationFor(f.context);
  put(f.repo,'preparation',preparation);
  let catalog,skill;
  if(['catalog','skill'].includes(changed)){
   const factory=join(f.repo,'tools/Example.IA.Toolkit/fabrica');
   catalog=join(factory,'team/catalog.yaml');skill=join(factory,'skills/example-skill/SKILL.md');
   mkdirSync(join(factory,'team'),{recursive:true});mkdirSync(join(factory,'skills/example-skill'),{recursive:true});
   writeFileSync(catalog,JSON.stringify({specialists:[]}));writeFileSync(skill,'Original fictional skill');
   preparation.capability_recommendations.items.push({id:'local-skill',category:'skills',name:'example-skill',decision:'recommend',scope:'toolkit_builtin',rationale:'Fictitious local recommendation',context_refs:['scope'],alternatives:['Manual review'],risks:[],source_ids:[]});
   Object.assign(preparation.capability_recommendations.categories.find(c=>c.category==='skills'),{outcome:'recommend',item_ids:['local-skill']});
   put(f.repo,'preparation',preparation);
  }
  const h=heldResearch();const running=refreshCapabilityRecommendations({repo:f.repo,preparation,request:h.request});
  await h.started;
  if(changed==='state')put(f.repo,'state',{...JSON.parse(bytes(f.repo,'state')),concurrent_marker:'new value'});
  if(changed==='context')put(f.repo,'context',{...f.context,problem:'Fictitious newer context'});
  if(changed==='identity')put(f.repo,'identity',{name:'NewExample',is_model:false});
  if(changed==='report')writeFileSync(join(f.repo,paths.report),f.report+'new concurrent edit\n');
  if(changed==='stored_preparation')put(f.repo,'preparation',{...preparation,risks:['New stored preparation']});
  if(changed==='input_preparation')preparation.risks.push('New caller-side value');
  if(changed==='catalog')writeFileSync(catalog,JSON.stringify({specialists:[],marker:'changed'}));
  if(changed==='skill')writeFileSync(skill,'Concurrent fictional skill');
  const expected=Object.fromEntries(['state','context','identity','report','preparation'].map(k=>[k,bytes(f.repo,k)]));
  const expectedCatalog=catalog?readFileSync(catalog):null,expectedSkill=skill?readFileSync(skill):null;
  const rejected=assert.rejects(running,/alterad|concorrent|conflito/i);h.release();await rejected;
  for(const k of Object.keys(expected))assert.deepEqual(bytes(f.repo,k),expected[k],k);
  if(catalog)assert.deepEqual(readFileSync(catalog),expectedCatalog);
  if(skill)assert.deepEqual(readFileSync(skill),expectedSkill);
  assert.equal(existsSync(historyDirectory(f.repo)),false);
  assert.equal(existsSync(join(f.repo,paths.lock)),false);
 });
}
test('refresh rejects an existing lock before research and preserves its exact bytes',async t=>{
 const f=fixture(t);const marker='another writer lock';writeFileSync(join(f.repo,paths.lock),marker);
 const expected=bytes(f.repo,'state'),old=bytes(f.repo,'report');let count=0;
 await assert.rejects(refreshCapabilityRecommendations({repo:f.repo,preparation:preparationFor(f.context),request:(...a)=>{count++;return researchRequest(...a);}}),e=>e.code==='EEXIST'||/lock/i.test(e.message));
 assert.equal(count,0);assert.equal(readFileSync(join(f.repo,paths.lock),'utf8'),marker);
 assert.deepEqual(bytes(f.repo,'state'),expected);assert.deepEqual(bytes(f.repo,'report'),old);assert.equal(existsSync(historyDirectory(f.repo)),false);
});
test('refresh does not release a lock replaced by another writer during the await',async t=>{
 const f=fixture(t),h=heldResearch(),state=bytes(f.repo,'state'),report=bytes(f.repo,'report');
 const running=refreshCapabilityRecommendations({repo:f.repo,preparation:preparationFor(f.context),request:h.request});
 await h.started;
 const lock=join(f.repo,paths.lock);const originallyHeld=existsSync(lock);
 if(originallyHeld)unlinkSync(lock);
 writeFileSync(lock,'external replacement');
 const rejected=assert.rejects(running,/lock|alterad|concorrent|conflito/i);h.release();await rejected;
 assert.equal(originallyHeld,true);
 assert.equal(readFileSync(lock,'utf8'),'external replacement');
 assert.deepEqual(bytes(f.repo,'state'),state);assert.deepEqual(bytes(f.repo,'report'),report);
 assert.equal(existsSync(historyDirectory(f.repo)),false);
});
test('refresh validates invalid recommendations before reconsulting sources',async t=>{
 const f=fixture(t),prep=preparationFor(f.context);
 prep.capability_recommendations.categories[1].category=prep.capability_recommendations.categories[0].category;
 let count=0;const state=bytes(f.repo,'state'),report=bytes(f.repo,'report');
 await assert.rejects(refreshCapabilityRecommendations({repo:f.repo,preparation:prep,request:(...a)=>{count++;return researchRequest(...a);}}),/categorias|cobrir exatamente/i);
 assert.equal(count,0);assert.deepEqual(bytes(f.repo,'state'),state);assert.deepEqual(bytes(f.repo,'report'),report);
 assert.equal(existsSync(historyDirectory(f.repo)),false);
 assert.equal(existsSync(join(f.repo,paths.lock)),false);
});
test('refresh succeeds from a fresh snapshot and repeats unchanged without duplicating history',async t=>{
 const f=fixture(t);const original=bytes(f.repo,'report');const prep=preparationFor(f.context);
 const first=await refreshCapabilityRecommendations({repo:f.repo,preparation:prep,request:researchRequest});
 assert.equal(first.status,'refreshed');const state=JSON.parse(bytes(f.repo,'state'));assert.equal(state.scope_status,'defined');assert.equal(state.plan_gate,'pending');
 const archived=join(historyDirectory(f.repo),digest(original)+'.md');assert.deepEqual(readFileSync(archived),original);
 const current=bytes(f.repo,'report');const second=await refreshCapabilityRecommendations({repo:f.repo,preparation:prep,request:researchRequest});
 assert.equal(second.status,'unchanged');assert.deepEqual(bytes(f.repo,'report'),current);
 assert.equal(existsSync(join(historyDirectory(f.repo),digest(current)+'.md')),false);
 assert.equal(capabilityRecommendationsStatus({repo:f.repo}).status,'current');
 assert.equal(existsSync(join(f.repo,paths.lock)),false);
});
test('refresh preserves a concurrently created report when initial report was absent',async t=>{
 const f=fixture(t);unlinkSync(join(f.repo,paths.report));const state=bytes(f.repo,'state'),h=heldResearch();
 const running=refreshCapabilityRecommendations({repo:f.repo,preparation:preparationFor(f.context),request:h.request});
 await h.started;writeFileSync(join(f.repo,paths.report),'new concurrent report');
 const rejected=assert.rejects(running,/alterad|concorrent|conflito/i);h.release();await rejected;
 assert.equal(readFileSync(join(f.repo,paths.report),'utf8'),'new concurrent report');
 assert.deepEqual(bytes(f.repo,'state'),state);assert.equal(existsSync(historyDirectory(f.repo)),false);
});
test('refresh preserves a concurrently created prospective history collision',async t=>{
 const f=fixture(t),state=bytes(f.repo,'state'),report=bytes(f.repo,'report'),h=heldResearch();
 const running=refreshCapabilityRecommendations({repo:f.repo,preparation:preparationFor(f.context),request:h.request});
 await h.started;mkdirSync(historyDirectory(f.repo),{recursive:true});
 const archive=join(historyDirectory(f.repo),digest(report)+'.md');writeFileSync(archive,'external history edit');
 const rejected=assert.rejects(running,/alterad|concorrent|conflito/i);h.release();await rejected;
 assert.equal(readFileSync(archive,'utf8'),'external history edit');assert.deepEqual(bytes(f.repo,'state'),state);assert.deepEqual(bytes(f.repo,'report'),report);
});
test('missing builtin skill preserves existing validation reason and sends no request',async t=>{
 const f=fixture(t),prep=preparationFor(f.context);
 const factory=join(f.repo,'tools/Example.IA.Toolkit/fabrica');mkdirSync(join(factory,'team'),{recursive:true});writeFileSync(join(factory,'team/catalog.yaml'),JSON.stringify({specialists:[]}));
 prep.capability_recommendations.items.push({id:'missing-skill',category:'skills',name:'not-registered',decision:'recommend',scope:'toolkit_builtin',rationale:'Fictitious local recommendation',context_refs:['scope'],alternatives:['Manual review'],risks:[],source_ids:[]});
 Object.assign(prep.capability_recommendations.categories.find(c=>c.category==='skills'),{outcome:'recommend',item_ids:['missing-skill']});
 let count=0;const state=bytes(f.repo,'state'),report=bytes(f.repo,'report');
 await assert.rejects(refreshCapabilityRecommendations({repo:f.repo,preparation:prep,request:(...a)=>{count++;return researchRequest(...a);}}),/Capacidade interna não encontrada/);
 assert.equal(count,0);assert.deepEqual(bytes(f.repo,'state'),state);assert.deepEqual(bytes(f.repo,'report'),report);
 assert.equal(existsSync(join(f.repo,paths.lock)),false);
});
test('research failure frees only the owned lock and preserves state, report and history',async t=>{
 const f=fixture(t),state=bytes(f.repo,'state'),report=bytes(f.repo,'report');
 await assert.rejects(refreshCapabilityRecommendations({repo:f.repo,preparation:preparationFor(f.context),request:()=>{throw new Error('Fixture transport failure');}}));
 assert.deepEqual(bytes(f.repo,'state'),state);assert.deepEqual(bytes(f.repo,'report'),report);
 assert.equal(existsSync(historyDirectory(f.repo)),false);assert.equal(existsSync(join(f.repo,paths.lock)),false);
});
test('a second refresh does not start research while first holds the lock',async t=>{
 const f=fixture(t),h=heldResearch(),prep=preparationFor(f.context);
 const running=refreshCapabilityRecommendations({repo:f.repo,preparation:prep,request:h.request});await h.started;
 let calls=0;
 try{await assert.rejects(refreshCapabilityRecommendations({repo:f.repo,preparation:prep,request:(...a)=>{calls++;return researchRequest(...a);}}),e=>e.code==='EEXIST');assert.equal(calls,0);}
 finally{h.release();}
 assert.equal((await running).status,'refreshed');assert.equal(capabilityRecommendationsStatus({repo:f.repo}).status,'current');assert.equal(existsSync(join(f.repo,paths.lock)),false);
});
for(const target of ['state','report']){
 test('rollback preserves '+target+' written by another editor after own report publication',async t=>{
  const f=fixture(t),oldState=bytes(f.repo,'state'),oldReport=bytes(f.repo,'report');
  const ordinary=preparationFor(f.context),supplied={...ordinary};
  let injected=false;
  // A direct-API synthetic deterministic fault injection. The CLI supplies
  // plain parsed JSON; no production hook is installed. Trigger only during
  // serialization/checks after the actual owned report has been published.
  Object.defineProperty(supplied,'toJSON',{enumerable:false,value(){
   if(!injected&&!bytes(f.repo,'report').equals(oldReport)){
    injected=true;
    if(target==='state')put(f.repo,'state',{...JSON.parse(oldState),concurrent_marker:'external state'});
    else writeFileSync(join(f.repo,paths.report),'external report after publish');
   }
   return ordinary;
  }});
  await assert.rejects(refreshCapabilityRecommendations({repo:f.repo,preparation:supplied,request:researchRequest}),/conflito|concorrente/i);
  assert.equal(injected,true);
  if(target==='state'){
   assert.equal(JSON.parse(bytes(f.repo,'state')).concurrent_marker,'external state');
   assert.deepEqual(bytes(f.repo,'report'),oldReport);
  }else{
   assert.deepEqual(bytes(f.repo,'state'),oldState);
   assert.equal(bytes(f.repo,'report').toString('utf8'),'external report after publish');
   // The original report is no longer current; preserve its verified archive
   // if rollback could not restore it, rather than deleting the only copy.
   assert.deepEqual(readFileSync(join(historyDirectory(f.repo),digest(oldReport)+'.md')),oldReport);
  }
  if(target==='state')assert.equal(existsSync(historyDirectory(f.repo)),false);
  assert.equal(existsSync(join(f.repo,paths.lock)),false);
 });
}

test('potentially unrecorded publication reports incomplete recovery and keeps original archive',async t=>{
 const f=fixture(t),oldState=bytes(f.repo,'state'),oldReport=bytes(f.repo,'report');
 const fs=(await import('node:fs')).default,{syncBuiltinESMExports}=await import('node:module');
 const realLstat=fs.lstatSync,target=join(f.repo,paths.report);let blockedReads=0;
 // Deterministic failure injection of both post-publication identity reads;
 // only the fixture report path is affected. Restore Node exports afterward.
 fs.lstatSync=function(path,...args){
  if(String(path)===target&&blockedReads<2&&!readFileSync(target).equals(oldReport)){
   blockedReads++;throw Object.assign(new Error('Synthetic post-publication observation failure'),{code:'EIO'});
  }
  return realLstat.call(this,path,...args);
 };
 syncBuiltinESMExports();
 try{
  await assert.rejects(refreshCapabilityRecommendations({repo:f.repo,preparation:preparationFor(f.context),request:researchRequest}),/recuperação/i);
 }finally{fs.lstatSync=realLstat;syncBuiltinESMExports();}
 assert.equal(blockedReads,2);
 assert.deepEqual(bytes(f.repo,'state'),oldState);
 assert.notDeepEqual(bytes(f.repo,'report'),oldReport);
 assert.deepEqual(readFileSync(join(historyDirectory(f.repo),digest(oldReport)+'.md')),oldReport);
 assert.equal(existsSync(join(f.repo,paths.lock)),false);
});
test('lock cleanup failure after commit reports uncertainty instead of a false success',async t=>{
 const f=fixture(t),fs=(await import('node:fs')).default,{syncBuiltinESMExports}=await import('node:module');
 const realUnlink=fs.unlinkSync,lock=join(f.repo,paths.lock);
 fs.unlinkSync=function(path,...args){
  if(String(path)===lock)throw Object.assign(new Error('Synthetic lock cleanup failure'),{code:'EPERM'});
  return realUnlink.call(this,path,...args);
 };
 syncBuiltinESMExports();
 try{
  await assert.rejects(refreshCapabilityRecommendations({repo:f.repo,preparation:preparationFor(f.context),request:researchRequest}),/Falha de limpeza.*lock próprio.*confira o vínculo/i);
 }finally{fs.unlinkSync=realUnlink;syncBuiltinESMExports();}
 assert.equal(capabilityRecommendationsStatus({repo:f.repo}).status,'current');
 assert.match(readFileSync(lock,'utf8'),/^capability-report /);
});
test('temporary cleanup failure keeps the original archive and reports recovery uncertainty',async t=>{
 const f=fixture(t),oldState=bytes(f.repo,'state'),oldReport=bytes(f.repo,'report');
 const fs=(await import('node:fs')).default,{syncBuiltinESMExports}=await import('node:module');
 const realUnlink=fs.unlinkSync;let attempts=0;
 fs.unlinkSync=function(path,...args){
  if(String(path).startsWith(join(historyDirectory(f.repo),digest(oldReport)+'.md.capability-'))){attempts++;throw Object.assign(new Error('Synthetic temp cleanup failure'),{code:'EPERM'});}
  return realUnlink.call(this,path,...args);
 };
 syncBuiltinESMExports();
 try{
  await assert.rejects(refreshCapabilityRecommendations({repo:f.repo,preparation:preparationFor(f.context),request:researchRequest}),/recuperação/i);
 }finally{fs.unlinkSync=realUnlink;syncBuiltinESMExports();}
 assert.ok(attempts>=1);
 assert.deepEqual(bytes(f.repo,'state'),oldState);assert.deepEqual(bytes(f.repo,'report'),oldReport);
 assert.deepEqual(readFileSync(join(historyDirectory(f.repo),digest(oldReport)+'.md')),oldReport);
 assert.equal(existsSync(join(f.repo,paths.lock)),false);
});
