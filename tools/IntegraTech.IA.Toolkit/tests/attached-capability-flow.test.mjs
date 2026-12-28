import test from 'node:test';
import assert from 'node:assert/strict';
import fs,{mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,rmSync,cpSync,realpathSync,existsSync,symlinkSync} from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import {createHash} from 'node:crypto';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {fullContext,preparationFor,researchRequest} from './domain-fixture.mjs';
const prefix='tools/IntegraTech.IA.Toolkit',baseModel=fileURLToPath(new URL('../../../',import.meta.url));
const INPUT='references/current-input.json',OUTPUT='references/current-collected.json',BINDING=OUTPUT+'.capability-binding.json';
const hash=b=>createHash('sha256').update(b).digest('hex');
const write=(p,b)=>{mkdirSync(dirname(p),{recursive:true});writeFileSync(p,b);};const json=(p,v)=>write(p,JSON.stringify(v,null,2)+'\n');const read=p=>JSON.parse(readFileSync(p,'utf8'));
const item=(name,category='skills')=>({id:name,category,name,scope:'toolkit_builtin',decision:'recommend',rationale:'Fictional attached selection.',context_refs:['scope'],alternatives:['Review'],risks:[],source_ids:[]});
function inventory(root){const out={};function walk(dir,prefix=''){for(const e of readdirSync(dir,{withFileTypes:true})){const p=prefix+e.name,full=join(dir,e.name);if(e.isDirectory())walk(full,p+'/');else if(e.isFile())out[p]=hash(readFileSync(full));}}walk(root);return out;}
function setItems(prep,items){prep.capability_recommendations.items=items;for(const c of prep.capability_recommendations.categories){c.item_ids=items.filter(i=>i.category===c.category).map(i=>i.id);c.outcome=c.item_ids.length?'recommend':'none';}}
async function fixture(t){
 const base=mkdtempSync(join(realpathSync(tmpdir()),'attached-capability-flow-'));t.after(()=>rmSync(base,{recursive:true,force:true}));const repo=join(base,'manager'),source=join(base,'source');mkdirSync(repo);mkdirSync(source);
 for(const p of ['project.json',prefix+'/scripts',prefix+'/fabrica'])cpSync(join(baseModel,p),join(repo,p),{recursive:true});write(join(source,'package.json'),'{}');
 const {main}=await import(pathToFileURL(join(repo,prefix,'scripts/toolkit.mjs')).href);
 const {attachProject}=await import(pathToFileURL(join(repo,prefix,'scripts/lib/project-attachment.mjs')).href);
 const {control_root:control}=attachProject({repo,id:'fiction',source,name:'Fiction',provider:'codex',context:fullContext});
 const prep=preparationFor();for(const s of prep.sources)delete s.receipt;setItems(prep,[item('integratech-planejamento'),item('business-analyst','agents')]);json(join(control,INPUT),prep);
 const args=['research-collect','--project','fiction','--preparation-file',INPUT,'--output',OUTPUT];let calls=0;const request=async(...a)=>{calls++;return researchRequest(...a);};
 return {base,repo,source,control,main,prep,args,request,get calls(){return calls;},load:()=>import(pathToFileURL(join(repo,prefix,'scripts/lib/attached-capability-binding.mjs')).href)};
}
const held=()=>{let enter,release,calls=0;const started=new Promise(r=>enter=r),wait=new Promise(r=>release=r);return{started,release,request:async(...a)=>{calls++;if(calls===1){enter();await wait;}return researchRequest(...a);}};};
const started=(h,run)=>Promise.race([h.started,run.then(()=>{throw Error('unexpected early success')})]);
test('actual attach: collect produces only new preparation + local binding, fresh check revalidates receipts',async t=>{
 const f=await fixture(t),before=inventory(f.base);const r=await f.main(f.args,{researchRequest:f.request});assert.equal(r.status,'collected');assert.equal(f.calls,2);
 const side=read(join(f.control,BINDING));assert.equal(side.kind,'current-capability-binding-v1');assert.equal(side.project_id,'fiction');assert.equal(side.preparation_path,OUTPUT);assert.equal(side.preparation_raw_sha256,hash(readFileSync(join(f.control,OUTPUT))));for(const k of ['approval','execution_authorized','business_authorized'])assert.equal(side[k],false);assert.equal(side.gate_effect,'none');assert.ok(!Object.hasOwn(side,'state_sha256'));
 const after=inventory(f.base),added=Object.keys(after).filter(k=>!Object.hasOwn(before,k)).sort();assert.deepEqual(added,['manager/.integratech/projects/fiction/'+BINDING,'manager/.integratech/projects/fiction/'+OUTPUT].sort());for(const k of Object.keys(before))assert.equal(after[k],before[k]);
 const checked=await f.main(['specialist-check','--project','fiction','--preparation-file',OUTPUT],{researchRequest:f.request});assert.equal(checked.status,'ready');assert.equal(checked.current_binding,'structural_match_only');assert.equal(f.calls,4);assert.deepEqual(inventory(f.base),after);
});
test('forged repo, historical input and foreign/absolute output reject before network',async t=>{
 const f=await fixture(t);for(const args of [[...f.args,'--repo',f.source],f.args.map(x=>x===INPUT?'references/historical-input.json':x),f.args.map(x=>x===OUTPUT?join(f.source,'x.json'):x),f.args.map(x=>x===OUTPUT?'references/../current-escape.json':x),[...f.args,'--context-file',join(f.source,'package.json')]])await assert.rejects(f.main(args,{researchRequest:f.request}));assert.equal(f.calls,0);
});
test('direct attached selection cannot forge manager/legacy prep; missing companion blocks specialist-check before request',async t=>{
 const f=await fixture(t),api=await f.load();await assert.rejects(api.collectAttachedResearch({repo:f.source,project:'fiction',preparationFile:INPUT,output:OUTPUT,request:f.request}));await assert.rejects(api.checkAttachedSpecialist({repo:f.repo,project:'fiction',preparationFile:INPUT,request:f.request}));assert.equal(f.calls,0);
});
test('historical skill label blocked before request',async t=>{const f=await fixture(t);setItems(f.prep,[item('fiction-planejamento')]);json(join(f.control,INPUT),f.prep);await assert.rejects(f.main(f.args,{researchRequest:f.request}));assert.equal(f.calls,0);});
test('preexisting output or sidecar collision blocks before request and preserves bytes',async t=>{const f=await fixture(t);for(const p of [OUTPUT,BINDING]){write(join(f.control,p),'foreign');await assert.rejects(f.main(f.args,{researchRequest:f.request}));assert.equal(readFileSync(join(f.control,p),'utf8'),'foreign');rmSync(join(f.control,p));}assert.equal(f.calls,0);});
test('symlink output blocked before request',async t=>{const f=await fixture(t),target=join(f.source,'target');write(target,'source');try{symlinkSync(target,join(f.control,OUTPUT),'file');}catch(e){if(['EPERM','ENOTSUP','EACCES','ENOSYS','EXDEV'].includes(e.code)){t.skip('symlinks unavailable');return;}throw e;}await assert.rejects(f.main(f.args,{researchRequest:f.request}));assert.equal(f.calls,0);assert.equal(readFileSync(target,'utf8'),'source');});
for(const field of ['context','state','catalog','link'])test('await drift '+field+' blocks publication',async t=>{
 const f=await fixture(t),h=held();const run=f.main(f.args,{researchRequest:h.request});await started(h,run);
 const path=field==='catalog'?join(f.repo,prefix,'fabrica/team/catalog.yaml'):join(f.control,field==='context'?'references/business-context.json':field==='state'?'references/project-state.json':'project-link.json');const v=read(path);if(field==='context')v.problem+=' new';else if(field==='state')v.concurrent_marker='new';else if(field==='catalog')v.specialists[0].read_only=!v.specialists[0].read_only;else v.binding_id='a'.repeat(32);json(path,v);const expected=readFileSync(path);h.release();await assert.rejects(run);assert.deepEqual(readFileSync(path),expected);assert.equal(existsSync(join(f.control,OUTPUT)),false);assert.equal(existsSync(join(f.control,BINDING)),false);
});
test('output collision during await preserves foreign output and creates no sidecar',async t=>{const f=await fixture(t),h=held();const run=f.main(f.args,{researchRequest:h.request});await started(h,run);write(join(f.control,OUTPUT),'foreign');h.release();await assert.rejects(run);assert.equal(readFileSync(join(f.control,OUTPUT),'utf8'),'foreign');assert.equal(existsSync(join(f.control,BINDING)),false);});
test('sidecar exclusive publication failure rolls back own exact output, not foreign bytes',async t=>{const f=await fixture(t),old=fs.openSync;fs.openSync=function(path,flags,...args){if(path===join(f.control,BINDING)&&flags==='wx')throw Object.assign(Error('fixture denied'),{code:'EPERM'});return old.call(this,path,flags,...args);};syncBuiltinESMExports();try{await assert.rejects(f.main(f.args,{researchRequest:f.request}));}finally{fs.openSync=old;syncBuiltinESMExports();}assert.equal(existsSync(join(f.control,OUTPUT)),false);assert.equal(existsSync(join(f.control,BINDING)),false);});
test('foreign edit during sidecar failure is retained and explicit recovery reported',async t=>{const f=await fixture(t),old=fs.openSync;fs.openSync=function(path,flags,...args){if(path===join(f.control,BINDING)&&flags==='wx'){write(join(f.control,OUTPUT),'foreign edit');throw Object.assign(Error('fixture denied'),{code:'EPERM'});}return old.call(this,path,flags,...args);};syncBuiltinESMExports();try{await assert.rejects(f.main(f.args,{researchRequest:f.request}),e=>e.reason_code==='current_binding_recovery_required');}finally{fs.openSync=old;syncBuiltinESMExports();}assert.equal(readFileSync(join(f.control,OUTPUT),'utf8'),'foreign edit');assert.equal(existsSync(join(f.control,BINDING)),false);});
const workflow=f=>import(pathToFileURL(join(f.repo,prefix,'scripts/lib/domain-workflow.mjs')).href);
const CANON='references/domain-preparation.json',CANON_BIND=CANON+'.capability-binding.json';
async function collected(f){await f.main(f.args,{researchRequest:f.request});return read(join(f.control,OUTPUT));}
test('B2 materializes current specialist+canonical companion+state pointer, source and collected pair preserved',async t=>{
 const f=await fixture(t),p=await collected(f),w=await workflow(f);const previous=inventory(f.source);const r=await w.prepareSpecialist({repo:f.control,preparationFile:OUTPUT,preparation:p,request:f.request});assert.equal(r.status,'prepared');
 const side=read(join(f.control,CANON_BIND)),state=read(join(f.control,'references/project-state.json'));assert.equal(side.preparation_path,CANON);assert.equal(side.preparation_raw_sha256,hash(readFileSync(join(f.control,CANON))));assert.equal(state.current_capability_binding_sha256,hash(readFileSync(join(f.control,CANON_BIND))));assert.equal(side.project_id,'fiction');assert.doesNotThrow(()=>w.inspectSpecialist(f.control));assert.deepEqual(inventory(f.source),previous);assert.ok(existsSync(join(f.control,BINDING)));
 rmSync(join(f.control,CANON_BIND));assert.throws(()=>w.inspectSpecialist(f.control),e=>e.reason_code==='current_binding_missing_or_invalid'||e.reason_code==='specialist_current_binding_invalid');
});
test('B2 missing input companion, raw object only, and forged differing object block before revalidation',async t=>{
 const f=await fixture(t),p=await collected(f),w=await workflow(f),calls=f.calls;const changed={...p,risks:['Different fictional data']};await assert.rejects(w.prepareSpecialist({repo:f.control,preparation:p,request:f.request}));await assert.rejects(w.prepareSpecialist({repo:f.control,preparationFile:OUTPUT,preparation:changed,request:f.request}));rmSync(join(f.control,BINDING));await assert.rejects(w.prepareSpecialist({repo:f.control,preparationFile:OUTPUT,preparation:p,request:f.request}));assert.equal(f.calls,calls);assert.equal(existsSync(join(f.control,CANON)),false);
});
for(const field of ['state','context','catalog','sidecar'])test('B2 '+field+' drift after revalidation starts blocks all specialist writes',async t=>{
 const f=await fixture(t),p=await collected(f),w=await workflow(f),h=held();const running=w.prepareSpecialist({repo:f.control,preparationFile:OUTPUT,preparation:p,request:h.request});await started(h,running);const path=field==='catalog'?join(f.repo,prefix,'fabrica/team/catalog.yaml'):join(f.control,field==='state'?'references/project-state.json':field==='context'?'references/business-context.json':BINDING);const v=read(path);v.concurrent_marker='foreign';json(path,v);const expected=readFileSync(path);h.release();await assert.rejects(running);assert.deepEqual(readFileSync(path),expected);assert.equal(existsSync(join(f.control,CANON)),false);assert.equal(existsSync(join(f.control,CANON_BIND)),false);assert.equal(existsSync(join(f.control,'references/domain-specialist.json')),false);
});
test('B2 orphan canonical companion cannot be overwritten or revalidated implicitly',async t=>{const f=await fixture(t),p=await collected(f),w=await workflow(f);write(join(f.control,CANON_BIND),'orphan');const calls=f.calls;await assert.rejects(w.prepareSpecialist({repo:f.control,preparationFile:OUTPUT,preparation:p,request:f.request}));assert.equal(f.calls,calls);assert.equal(readFileSync(join(f.control,CANON_BIND),'utf8'),'orphan');assert.equal(existsSync(join(f.control,CANON)),false);});
const reportApi=f=>import(pathToFileURL(join(f.repo,prefix,'scripts/lib/capability-report.mjs')).href);
const recStatus=f=>import(pathToFileURL(join(f.repo,prefix,'scripts/lib/capability-recommendations.mjs')).href);
const governance=f=>import(pathToFileURL(join(f.repo,prefix,'scripts/lib/governance.mjs')).href);
const reportFile='references/capability-recommendations.md';
async function specialist(f){const p=await collected(f),w=await workflow(f);await w.prepareSpecialist({repo:f.control,preparationFile:OUTPUT,preparation:p,request:f.request});return {p,w,meta:w.inspectSpecialist(f.control)};}
const record=(meta,id)=>({schema_version:1,feature_id:id,context_sha256:meta.context_sha256,preparation_sha256:meta.preparation_sha256,skill_sha256:meta.skill_sha256,findings:['Fictional review of labels.'],domain_impacts:['Fictional domain rule preserved.']});
test('B3 legacy consultation with identical meta hashes cannot be promoted; fresh record+companion succeeds',async t=>{
 const f=await fixture(t),{w,meta}=await specialist(f);const old=record(meta,'legacy'),oldPath=join(f.control,'references/domain-consultations/legacy.json');json(oldPath,old);const before=readFileSync(oldPath);assert.throws(()=>w.inspectConsultation(f.control,old));assert.throws(()=>w.recordConsultation({repo:f.control,record:old}));assert.deepEqual(readFileSync(oldPath),before);
 const fresh=record(meta,'fresh');const r=w.recordConsultation({repo:f.control,record:fresh});assert.equal(r.status,'ready');const path=join(f.control,'references/domain-consultations/fresh.json'),binding=path+'.capability-binding.json';assert.equal(read(binding).specialist_binding_sha256,hash(readFileSync(join(f.control,CANON_BIND))));assert.equal(read(binding).record_raw_sha256,hash(readFileSync(path)));assert.equal(w.inspectConsultation(f.control,fresh).status,'ready');rmSync(binding);assert.throws(()=>w.inspectConsultation(f.control,fresh));assert.ok(existsSync(path));
});
test('B3 report requires selected bound file, actual reconsult and exact canonical binding pointer',async t=>{
 const f=await fixture(t),{p}=await specialist(f),api=await reportApi(f),status=await recStatus(f);const before=f.calls;await assert.rejects(api.refreshCapabilityRecommendations({repo:f.control,preparation:p,request:f.request}));assert.equal(f.calls,before);
 const result=await api.refreshCapabilityRecommendations({repo:f.control,preparationFile:OUTPUT,preparation:p,request:f.request});assert.equal(result.status,'refreshed');assert.equal(f.calls,before+2);const state=read(join(f.control,'references/project-state.json'));assert.equal(state.capability_recommendations_current_binding_sha256,state.current_capability_binding_sha256);assert.equal(status.capabilityRecommendationsStatus({repo:f.control}).status,'current');
});
for(const changed of ['catalog','skill','sidecar'])test('B3 report manager '+changed+' drift during revalidation preserves old state and no report',async t=>{
 const f=await fixture(t),{p}=await specialist(f),api=await reportApi(f),h=held();const oldState=readFileSync(join(f.control,'references/project-state.json'));const run=api.refreshCapabilityRecommendations({repo:f.control,preparationFile:OUTPUT,preparation:p,request:h.request});await started(h,run);const path=changed==='catalog'?join(f.repo,prefix,'fabrica/team/catalog.yaml'):changed==='skill'?join(f.repo,prefix,'fabrica/skills/integratech-planejamento/SKILL.md'):join(f.control,BINDING);write(path,readFileSync(path,'utf8')+'\nforeign');const expected=readFileSync(path);h.release();await assert.rejects(run);assert.deepEqual(readFileSync(path),expected);assert.deepEqual(readFileSync(join(f.control,'references/project-state.json')),oldState);assert.equal(existsSync(join(f.control,reportFile)),false);assert.equal(existsSync(join(f.control,'references/.capability-report.lock')),false);
});
test('B3 report refreshed for different current preparation with same context cannot count old specialist/report as coherent',async t=>{
 const f=await fixture(t),{p}=await specialist(f),api=await reportApi(f),status=await recStatus(f),g=await governance(f);await api.refreshCapabilityRecommendations({repo:f.control,preparationFile:OUTPUT,preparation:p,request:f.request});const statePath=join(f.control,'references/project-state.json'),state=read(statePath);state.scope_status='defined';json(statePath,state);
 const p2=structuredClone(f.prep);setItems(p2,[item('integratech-qa')]);const in2='references/current-input2.json',out2='references/current-collected2.json';json(join(f.control,in2),p2);await f.main(f.args.map(x=>x===INPUT?in2:x===OUTPUT?out2:x),{researchRequest:f.request});await api.refreshCapabilityRecommendations({repo:f.control,preparationFile:out2,preparation:read(join(f.control,out2)),request:f.request});const after=read(statePath);assert.notEqual(after.capability_recommendations_current_binding_sha256,after.current_capability_binding_sha256);assert.notEqual(status.capabilityRecommendationsStatus({repo:f.control}).status,'current');assert.equal(g.precheck(f.control,'design').status,'blocked');
});
test('B2 untrusted attached state path is rejected before any arbitrary document read',async t=>{
 const f=await fixture(t),p=await collected(f),w=await workflow(f);const statePath=join(f.control,'references/project-state.json'),secret=join(f.control,'references/foreign.json');json(secret,{opaque:'fictional'});
 const state=read(statePath);state.context_path='references/foreign.json';state.specialist_path='references/foreign.json';json(statePath,state);
 const old=fs.openSync;let readCount=0;fs.openSync=function(path,...args){if(path===secret)readCount++;return old.call(this,path,...args);};syncBuiltinESMExports();
 try{assert.throws(()=>w.inspectSpecialist(f.control));await assert.rejects(w.prepareSpecialist({repo:f.control,preparationFile:OUTPUT,preparation:p,request:f.request}));}finally{fs.openSync=old;syncBuiltinESMExports();}
 assert.equal(readCount,0);assert.equal(existsSync(join(f.control,CANON)),false);
});
test('B2 old specialist may not direct reads to arbitrary controlled files',async t=>{
 const f=await fixture(t),{w,p}=await specialist(f),metaPath=join(f.control,'references/domain-specialist.json'),secret=join(f.control,'references/foreign.json');json(secret,{opaque:'fictional'});const meta=read(metaPath);meta.skill_path='references/foreign.json';json(metaPath,meta);
 const old=fs.openSync;let readCount=0;fs.openSync=function(path,...args){if(path===secret)readCount++;return old.call(this,path,...args);};syncBuiltinESMExports();
 try{await assert.rejects(w.prepareSpecialist({repo:f.control,preparationFile:OUTPUT,preparation:p,request:f.request}));}finally{fs.openSync=old;syncBuiltinESMExports();}assert.equal(readCount,0);
});
test('B3 copied or edited consultation companion cannot validate another feature',async t=>{
 const f=await fixture(t),{w,meta}=await specialist(f);const x=record(meta,'alpha'),y=record(meta,'beta');w.recordConsultation({repo:f.control,record:x});w.recordConsultation({repo:f.control,record:y});
 const alpha=join(f.control,'references/domain-consultations/alpha.json.capability-binding.json'),beta=join(f.control,'references/domain-consultations/beta.json.capability-binding.json');write(beta,readFileSync(alpha));assert.throws(()=>w.inspectConsultation(f.control,y));assert.equal(w.inspectConsultation(f.control,x).status,'ready');
});
test('B3 attached status does not open an arbitrary context or trust supplied replacement',async t=>{
 const f=await fixture(t),{p}=await specialist(f),api=await reportApi(f),status=await recStatus(f);await api.refreshCapabilityRecommendations({repo:f.control,preparationFile:OUTPUT,preparation:p,request:f.request});
 const path=join(f.control,'references/project-state.json'),secret=join(f.control,'references/foreign.json'),state=read(path);state.context_path='references/foreign.json';json(path,state);json(secret,fullContext);
 const old=fs.openSync;let opened=0;fs.openSync=function(path,...args){if(path===secret)opened++;return old.call(this,path,...args);};syncBuiltinESMExports();
 try{assert.notEqual(status.capabilityRecommendationsStatus({repo:f.control}).status,'current');assert.notEqual(status.capabilityRecommendationsStatus({repo:f.control,context:fullContext}).status,'current');}finally{fs.openSync=old;syncBuiltinESMExports();}assert.equal(opened,0);
});
test('B3 attached design gate requires a current bound report even without a prior report pointer',async t=>{
 const f=await fixture(t);await specialist(f);const path=join(f.control,'references/project-state.json'),state=read(path);state.scope_status='defined';json(path,state);const g=await governance(f);assert.equal(g.precheck(f.control,'design').status,'blocked');
 await f.main(['capability-report','--project','fiction','--preparation-file',OUTPUT],{researchRequest:f.request});assert.equal(g.precheck(f.control,'design').status,'ready');
});
test('B3 identical new collection has separate local identity; earlier consultation cannot silently count',async t=>{
 const f=await fixture(t),{w,meta,p}=await specialist(f);const old=record(meta,'earlier');w.recordConsultation({repo:f.control,record:old});
 const first=read(join(f.control,CANON_BIND));const in2='references/current-identical-input.json',out2='references/current-identical-collected.json';json(join(f.control,in2),f.prep);await f.main(f.args.map(x=>x===INPUT?in2:x===OUTPUT?out2:x),{researchRequest:f.request});
 assert.deepEqual(read(join(f.control,out2)),p);await w.prepareSpecialist({repo:f.control,preparationFile:out2,request:f.request});const second=read(join(f.control,CANON_BIND));
 assert.match(first.collection_id,/^[a-f0-9]{32}$/);assert.match(second.collection_id,/^[a-f0-9]{32}$/);assert.notEqual(first.collection_id,second.collection_id);assert.throws(()=>w.inspectConsultation(f.control,old));assert.ok(existsSync(join(f.control,'references/domain-consultations/earlier.json')));
});
test('B2 a foreign canonical companion edit after its publication cannot report prepared',async t=>{
 const f=await fixture(t),p=await collected(f),w=await workflow(f),state=join(f.control,'references/project-state.json'),side=join(f.control,CANON_BIND);
 const rename=fs.renameSync;let changed=false;fs.renameSync=function(from,to,...args){const result=rename.call(this,from,to,...args);if(to===state&&!changed){changed=true;write(side,'foreign canonical edit');}return result;};syncBuiltinESMExports();
 try{await assert.rejects(w.prepareSpecialist({repo:f.control,preparationFile:OUTPUT,preparation:p,request:f.request}),/recuperação|vínculo|conflito/i);}finally{fs.renameSync=rename;syncBuiltinESMExports();}
 assert.equal(changed,true);assert.equal(readFileSync(side,'utf8'),'foreign canonical edit');assert.throws(()=>w.inspectSpecialist(f.control));
});
