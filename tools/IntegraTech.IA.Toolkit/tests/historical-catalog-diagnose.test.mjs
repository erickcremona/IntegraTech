import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,rmSync,existsSync,linkSync,symlinkSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {main} from '../scripts/toolkit.mjs';
import {attachProject} from '../scripts/lib/project-attachment.mjs';
import {fullContext,preparationFor} from './domain-fixture.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const write=(path,bytes)=>{mkdirSync(dirname(path),{recursive:true});writeFileSync(path,bytes);};
const json=(p,v)=>write(p,JSON.stringify(v,null,2)+'\n');
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const role=(name,skill,read_only=true)=>({name,kind:'executor',read_only,skill,description:'Local fixture role'});
const catalog=(root,name,roles)=>json(join(root,'tools',name+'.IA.Toolkit','fabrica','team','catalog.yaml'),{version:1,entrypoint:'cto',delegation_depth_max:1,specialists:roles,routes:{discovery:roles[0].name}});
const skill=(root,name,label,body)=>write(join(root,'tools',name+'.IA.Toolkit','fabrica','skills',label,'SKILL.md'),body);
const item=(name,category='skills',scope='toolkit_builtin')=>({id:name,category,name,decision:'recommend',scope,rationale:'Recomendação histórica de fixture.',context_refs:['scope'],alternatives:['Revisar antes do uso'],risks:['Não autoriza execução'],source_ids:[]});
function fixture(t){
 const base=mkdtempSync(join(tmpdir(),'catalog-history-'));t.after(()=>rmSync(base,{recursive:true,force:true}));
 const repo=join(base,'model'),source=join(base,'source');mkdirSync(repo);mkdirSync(source);
 json(join(repo,'project.json'),{schema_version:1,name:'IntegraTech',slug:'integratech',provider:'both',is_model:true});
 catalog(repo,'IntegraTech',[role('design-reviewer','integratech-design')]);skill(repo,'IntegraTech','integratech-design','canonical skill body, not a historical approval');
 json(join(source,'project.json'),{schema_version:1,name:'ExampleTech',slug:'exampletech',provider:'codex',is_model:false,adoption:{status:'adopted',context_path:'references/business-context.json'}});
 catalog(source,'ExampleTech',[role('design-reviewer','exampletech-design')]);
 skill(source,'ExampleTech','exampletech-design','historical body, distinct from canonical');
 skill(source,'ExampleTech','exampletech-contextual','historical contextual metadata only');
 write(join(source,'tools','ExampleTech.IA.Toolkit','scripts','toolkit.mjs'),'throw new Error("must never execute source code");');
 const attached=attachProject({repo,id:'example',source,name:'ExampleTech',provider:'codex',context:fullContext});
 const control=attached.control_root,prepPath=join(control,'references','historical-preparation.json');
 const prep=preparationFor();prep.capability_recommendations.items=[item('exampletech-design'),item('exampletech-contextual'),item('design-reviewer','agents')];
 for(const c of prep.capability_recommendations.categories){const its=prep.capability_recommendations.items.filter(i=>i.category===c.category);if(its.length){c.outcome='recommend';c.item_ids=its.map(i=>i.id);}}
 json(prepPath,prep);
 const sourceCat=join(source,'tools','ExampleTech.IA.Toolkit','fabrica','team','catalog.yaml'),sourceSkill=join(source,'tools','ExampleTech.IA.Toolkit','fabrica','skills','exampletech-design','SKILL.md');
 const args=['historical-catalog-diagnose','--repo',repo,'--project','example','--preparation-file','references/historical-preparation.json'];
 return {base,repo,source,control,prepPath,prep,sourceCat,sourceSkill,args};
}
function inventory(root){const rows={};function walk(dir,prefix=''){for(const entry of readdirSync(dir,{withFileTypes:true})){const p=prefix+entry.name,full=join(dir,entry.name);if(entry.isDirectory())walk(full,p+'/');else if(entry.isFile())rows[p]=hash(readFileSync(full));}}walk(root);return rows;}
const classify=(r,name)=>r.items.find(x=>x.name===name);
test('attached historical diagnostic classifies explicit declarations without granting current capability and preserves all bytes',async t=>{
 const f=fixture(t),before=inventory(f.base);const r=await main(f.args);assert.equal(r.status,'diagnosed');assert.equal(r.execution_authorized,false);assert.equal(r.business_authorized,false);assert.equal(r.network,'not_checked');
 assert.equal(r.preparation_sha256,hash(readFileSync(f.prepPath)));assert.equal(classify(r,'exampletech-design').classification,'historical_role_backed_label');assert.deepEqual(classify(r,'exampletech-design').canonical_label_candidates,['integratech-design']);assert.equal(classify(r,'exampletech-design').execution_authorized,false);
 assert.equal(classify(r,'exampletech-contextual').classification,'unresolved_project_skill');assert.equal(classify(r,'design-reviewer').classification,'stable_role_id_metadata');assert.deepEqual(inventory(f.base),before);assert.ok(!JSON.stringify(r).includes('historical body'));
});
test('explicit project selection and relative management preparation are mandatory',async t=>{
 const f=fixture(t);await assert.rejects(main(['historical-catalog-diagnose','--repo',f.repo,'--preparation-file','references/historical-preparation.json']));
 await assert.rejects(main([...f.args.slice(0,-1),f.prepPath]));await assert.rejects(main([...f.args.slice(0,-1),'../historical-preparation.json']));await assert.rejects(main([...f.args.slice(0,-1),'references/../historical-preparation.json']));
});
test('altered source binding and substituted project identity fail closed',async t=>{
 const f=fixture(t);const link=join(f.control,'project-link.json');const v=read(link);v.binding_id='a'.repeat(32);json(link,v);await assert.rejects(main(f.args));
});
test('source identity is not inferred from caller or prefix',async t=>{
 const f=fixture(t);const p=join(f.source,'project.json'),v=read(p);v.name='OtherTech';v.slug='othertech';json(p,v);await assert.rejects(main(f.args));
});
test('context mismatch is rejected without changing the historical preparation',async t=>{
 const f=fixture(t);const p=join(f.control,'references','business-context.json'),v=read(p);v.problem+=' Alterado';json(p,v);const before=inventory(f.base);await assert.rejects(main(f.args));assert.deepEqual(inventory(f.base),before);
});
test('duplicate role identifiers and malformed catalog block diagnosis',async t=>{
 const f=fixture(t),v=read(f.sourceCat);v.specialists.push(v.specialists[0]);json(f.sourceCat,v);await assert.rejects(main(f.args));
 write(f.sourceCat,'{"version":1,"specialists":[]}');await assert.rejects(main(f.args));
});
test('divergent role privilege is unresolved, never executable',async t=>{
 const f=fixture(t),v=read(f.sourceCat);v.specialists[0].read_only=false;json(f.sourceCat,v);const r=await main(f.args);assert.notEqual(classify(r,'exampletech-design').classification,'historical_role_backed_label');assert.equal(classify(r,'design-reviewer').execution_authorized,false);
});
test('historical prefix from another project is not an alias and unknown generated skills stay unresolved',async t=>{
 const f=fixture(t);f.prep.capability_recommendations.items.push(item('othertech-design'));f.prep.capability_recommendations.categories.find(x=>x.category==='skills').item_ids.push('othertech-design');json(f.prepPath,f.prep);
 const r=await main(f.args);assert.equal(classify(r,'othertech-design').classification,'unresolved_namespace');assert.equal(classify(r,'othertech-design').execution_authorized,false);
});
test('hardlinked catalog or historical skill is rejected, not read as metadata',async t=>{
 const f=fixture(t);try{linkSync(f.sourceSkill,join(f.base,'hard-alias'));}catch(e){if(['EPERM','ENOTSUP','EACCES','ENOSYS','EXDEV'].includes(e.code)){t.skip('filesystem cannot create test hardlink');return;}throw e;}
 await assert.rejects(main(f.args));assert.ok(existsSync(join(f.base,'hard-alias')));
});
test('symbolic link to catalog is rejected',async t=>{
 const f=fixture(t);const target=join(f.base,'other-catalog.json');write(target,readFileSync(f.sourceCat));rmSync(f.sourceCat);
 try{symlinkSync(target,f.sourceCat,'file');}catch(e){if(['EPERM','ENOTSUP','EACCES','ENOSYS'].includes(e.code)){t.skip('filesystem cannot create test symlink');return;}throw e;}
 await assert.rejects(main(f.args));
});
test('unknown skill or missing contextual bytes remain unresolved, not recognized by suffix',async t=>{
 const f=fixture(t);rmSync(join(f.source,'tools','ExampleTech.IA.Toolkit','fabrica','skills','exampletech-contextual','SKILL.md'));const r=await main(f.args);assert.equal(classify(r,'exampletech-contextual').classification,'unresolved_missing_skill');assert.equal(r.execution_authorized,false);
});
test('oversized preparation, malformed relationships and duplicate recommendations are rejected',async t=>{
 const f=fixture(t);const original=readFileSync(f.prepPath);write(f.prepPath,' '.repeat(129*1024));await assert.rejects(main(f.args));write(f.prepPath,original);
 f.prep.capability_recommendations.items.push(f.prep.capability_recommendations.items[0]);json(f.prepPath,f.prep);await assert.rejects(main(f.args));
});
test('duplicate escaped JSON keys in catalog or project binding block diagnosis',async t=>{
 const f=fixture(t),v=readFileSync(f.sourceCat,'utf8');write(f.sourceCat,v.replace('"version": 1','"version": 1, "\\u0076ersion": 1'));
 await assert.rejects(main(f.args));write(f.sourceCat,v);const p=join(f.control,'project-link.json'),b=readFileSync(p,'utf8');write(p,b.replace('"schema_version": 1','"schema_version": 1, "schema_version": 1'));await assert.rejects(main(f.args));
});
test('external or project recommendation names are not emitted or consulted',async t=>{
 const f=fixture(t),v=item('external-fixture','tools','project');v.name='synthetic_description_not_in_report';f.prep.capability_recommendations.items.push(v);const c=f.prep.capability_recommendations.categories.find(x=>x.category==='tools');c.outcome='recommend';c.item_ids.push(v.id);json(f.prepPath,f.prep);
 const result=await main(f.args);assert.equal(result.other_recommendations_not_assessed,1);assert.ok(!JSON.stringify(result).includes(v.name));assert.equal(result.network,'not_checked');
});
test('missing adopted identity and manager/source overlap never guess catalogue',async t=>{
 const f=fixture(t);rmSync(join(f.source,'project.json'));await assert.rejects(main(f.args));
});
test('contextually matching historical labels do not grant approval or capability readiness',async t=>{
 const f=fixture(t), r=await main(f.args);assert.equal(r.current_capability_validated,false);assert.equal(r.approval,false);assert.equal(r.gate_effect,'none');assert.equal(classify(r,'exampletech-design').byte_identical,false);
 const state=read(join(f.control,'references/project-state.json'));assert.equal(state.scope_status,'pending');assert.equal(state.plan_gate,'pending');assert.equal(state.specialist_path,null);
});
test('adoption template includes new diagnostic module and regression test',()=>{
 const manifest=JSON.parse(readFileSync(new URL('../fabrica/project-template.json',import.meta.url),'utf8'));
 assert.ok(manifest.files.includes('tools/IntegraTech.IA.Toolkit/scripts/lib/historical-catalog-diagnostic.mjs'));
 assert.ok(manifest.files.includes('tools/IntegraTech.IA.Toolkit/tests/historical-catalog-diagnose.test.mjs'));
});
test('published canonical catalogue object and project-qualified historical copy diagnose the real shape',async t=>{
 const f=fixture(t);const published=JSON.parse(readFileSync(new URL('../fabrica/team/catalog.yaml',import.meta.url),'utf8'));assert.equal(Array.isArray(published.routes),false);
 json(join(f.repo,'tools','IntegraTech.IA.Toolkit','fabrica','team','catalog.yaml'),published);
 const old={...published,specialists:published.specialists.map(x=>({...x,skill:x.skill.replace(/^integratech-/,'exampletech-')}))};
 json(f.sourceCat,old);
 skill(f.repo,'IntegraTech','integratech-planejamento','canonical content');
 skill(f.source,'ExampleTech','exampletech-planejamento','historical content');
 const x=item('exampletech-planejamento'),y=item('exampletech-contextual'),z=item('business-analyst','agents');
 f.prep.capability_recommendations.items=[x,y,z];
 for(const c of f.prep.capability_recommendations.categories)c.item_ids=f.prep.capability_recommendations.items.filter(v=>v.category===c.category).map(v=>v.id);
 json(f.prepPath,f.prep);
 const r=await main(f.args);assert.equal(classify(r,'exampletech-planejamento').classification,'historical_role_backed_label');assert.equal(classify(r,'business-analyst').classification,'stable_role_id_metadata');assert.equal(classify(r,'exampletech-contextual').classification,'unresolved_project_skill');
});
test('malformed route declarations and unknown route targets block diagnostic',async t=>{
 const f=fixture(t),v=read(f.sourceCat);v.routes={discovery:'not-a-role'};json(f.sourceCat,v);await assert.rejects(main(f.args));v.routes=[];json(f.sourceCat,v);await assert.rejects(main(f.args));
});
test('historical metadata output does not claim the selected model or self-authored link is authenticated',async t=>{
 const f=fixture(t),r=await main(f.args);
 assert.equal(r.catalog_provenance,'selected_model_metadata_only');assert.equal(r.binding_authenticity,'not_established');assert.deepEqual(classify(r,'exampletech-design').role_ids,['design-reviewer']);
});
test('only dedicated direct historical preparation filenames are read',async t=>{
 const f=fixture(t);
 for(const path of ['references/secrets/x.json','references/.env.json','references/sensitive.json','references/history/historical-x.json']){
  write(join(f.control,path),readFileSync(f.prepPath));await assert.rejects(main([...f.args.slice(0,-1),path]));
 }
});
