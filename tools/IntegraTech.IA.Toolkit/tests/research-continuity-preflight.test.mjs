import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,rmSync,cpSync,realpathSync,renameSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {fullContext,preparationFor,researchRequest} from './domain-fixture.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const write=(p,b)=>{mkdirSync(dirname(p),{recursive:true});writeFileSync(p,b);};
const json=(p,v)=>write(p,JSON.stringify(v,null,2)+'\n');
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const prefix='tools/IntegraTech.IA.Toolkit';
const actual=fileURLToPath(new URL('../../../',import.meta.url));
const host={kind:'persistent',custody:'private_reviewed',access:'reviewed',exclusivity:'reviewed',continuity:'reviewed',data_scope:'public_only'};
const item={id:'integratech-planejamento',category:'skills',name:'integratech-planejamento',scope:'toolkit_builtin',decision:'recommend',rationale:'Fictional plan.',context_refs:['scope'],alternatives:['Manual review'],risks:[],source_ids:[]};
function inventory(dir){const out={};function walk(p,rel){for(const e of readdirSync(p,{withFileTypes:true})){const r=rel+e.name,full=join(p,e.name);if(e.isDirectory()){out[r]='directory';walk(full,r+'/');}else if(e.isFile())out[r]=sha(readFileSync(full));}}walk(dir,'');return out;}
async function fixture(t){
 const base=mkdtempSync(join(realpathSync(tmpdir()),'research-continuity-'));t.after(()=>rmSync(base,{recursive:true,force:true}));
 const repo=join(base,'manager'),source=join(base,'source');mkdirSync(repo);mkdirSync(source);
 for(const p of ['project.json',prefix+'/scripts',prefix+'/fabrica'])cpSync(join(actual,p),join(repo,p),{recursive:true});
 const {attachProject}=await import(pathToFileURL(join(repo,prefix,'scripts/lib/project-attachment.mjs')).href);
 const lib=await import(pathToFileURL(join(repo,prefix,'scripts/lib/research-continuity-preflight.mjs')).href);
 write(join(source,'package.json'),'{"name":"fictional-source"}\n');
 const {control_root:control}=attachProject({repo,id:'fiction',source,name:'Fiction',provider:'codex',context:fullContext});
 const prepFile=join(control,'references/current-preparation.json'),prep=preparationFor();for(const source of prep.sources)delete source.receipt;
 prep.capability_recommendations.items=[item];
 for(const c of prep.capability_recommendations.categories){c.item_ids=c.category==='skills'?[item.id]:[];c.outcome=c.item_ids.length?'recommend':'none';}
 json(prepFile,prep);
 return {base,repo,source,control,lib,input:{repo,project:'fiction',preparationFile:'references/current-preparation.json',host:{...host},stage:'prepared'},prepFile,prep,attachProject};
}
function verify(f,r,status,before){assert.equal(r.status,status);for(const [k,v] of Object.entries({approval:false,business_authorized:false,execution_authorized:false,research_authorized:false,restoration_authorized:false,gate_effect:'none',network:'not_checked',binding_authenticity:'not_established'}))assert.equal(r[k],v,k);assert.ok(!JSON.stringify(r).includes(f.base));assert.deepEqual(inventory(f.base),before);}
test('same persistent management observed before pause and after resume, no authority or mutation',async t=>{
 const f=await fixture(t),before=inventory(f.base),c=f.lib.captureResearchContinuity(f.input);
 verify(f,c,'continuity_unverified',before);assert.ok(c.observation);const r=f.lib.researchContinuityPreflight({...f.input,previous:c.observation});
 verify(f,r,'same_management_ready',before);assert.equal(r.evidence,'local_structural_match_only');
});
test('disposable public-only host is consultative without management inspection',async t=>{
 const f=await fixture(t),before=inventory(f.base),r=f.lib.researchContinuityPreflight({...f.input,repo:'/unavailable',host:{kind:'disposable',data_scope:'public_only'}});
 verify(f,r,'consultative_only',before);assert.equal(r.observation,undefined);
});
test('uncertain private scope, custody, access, exclusivity or continuity prevents inspection',async t=>{
 const f=await fixture(t),before=inventory(f.base);
 for(const h of [{kind:'disposable',data_scope:'private_or_unknown'}, {...host,data_scope:'private_or_unknown'}, {...host,access:'unknown'}, {...host,custody:'unknown'}, {...host,exclusivity:'unknown'}, {...host,continuity:'unknown'}]){const r=f.lib.captureResearchContinuity({...f.input,host:h});verify(f,r,'continuity_unverified',before);assert.equal(r.observation,undefined);}
});
test('no privately retained prior observation is not evidence of continuity',async t=>{const f=await fixture(t),before=inventory(f.base);verify(f,f.lib.researchContinuityPreflight(f.input),'continuity_unverified',before);});
test('context drift invalidates continuity',async t=>{
 const f=await fixture(t),previous=f.lib.captureResearchContinuity(f.input).observation;const p=join(f.control,'references/business-context.json'),v=read(p);v.problem+=' Fictional change.';json(p,v);
 const before=inventory(f.base);verify(f,f.lib.researchContinuityPreflight({...f.input,previous}),'continuity_unverified',before);
});
test('reattachment after deletion has a new binding, never continues prior management',async t=>{
 const f=await fixture(t),previous=f.lib.captureResearchContinuity(f.input).observation;rmSync(f.control,{recursive:true,force:true});f.attachProject({repo:f.repo,id:'fiction',source:f.source,name:'Fiction',provider:'codex',context:fullContext});json(f.prepFile,f.prep);
 const before=inventory(f.base);verify(f,f.lib.researchContinuityPreflight({...f.input,previous}),'continuity_unverified',before);
});
test('source directory replacement detected even if relative files unchanged',async t=>{
 const f=await fixture(t),previous=f.lib.captureResearchContinuity(f.input).observation;renameSync(f.source,f.source+'-prior');mkdirSync(f.source);write(join(f.source,'package.json'),'{"name":"fictional-source"}\n');
 const before=inventory(f.base);verify(f,f.lib.researchContinuityPreflight({...f.input,previous}),'continuity_unverified',before);
});
test('locally coherent catalog/baseline drift does not pass previous observation',async t=>{
 const f=await fixture(t),previous=f.lib.captureResearchContinuity(f.input).observation;
 const catalog=join(f.repo,prefix,'fabrica/team/catalog.yaml'),baseline=join(f.repo,prefix,'fabrica/template-baseline.json'),v=read(catalog);v.specialists[0].description+=' Fictional change.';json(catalog,v);const b=read(baseline);b.files[prefix+'/fabrica/team/catalog.yaml']=sha(readFileSync(catalog));json(baseline,b);
 const before=inventory(f.base);verify(f,f.lib.researchContinuityPreflight({...f.input,previous}),'continuity_unverified',before);
});
test('loss with reported original snapshot requires review; without it remains unknown',async t=>{
 const f=await fixture(t),previous=f.lib.captureResearchContinuity(f.input).observation;rmSync(f.control,{recursive:true,force:true});const before=inventory(f.base);
 verify(f,f.lib.researchContinuityPreflight({...f.input,previous,originalSnapshot:'reported'}),'recovery_requires_review',before);verify(f,f.lib.researchContinuityPreflight({...f.input,previous}),'continuity_unverified',before);
});
test('orphaned companion cannot be passed off as a prepared selection',async t=>{
 const f=await fixture(t);write(f.prepFile+'.capability-binding.json','{}');const before=inventory(f.base);
 for(const stage of ['prepared','collected']){const r=f.lib.captureResearchContinuity({...f.input,stage});verify(f,r,'continuity_unverified',before);assert.equal(r.observation,undefined);}
});
test('private local reviewed scope stays within private management, no publication authority',async t=>{
 const f=await fixture(t),input={...f.input,host:{...host,data_scope:'private_local_reviewed'}},before=inventory(f.base),c=f.lib.captureResearchContinuity(input);assert.ok(c.observation);verify(f,c,'continuity_unverified',before);
 verify(f,f.lib.researchContinuityPreflight({...input,previous:c.observation}),'same_management_ready',before);
});
test('existing valid collected pair uses official checker; orphan cannot masquerade as prepared',async t=>{
 const f=await fixture(t),api=await import(pathToFileURL(join(f.repo,prefix,'scripts/lib/attached-capability-binding.mjs')).href),output='references/current-collected.json';let calls=0;
 await api.collectAttachedResearch({repo:f.repo,project:'fiction',preparationFile:f.input.preparationFile,output,request:(...args)=>{calls++;return researchRequest(...args);}});assert.equal(calls,2);
 const input={...f.input,preparationFile:output,stage:'collected'},before=inventory(f.base),c=f.lib.captureResearchContinuity(input);assert.ok(c.observation?.collection_binding_sha256);
 verify(f,f.lib.researchContinuityPreflight({...input,previous:c.observation}),'same_management_ready',before);assert.equal(calls,2);
 rmSync(join(f.control,output+'.capability-binding.json'));const orphan=inventory(f.base),r=f.lib.captureResearchContinuity({...input,stage:'prepared'});verify(f,r,'continuity_unverified',orphan);assert.equal(r.observation,undefined);
 verify(f,f.lib.researchContinuityPreflight({...input,previous:c.observation}),'continuity_unverified',orphan);assert.equal(calls,2);
});
