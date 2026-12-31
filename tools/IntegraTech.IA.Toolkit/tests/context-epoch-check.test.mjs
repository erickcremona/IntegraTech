import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,readdirSync,symlinkSync,realpathSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {fullContext} from './domain-fixture.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const write=(p,b)=>{mkdirSync(dirname(p),{recursive:true});writeFileSync(p,b);};
const json=(p,v)=>write(p,JSON.stringify(v,null,2)+'\n');
const future='references/context-proposals/proposed.json';
const canonical='references/business-context.json';
const state='references/project-state.json';
function inventory(root){const result={};function visit(dir,prefix=''){for(const e of readdirSync(dir,{withFileTypes:true})){const p=prefix+e.name,f=join(dir,e.name);if(e.isDirectory()){result[p]='dir';visit(f,p+'/');}else if(e.isFile())result[p]=hash(readFileSync(f));else result[p]='other';}}visit(root);return result;}
async function fixture(t){
 const repo=mkdtempSync(join(realpathSync(tmpdir()),'epoch-fictitious-'));t.after(()=>rmSync(repo,{recursive:true,force:true}));
 const project={schema_version:1,name:'Fiction',slug:'fiction',provider:'codex',is_model:false,adoption:{status:'adopted',context_path:canonical}};
 const projectState={schema_version:1,scope_status:'pending',plan_gate:'pending',active_phase:'discovery',execution_workflow:'sdd-v2',context_path:canonical,plan_path:null,approval_path:null,external_actions_authorized:false};
 json(join(repo,'project.json'),project);json(join(repo,state),projectState);json(join(repo,canonical),fullContext);json(join(repo,future),{...fullContext,problem:fullContext.problem+' Fictional new goal.'});
 const input={repo,proposedContextFile:future,expectedCurrentSha256:hash(readFileSync(join(repo,canonical))),expectedProposedSha256:hash(readFileSync(join(repo,future))),localReview:'exclusive_stable_reviewed'};
 const {contextEpochCheck}=await import('../scripts/lib/context-epoch-check.mjs');
 return {repo,input,project,projectState,check:x=>contextEpochCheck({...input,...x})};
}
function expect(f,patch,status){const before=inventory(f.repo),r=f.check(patch);assert.equal(r.status,status);assert.equal(r.authority,'none');assert.equal(r.gate_effect,'none');assert.equal(r.transition_authorized,false);assert.equal(r.execution_authorized,false);assert.ok(!JSON.stringify(r).includes(f.repo));assert.deepEqual(inventory(f.repo),before);return r;}
test('adopted standalone with unchanged declared hashes and no observed history: consultative only',async t=>{const f=await fixture(t),r=expect(f,{},'inputs_observed');assert.equal(r.phase_declaration,'discovery');assert.equal(r.history.total,0);assert.equal(r.quiescence,'not_proven');});
test('requires exact current and proposed hash, explicit local review and non-identical context',async t=>{const f=await fixture(t);for(const x of [{expectedCurrentSha256:'0'.repeat(64)},{expectedProposedSha256:'0'.repeat(64)},{localReview:undefined},{proposedContextFile:canonical},{proposedContextFile:'../outside.json'}])expect(f,x,'unverified');});
test('current or proposed invalid context and missing input fail closed',async t=>{const f=await fixture(t);json(join(f.repo,future),{problem:'todo'});expect(f,{expectedProposedSha256:hash(readFileSync(join(f.repo,future)))},'unverified');rmSync(join(f.repo,future));expect(f,{},'unverified');});
test('model, non-adopted, attached, link, noncanonical state rejected',async t=>{const f=await fixture(t);for(const project of [{...f.project,is_model:true},{...f.project,adoption:null},{...f.project,mode:'attached'}]){json(join(f.repo,'project.json'),project);expect(f,{},'unverified');}json(join(f.repo,'project.json'),f.project);json(join(f.repo,'project-link.json'),{});expect(f,{},'unverified');rmSync(join(f.repo,'project-link.json'));json(join(f.repo,state),{...f.projectState,context_path:future});expect(f,{},'unverified');});
test('writer, run lock, loop pending transfer and recorded active run block without mutation',async t=>{const f=await fixture(t);const paths=['.integratech/sdd-writer.json','qa-artifacts/runs/task.lock','qa-artifacts/loops/task.transition.lock','qa-artifacts/loops/task/writer-transfer-pending.json'];for(const p of paths){write(join(f.repo,p),'{}');expect(f,{},'unverified');rmSync(join(f.repo,p));}json(join(f.repo,'qa-artifacts/runs/run1/state.json'),{id:'run1',status:'running'});expect(f,{},'unverified');});
test('recorded completed, pending and incomplete metadata do not verify or promote checkpoints',async t=>{const f=await fixture(t);json(join(f.repo,'qa-artifacts/runs/run1/state.json'),{id:'run1',status:'completed'});json(join(f.repo,'qa-artifacts/loops/task1/state.json'),{id:'task1',status:'implementation_pending'});json(join(f.repo,'qa-artifacts/loops/task2/state.json'),{id:'task2',status:'ready_for_delivery'});const r=expect(f,{},'review_required');assert.equal(r.history.completed_recorded,1);assert.equal(r.history.pending_recorded,1);assert.equal(r.history.incomplete_recorded,1);assert.equal(r.history.verification,'not_performed');assert.ok(!JSON.stringify(r).includes('task1'));});
test('unknown/malformed history or symbolic-link input is unverified',async t=>{const f=await fixture(t);json(join(f.repo,'qa-artifacts/runs/run1/state.json'),{id:'run2',status:'completed'});expect(f,{},'unverified');rmSync(join(f.repo,'qa-artifacts/runs'),{recursive:true,force:true});const target=join(f.repo,'local-copy.json');write(target,readFileSync(join(f.repo,future)));rmSync(join(f.repo,future));try{symlinkSync(target,join(f.repo,future),'file');}catch(e){if(['EPERM','ENOTSUP','EACCES','ENOSYS','EXDEV'].includes(e.code)){t.skip('symlinks unavailable');return;}throw e;}expect(f,{},'unverified');});
test('approved historical plan never treated as transition-ready by metadata helper',async t=>{const f=await fixture(t);json(join(f.repo,state),{...f.projectState,plan_gate:'approved',scope_status:'defined',plan_path:'references/plan.json',approval_path:'references/approval.json',active_phase:'business'});const r=expect(f,{},'review_required');assert.equal(r.phase_declaration,'business');assert.equal(r.sdd_consistency,'not_verified');});
