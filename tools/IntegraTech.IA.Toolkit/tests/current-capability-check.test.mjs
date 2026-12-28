import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,rmSync,cpSync,realpathSync,linkSync,symlinkSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {fullContext,preparationFor} from './domain-fixture.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const write=(p,b)=>{mkdirSync(dirname(p),{recursive:true});writeFileSync(p,b);};
const json=(p,v)=>write(p,JSON.stringify(v,null,2)+'\n');
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const prefix='tools/IntegraTech.IA.Toolkit';
const actual=fileURLToPath(new URL('../../../',import.meta.url));
const item=(name,category='skills',scope='toolkit_builtin',decision='recommend')=>({id:name,category,name,scope,decision,rationale:'Local fictional plan.',context_refs:['scope'],alternatives:['Manual review'],risks:[],source_ids:[]});
const flags={approval:false,business_authorized:false,execution_authorized:false,current_capability_validated:false,gate_effect:'none'};
function setItems(f,items){f.prep.capability_recommendations.items=items;for(const c of f.prep.capability_recommendations.categories){const members=items.filter(i=>i.category===c.category);c.item_ids=members.map(i=>i.id);c.outcome=members.length?(members.every(x=>x.decision==='defer')?'defer':'recommend'):'none';}json(f.prepFile,f.prep);}
function inventory(dir){const out={};function walk(p,rel){for(const e of readdirSync(p,{withFileTypes:true})){const r=rel+e.name,full=join(p,e.name);if(e.isDirectory())walk(full,r+'/');else if(e.isFile())out[r]=hash(readFileSync(full));}}walk(dir,'');return out;}
async function fixture(t){
 const base=mkdtempSync(join(realpathSync(tmpdir()),'current-capability-'));t.after(()=>rmSync(base,{recursive:true,force:true}));
 const repo=join(base,'manager'),source=join(base,'source');mkdirSync(repo);mkdirSync(source);
 for(const p of ['project.json',prefix+'/scripts',prefix+'/fabrica'])cpSync(join(actual,p),join(repo,p),{recursive:true});
 // Model scripts import only relative modules. Actual source is not a toolkit.
 write(join(source,'package.json'),'{"name":"fictional-source"}\n');
 write(join(source,'AGENTS.md'),'Fictional source instructions only.\n');
 const entry=join(repo,prefix,'scripts/toolkit.mjs');
 const {main}=await import(pathToFileURL(entry).href);
 const {attachProject}=await import(pathToFileURL(join(repo,prefix,'scripts/lib/project-attachment.mjs')).href);
 const {control_root:control}=attachProject({repo,id:'fiction',source,name:'Fiction',provider:'codex',context:fullContext});
 const prepFile=join(control,'references/current-preparation.json'),prep=preparationFor();
 const catalog=join(repo,prefix,'fabrica/team/catalog.yaml'),skill=join(repo,prefix,'fabrica/skills/integratech-planejamento/SKILL.md');
 const args=['current-capability-check','--project','fiction','--preparation-file','references/current-preparation.json'];
 const f={base,repo,source,entry,main,control,prep,prepFile,catalog,skill,args,baseline:join(repo,prefix,'fabrica/template-baseline.json')};
 setItems(f,[item('integratech-planejamento'),item('business-analyst','agents')]);return f;
}
function noAuthority(r){for(const [k,v] of Object.entries(flags))assert.equal(r[k],v,k);}
async function blocked(f,reason){const before=inventory(f.base);const result=await f.main(f.args);assert.equal(result.status,'blocked');if(reason)assert.equal(result.reason_code,reason);noAuthority(result);assert.deepEqual(inventory(f.base),before);}
test('actual registered attached source with installed canonical catalogue: direct and CLI are read-only, offline, exact hashes, no authority',async t=>{
 const f=await fixture(t),before=inventory(f.base);
 const r=await f.main(f.args,{researchRequest:()=>{throw Error('network forbidden')}});
 assert.equal(r.status,'structural_match');noAuthority(r);assert.equal(r.preparation_origin,'not_authenticated');assert.equal(r.network,'not_checked');
 assert.equal(r.project_id,'fiction');assert.equal(r.preparation_sha256,hash(readFileSync(f.prepFile)));
 assert.equal(r.manager_identity_sha256,hash(readFileSync(join(f.repo,'project.json'))));
 assert.equal(r.context_raw_sha256,hash(readFileSync(join(f.control,'references/business-context.json'))));
 assert.equal(r.context_sha256,f.prep.context_sha256);assert.equal(r.canonical_catalog_sha256,hash(readFileSync(f.catalog)));
 assert.equal(r.source_binding_sha256,hash(readFileSync(join(f.control,'project-link.json'))));
 assert.equal(r.items.find(i=>i.name==='integratech-planejamento').skill_sha256,hash(readFileSync(f.skill)));
 assert.equal(r.items.find(i=>i.name==='business-analyst').skill_sha256,hash(readFileSync(f.skill)));
 assert.equal(r.items.find(i=>i.name==='business-analyst').read_only,true);
 assert.deepEqual(await f.main([...f.args,'--repo',f.repo]),r);
 const cli=spawnSync(process.execPath,[f.entry,...f.args],{cwd:f.source,encoding:'utf8'});
 assert.equal(cli.status,0,cli.stderr);assert.deepEqual(JSON.parse(cli.stdout),r);
 assert.deepEqual(inventory(f.base),before);assert.ok(!JSON.stringify(r).includes(f.base));
});
test('forged repo and source path never select alternative catalogue',async t=>{const f=await fixture(t);f.args.push('--repo',f.source);await blocked(f,'manager_root_mismatch');});
test('project selection never falls back from an unknown ID',async t=>{const f=await fixture(t);f.args[2]='foreign';await blocked(f);});
test('traversal/absolute/historical paths are refused',async t=>{const f=await fixture(t);for(const p of [f.prepFile,'../references/current-preparation.json','references/../references/current-preparation.json','references/historical-preparation.json','references/current-../foo.json']){f.args[4]=p;await blocked(f,'preparation_path_invalid');}});
test('link hash drift blocks without updating state',async t=>{const f=await fixture(t),p=join(f.control,'project-link.json'),v=read(p);v.binding_id='a'.repeat(32);json(p,v);await blocked(f,'attachment_invalid');});
test('foreign management identity blocks even if context agrees',async t=>{const f=await fixture(t),p=join(f.control,'project.json'),v=read(p);v.id='foreign';json(p,v);await blocked(f,'attachment_invalid');});
test('context semantic drift blocks without replacing preparation',async t=>{const f=await fixture(t),p=join(f.control,'references/business-context.json'),v=read(p);v.problem+=' mudou.';json(p,v);await blocked(f,'preparation_invalid');});
test('historical labels cannot be selected even with same role metadata',async t=>{const f=await fixture(t);setItems(f,[item('fiction-planejamento')]);await blocked(f,'canonical_recommendation_invalid');});
test('unresolved contextual project skill stays pending and no private name is displayed',async t=>{const f=await fixture(t);setItems(f,[item('integratech-planejamento'),item('private-contextual-name','skills','project','defer')]);const r=await f.main(f.args);assert.equal(r.status,'needs_review');noAuthority(r);assert.equal(r.not_assessed,1);assert.ok(!JSON.stringify(r).includes('private-contextual-name'));});
test('unresolved contextual recommendation cannot be claimed ready by making it toolkit_builtin',async t=>{const f=await fixture(t);setItems(f,[item('contextual-profile-needed')]);await blocked(f,'canonical_recommendation_invalid');});
test('canonical role metadata tamper with duplicate role IDs is blocked',async t=>{const f=await fixture(t),v=read(f.catalog);v.specialists.push(v.specialists[0]);json(f.catalog,v);await blocked(f,'catalog_invalid');});
test('canonical role with missing skill content is blocked',async t=>{const f=await fixture(t),v=read(f.catalog);v.specialists.find(x=>x.name==='business-analyst').skill='integratech-fiction-not-found';json(f.catalog,v);const baseline=read(f.baseline);baseline.files[prefix+'/fabrica/team/catalog.yaml']=hash(readFileSync(f.catalog));json(f.baseline,baseline);await blocked(f,'canonical_recommendation_invalid');});
test('duplicate equivalent JSON keys cannot hide malformed management or preparation declarations',async t=>{const f=await fixture(t);const content=readFileSync(f.prepFile,'utf8');write(f.prepFile,content.replace('"schema_version": 1','"schema_version": 2,"\\u0073chema_version":1'));await blocked(f,'preparation_invalid');});
test('hardlinked skill or symlinked preparation rejected',async t=>{const f=await fixture(t);try{linkSync(f.skill,join(f.base,'alias'));}catch(e){if(['EPERM','ENOTSUP','EACCES','ENOSYS','EXDEV'].includes(e.code)){t.skip('hardlinks unavailable');return;}throw e;}await blocked(f,'canonical_recommendation_invalid');});
test('preparation symlink is not a permitted management file',async t=>{const f=await fixture(t),target=join(f.base,'private.json');write(target,readFileSync(f.prepFile));rmSync(f.prepFile);try{symlinkSync(target,f.prepFile,'file');}catch(e){if(['EPERM','ENOTSUP','EACCES','ENOSYS'].includes(e.code)){t.skip('symlinks unavailable');return;}throw e;}await blocked(f,'preparation_invalid');});
test('canonical duplicate item with distinct IDs is blocked',async t=>{const f=await fixture(t),i=item('integratech-planejamento');setItems(f,[i,{...i,id:'alias-id'}]);await blocked(f,'canonical_recommendation_invalid');});
test('unknown external recommendation with local receipt is never presented as verified',async t=>{const f=await fixture(t);setItems(f,[{...item('external-private','tools','external_service'),source_ids:['technology']}]);const r=await f.main(f.args);assert.equal(r.status,'needs_review');noAuthority(r);assert.equal(r.not_assessed,1);assert.ok(!JSON.stringify(r).includes('external-private'));});

test('valid-looking role metadata tamper differs from local model baseline',async t=>{const f=await fixture(t),v=read(f.catalog);v.specialists.find(x=>x.name==='business-analyst').read_only=false;json(f.catalog,v);await blocked(f,'catalog_invalid');});
test('changed selected skill bytes differ from local model baseline',async t=>{const f=await fixture(t);write(f.skill,readFileSync(f.skill,'utf8')+'\nAltered fictional bytes.\n');await blocked(f,'canonical_recommendation_invalid');});
test('a newly copied manager skill is not canonical just because its path exists',async t=>{const f=await fixture(t);write(join(f.repo,prefix,'fabrica/skills/fiction-planejamento/SKILL.md'),readFileSync(f.skill));setItems(f,[item('fiction-planejamento')]);await blocked(f,'canonical_recommendation_invalid');});
test('source overlap with the executing manager cannot be accepted by recomputing binding',async t=>{const f=await fixture(t),l=join(f.control,'project-link.json'),s=join(f.control,'references/project-state.json'),link=read(l),state=read(s);link.source_root=f.repo;json(l,link);state.source_binding_sha256=hash(readFileSync(l));json(s,state);await blocked(f,'attachment_invalid');});

test('direct library and official attachedProject agree on selection binding, without any authority',async t=>{
 const f=await fixture(t),lib=join(f.repo,prefix,'scripts/lib'),before=inventory(f.base);
 const {attachedProject}=await import(pathToFileURL(join(lib,'project-attachment.mjs')).href);
 const {currentCapabilityCheck}=await import(pathToFileURL(join(lib,'current-capability-check.mjs')).href);
 const a=attachedProject({repo:f.repo,id:'fiction'});
 assert.equal(a.repo,f.control);assert.equal(a.source,f.source);
 const r=currentCapabilityCheck({repo:f.repo,project:'fiction',preparationFile:'references/current-preparation.json'});
 assert.equal(r.status,'structural_match');assert.equal(r.source_binding_sha256,a.binding_sha256);noAuthority(r);
 const bad=currentCapabilityCheck({repo:f.source,project:'fiction',preparationFile:'references/current-preparation.json'});
 assert.equal(bad.reason_code,'manager_root_mismatch');noAuthority(bad);
 assert.deepEqual(inventory(f.base),before);
});
test('manager alias symlink rejected rather than treating it as installed root',async t=>{
 const f=await fixture(t),alias=join(f.base,'manager-alias');
 try{symlinkSync(f.repo,alias,'junction');}catch(e){if(['EPERM','ENOTSUP','EACCES','ENOSYS','EXDEV'].includes(e.code)){t.skip('directory links unavailable');return;}throw e;}
 f.args.push('--repo',alias);await blocked(f,'manager_root_mismatch');
});
test('ordinary deterministic concurrent context drift after first observation blocks and preserves the other writer',async t=>{
 const f=await fixture(t),fs=(await import('node:fs')).default,{syncBuiltinESMExports}=await import('node:module');
 const original=fs.lstatSync,ctx=join(f.control,'references/business-context.json'),before=inventory(f.base);
 const next=read(ctx);next.problem+=' changed by independent fictional writer.';
 let changed=false;
 fs.lstatSync=function(path,...args){
  if(!changed&&path===f.skill){changed=true;json(ctx,next);}
  return original(path,...args);
 };
 syncBuiltinESMExports();
 let result;
 try{result=await f.main(f.args)}finally{fs.lstatSync=original;syncBuiltinESMExports();}
 assert.equal(changed,true);assert.equal(result.status,'blocked');assert.equal(result.reason_code,'snapshot_changed');noAuthority(result);
 assert.deepEqual(read(ctx),next);
 const after=inventory(f.base),key='manager/.integratech/projects/fiction/references/business-context.json';
 assert.notEqual(after[key],before[key]);delete after[key];delete before[key];assert.deepEqual(after,before);
});
test('an identically scoped copied document can match structurally but never establishes freshness or origin',async t=>{
 const f=await fixture(t),other=join(f.control,'references/current-copy.json');write(other,readFileSync(f.prepFile));f.args[4]='references/current-copy.json';
 const before=inventory(f.base),r=await f.main(f.args);assert.equal(r.status,'structural_match');assert.equal(r.preparation_origin,'not_authenticated');assert.equal(r.binding_authenticity,'not_established');noAuthority(r);assert.deepEqual(inventory(f.base),before);
});
