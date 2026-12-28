import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync,symlinkSync,linkSync,mkdirSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {main} from '../scripts/toolkit.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const raw=x=>Buffer.from(JSON.stringify(x)+'\n');
const uniq=x=>[...new Set(x)];
function setup(t,layout=[['P1',[],['A']],['P2',['P1'],['B']],['P3',['P2'],['C']],['P4',[],['D']]]){
 const repo=mkdtempSync(join(tmpdir(),'integratech-proof-'));t.after(()=>rmSync(repo,{recursive:true,force:true}));
 const ids=layout.flatMap(row=>row[2]),context='a'.repeat(64);
 const spec={schema_version:1,context_sha256:context,requirements:ids.map(id=>({id:'R'+id,description:'Fictitious requirement',scenarios:[{id:'S'+id,given:'Given',when:'When',then:'Then'}]}))};
 const task=id=>({id,requirement_ids:['R'+id],scenario_ids:['S'+id],owner:'application-engineer',read_files:[],write_files:['src/'+id+'.mjs','tests/'+id+'.test.mjs'],deliverables:['Fictitious task'],validation_commands:['not executed'],test_paths:['tests/'+id+'.test.mjs']});
 const plan={schema_version:2,context_sha256:context,objective:'Fictitious plan',scope:['proposal'],out_of_scope:['execution'],risks:['declared only'],phases:layout.map(([id,depends_on,ts])=>({id,depends_on,deliverables:['Fictitious phase'],acceptance_criteria:['Fictitious criterion'],validation_commands:['not executed'],tasks:ts.map(task)})),consultation_paths:['consultation.json'],specification_path:'spec.json',specification_sha256:sha(raw(spec)),design_path:'design.json',design_sha256:'b'.repeat(64)};
 const cap=(consumer,producer,extra={})=>({capability_id:'cap-'+consumer,kind:'logic',description:'Fictitious capability',required_mode:'fixture_logic',declared_mode:'fixture_logic',origin:{kind:'task_output',producer_task_id:producer,allowed_source_or_artifact_ref:'src/'+producer+'.mjs'},...extra});
 const declarations={schema_version:1,scope:'proposed_plan_review_only',plan_sha256:sha(raw(plan)),specification_sha256:sha(raw(spec)),bindings:ids.map(id=>({scenario_id:'S'+id,consumer_task_id:id,capabilities:[cap(id,id)]}))};
 const put=()=>{declarations.plan_sha256=sha(raw(plan));declarations.specification_sha256=sha(raw(spec));writeFileSync(join(repo,'plan.json'),raw(plan));writeFileSync(join(repo,'spec.json'),raw(spec));writeFileSync(join(repo,'decl.json'),raw(declarations));};
 const go=async(withDecl=true,extra=[])=>main(['plan-proof-review','--repo',repo,'--plan-file','plan.json','--specification-file','spec.json',...(withDecl?['--declarations-file','decl.json']:[]),...extra]);
 put();
 return {repo,plan,spec,declarations,cap,put,go};
}
const row=(result,scenario)=>result.bindings.find(x=>x.scenario_id===scenario).capabilities[0];
test('advisory report distinguishes transitive, same, future and unrelated without changing bytes',async t=>{
 const x=setup(t);
 x.declarations.bindings[0].capabilities=[x.cap('A','C')];
 x.declarations.bindings[1].capabilities=[x.cap('B','B')];
 x.declarations.bindings[2].capabilities=[x.cap('C','A')];
 x.declarations.bindings[3].capabilities=[x.cap('D','A')];
 x.put();const before=['plan.json','spec.json','decl.json'].map(f=>sha(readFileSync(join(x.repo,f))));
 const r=await x.go();
 assert.equal(r.status,'advisory_only');assert.equal(r.review_status,'findings');
 assert.equal(r.authority,'none');assert.equal(r.evidence_status,'not_verified');assert.equal(r.gate_effect,'none');
 assert.equal(row(r,'SA').precedence,'future_producer');assert.equal(row(r,'SB').precedence,'same_task_prospective_not_observed');
 assert.equal(row(r,'SC').precedence,'precedence_satisfied');assert.equal(row(r,'SD').precedence,'producer_not_reachable');
 assert.deepEqual(['plan.json','spec.json','decl.json'].map(f=>sha(readFileSync(join(x.repo,f)))),before);
 assert.equal(existsSync(join(x.repo,'references')),false);
});
test('within-phase task predecessor and last task of preceding phase are transitive',async t=>{
 const x=setup(t,[['P1',[],['A','B']],['P2',['P1'],['C']]]);
 x.declarations.bindings[1].capabilities=[x.cap('B','A')];x.declarations.bindings[2].capabilities=[x.cap('C','A')];x.put();
 const r=await x.go();assert.equal(r.review_status,'no_structural_findings');assert.equal(row(r,'SB').precedence,'precedence_satisfied');assert.equal(row(r,'SC').precedence,'precedence_satisfied');assert.equal(r.evidence_status,'not_verified');
});
test('baseline claim remains unverified and explicit surface mismatch remains advisory',async t=>{
 const x=setup(t);
 x.declarations.bindings[0].capabilities=[x.cap('A','A',{kind:'android',required_mode:'real_surface',required_surface:'android-native',declared_mode:'fixture_logic',origin:{kind:'baseline_observed',reference_digest:'c'.repeat(64),scope:'Fictitious local claim'}})];
 x.declarations.bindings[1].capabilities=[x.cap('B','B',{kind:'observer',required_mode:'real_surface',required_surface:'desktop-installed',declared_mode:'real_surface',declared_surface:'web-browser'})];
 x.put();const r=await x.go();assert.equal(row(r,'SA').precedence,'baseline_unverified');assert.equal(row(r,'SA').modality,'surface_evidence_insufficient');assert.equal(row(r,'SB').modality,'surface_evidence_insufficient');assert.equal(r.authority,'none');
 assert.equal(row(r,'SA').required_mode,'real_surface');assert.equal(row(r,'SA').declared_mode,'fixture_logic');assert.equal(row(r,'SA').required_surface,'android-native');assert.equal(row(r,'SA').declared_surface,undefined);assert.equal(row(r,'SB').required_surface,'desktop-installed');assert.equal(row(r,'SB').declared_surface,'web-browser');
});
test('legacy with no declarations remains not assessed, not blocked or approved',async t=>{
 const x=setup(t);const r=await x.go(false);
 assert.equal(r.status,'advisory_only');assert.equal(r.review_status,'not_assessed');assert.equal(r.authority,'none');assert.deepEqual(r.bindings,[]);
});
test('rejects malformed scope, digest, mapping, unknown producer, incomplete and duplicate scenario/capability',async t=>{
 const x=setup(t);
 const mutations=[
 d=>d.scope='execution',d=>d.plan_sha256='0'.repeat(64),d=>d.specification_sha256='0'.repeat(64),
 d=>d.bindings[0].scenario_id='UNKNOWN',d=>d.bindings[0].consumer_task_id='B',
 d=>d.bindings[0].capabilities[0].origin.producer_task_id='unknown',
 d=>d.bindings.pop(),d=>d.bindings.push(d.bindings[0]),
 d=>d.bindings[1].capabilities[0].capability_id=d.bindings[0].capabilities[0].capability_id,
 d=>d.bindings[0].capabilities[0].origin.allowed_source_or_artifact_ref='src/B.mjs',
 d=>d.bindings[0].capabilities[0].origin.allowed_source_or_artifact_ref='../secret.json',
 d=>d.bindings[0].capabilities[0].required_mode='real_surface',
 d=>d.bindings[0].capabilities[0].origin={kind:'baseline_observed',reference_digest:'d'.repeat(64),scope:'Fictitious',verified:true}];
 for(const mutate of mutations){let d=structuredClone(x.declarations);mutate(d);writeFileSync(join(x.repo,'decl.json'),raw(d));await assert.rejects(x.go(),/proof_review_/);}
});
test('rejects task dependency cycles, unknown phase, duplicate phases, duplicate task ids and spec substitution',async t=>{
 const x=setup(t);const initial=structuredClone(x.plan);
 for(const mutate of [
 p=>p.phases[0].depends_on=['P3'],p=>p.phases[0].depends_on=['unknown'],
 p=>p.phases[1].id=p.phases[0].id,p=>p.phases[1].tasks[0].id='A',
 p=>p.phases[1].depends_on=['P1','P1'],p=>p.specification_path='different.json'
 ]){
 Object.assign(x.plan,structuredClone(initial));mutate(x.plan);x.put();await assert.rejects(x.go(),/proof_review_/);
 }
});
test('bounded explicit input rejects path traversal and links and never reads claimed source path',async t=>{
 const x=setup(t);
 await assert.rejects(main(['plan-proof-review','--repo',x.repo,'--plan-file','../plan.json','--specification-file','spec.json']),/proof_review_/);
 await assert.rejects(main(['plan-proof-review','--repo',x.repo,'--plan-file',join(x.repo,'plan.json'),'--specification-file','spec.json']),/proof_review_/);
 const hard=join(x.repo,'hard.json');linkSync(join(x.repo,'decl.json'),hard);await assert.rejects(x.go(),/proof_review_/);rmSync(hard);
 if(process.platform!=='win32'){symlinkSync(join(x.repo,'decl.json'),join(x.repo,'decl-link.json'));await assert.rejects(main(['plan-proof-review','--repo',x.repo,'--plan-file','plan.json','--specification-file','spec.json','--declarations-file','decl-link.json']),/proof_review_/);}
 writeFileSync(join(x.repo,'decl.json'),Buffer.alloc(256*1024+1));await assert.rejects(x.go(),/proof_review_/);
});
test('rejects ambiguous JSON keys, scope duplicates and forbidden input paths',async t=>{
 const x=setup(t);
 const original=raw(x.declarations).toString();
 writeFileSync(join(x.repo,'decl.json'),original.replace('"scope":','"sc\\u006fpe":"proposed_plan_review_only","scope":'));
 await assert.rejects(x.go(),/proof_review_duplicate_binding/);
 x.put();x.plan.phases[0].tasks[0].write_files.push(x.plan.phases[0].tasks[0].write_files[0]);x.put();
 await assert.rejects(x.go(),/proof_review_duplicate_binding/);
 x.plan.phases[0].tasks[0].write_files.pop();x.plan.phases[0].tasks[0].test_paths=['different.test.mjs'];x.put();
 await assert.rejects(x.go(),/proof_review_invalid_ownership/);
 x.plan.phases[0].tasks[0].test_paths=['tests/A.test.mjs'];x.put();
 mkdirSync(join(x.repo,'secrets'));writeFileSync(join(x.repo,'secrets','decl.json'),raw(x.declarations));
 await assert.rejects(main(['plan-proof-review','--repo',x.repo,'--plan-file','plan.json','--specification-file','spec.json','--declarations-file','secrets/decl.json']),/proof_review_invalid_path/);
});
test('direct contract validation rejects mixed baseline/task origins',async t=>{
 const {validateContract}=await import('../scripts/lib/contracts.mjs');
 const x=setup(t);let d=structuredClone(x.declarations);
 d.bindings[0].capabilities[0].origin={kind:'baseline_observed',reference_digest:'e'.repeat(64),scope:'Fictitious',producer_task_id:'A',allowed_source_or_artifact_ref:'src/A.mjs'};
 assert.throws(()=>validateContract('proof-dependency-review-v1',d));
});
test('template registry includes advisory module, contract and tests',()=>{
 const {files}=JSON.parse(readFileSync(new URL('../fabrica/project-template.json',import.meta.url),'utf8'));
 for(const f of ['scripts/lib/plan-proof-review.mjs','fabrica/team/contracts/proof-dependency-review-v1.schema.json','tests/plan-proof-review.test.mjs'])
  assert.ok(files.includes('tools/IntegraTech.IA.Toolkit/'+f),f);
});
test('duplicate key scanner handles escaped quotes/backslashes and rejects after escaped text',async t=>{
 const x=setup(t);
 x.declarations.bindings[0].capabilities[0].description='A legitimate escaped quote " and backslash \\ then bracket }';
 x.put();
 assert.equal((await x.go()).review_status,'no_structural_findings');
 const original=raw(x.declarations).toString();
 const bad=original.replace('"kind":"logic"','"kind":"logic","description":"a\\"b","description":"later"');
 writeFileSync(join(x.repo,'decl.json'),bad);
 await assert.rejects(x.go(),/proof_review_duplicate_binding/);
});
