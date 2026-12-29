import {initializeRelease,checkRelease,deployRelease,recordReleaseValidation,postReleaseCriteria,releaseCriteria,releaseEvidenceBinding} from '../scripts/lib/release-workflow.mjs';
import {runCoherenceChecks,completeCoherence,repositorySnapshot} from '../scripts/lib/domain-workflow.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, cpSync, realpathSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import { specialistFiles } from '../scripts/lib/domain-specialist.mjs';
import { fullContext, preparationFor, researchRequest } from './domain-fixture.mjs';
import { fingerprint, inventory } from '../scripts/lib/candidate.mjs';
import { precheck } from '../scripts/lib/governance.mjs';
import { prepareActionPlan, sddDelegation, assertSDDTask, sddStatus, sddResumeDiagnosis } from '../scripts/lib/sdd-workflow.mjs';
import { completeSDDTask } from '../scripts/lib/sdd-completion.mjs';
import { startTask, advanceTask } from '../scripts/lib/task-loop.mjs';
import { acceptCandidate, validateCandidate, reviewCandidate, engineeringStatus } from '../scripts/lib/engineering-loop.mjs';
import { main } from '../scripts/toolkit.mjs';

// These fixtures exercise production gates with synthetic user approvals and research
// receipts. Injected validator/reviewer responses simulate observed isolated execution;
// they establish state-machine behavior, not a live runtime or external model review.
const fixturePrefix='tools/IntegraTech.IA.Toolkit',fixtureModel=fileURLToPath(new URL('../../../',import.meta.url));
const localApis={prepareActionPlan,sddDelegation,assertSDDTask,sddStatus,sddResumeDiagnosis,completeSDDTask,startTask,advanceTask,acceptCandidate,validateCandidate,reviewCandidate,engineeringStatus,runCoherenceChecks,completeCoherence,repositorySnapshot,initializeRelease,checkRelease,deployRelease,recordReleaseValidation,postReleaseCriteria,releaseCriteria,releaseEvidenceBinding,precheck,main};
async function loadManagerApis(manager){
 const names=['project-attachment','domain-workflow','capability-report','sdd-workflow','sdd-completion','task-loop','engineering-loop','release-workflow','governance','candidate','traceability-sync'];
 const apis=await Promise.all(names.map(name=>import(pathToFileURL(join(manager,fixturePrefix,'scripts/lib',name+'.mjs')).href)));
 const {main}=await import(pathToFileURL(join(manager,fixturePrefix,'scripts/toolkit.mjs')).href);
 return Object.assign({},...apis,{main});
}
function fixture(t) {
 const repo=mkdtempSync(join(realpathSync(tmpdir()),'sdd-workflow-'));t.after(()=>rmSync(repo,{recursive:true,force:true}));const source=repo,external=false,api=localApis;
 const disk=path=>join(repo,path);
 const save=(path,data)=>{const text=typeof data==='string'?data:JSON.stringify(data);mkdirSync(dirname(disk(path)),{recursive:true});writeFileSync(disk(path),text);return fingerprint(text);};
 const state={execution_workflow:'sdd-v2',scope_status:'defined',plan_gate:'approved',context_path:'references/business-context.json',plan_path:'references/business-plan.json',approval_path:'references/approval.json',specialist_path:'references/domain-specialist.json'};
 const contextHash=save(state.context_path,fullContext);
 save('project.json',{name:'Atendimento',provider:'both',presentation:'worker',is_model:false});
 const specialist=specialistFiles({name:'Atendimento',provider:'both',context:fullContext,preparation:preparationFor(fullContext)});
 for(const [path,text]of specialist)save(path,text);
 const meta=JSON.parse(specialist.get(state.specialist_path));
 const consultation_paths=['register','list'].map(id=>{const path='references/domain-consultations/'+id+'.json';save(path,consultation(meta,id));return path;});
 return finishFixture({repo,source,disk,state,contextHash,consultation_paths,save,external,api});
}
const consultation=(meta,id)=>({schema_version:1,feature_id:id,context_sha256:meta.context_sha256,preparation_sha256:meta.preparation_sha256,skill_sha256:meta.skill_sha256,findings:['Requests require an assigned owner'],domain_impacts:['Validate ownership on registration and listing']});
async function attachedFixture(t,sourceOverride){
 const home=mkdtempSync(join(realpathSync(tmpdir()),'sdd-attached-'));t.after(()=>rmSync(home,{recursive:true,force:true}));const manager=join(home,'manager'),source=sourceOverride??join(home,'legacy');mkdirSync(manager);if(!sourceOverride)mkdirSync(source);
 for(const p of ['project.json',fixturePrefix+'/scripts',fixturePrefix+'/fabrica'])cpSync(join(fixtureModel,p),join(manager,p),{recursive:true});
 const api=await loadManagerApis(manager),external=true;
 const {control_root:repo}=api.attachProject({repo:manager,id:'legacy',source,name:'Atendimento',provider:'both',context:fullContext});
 const disk=path=>join(path.startsWith('src/')?source:repo,path),save=(path,data)=>{const text=typeof data==='string'?data:JSON.stringify(data);mkdirSync(dirname(disk(path)),{recursive:true});writeFileSync(disk(path),text);return fingerprint(text);};
 const prep=preparationFor(fullContext);for(const row of prep.sources)delete row.receipt;
 const input='references/current-sdd-input.json',output='references/current-sdd-collected.json';save(input,prep);
 assert.equal((await api.main(['research-collect','--project','legacy','--preparation-file',input,'--output',output],{researchRequest})).status,'collected');
 assert.equal((await api.main(['specialist-prepare','--project','legacy','--preparation-file',output],{researchRequest})).status,'prepared');
 assert.equal((await api.main(['capability-report','--project','legacy','--preparation-file',output],{researchRequest})).status,'refreshed');
 const linkedState=JSON.parse(readFileSync(join(repo,'references/project-state.json'),'utf8'));
 const state={...linkedState,execution_workflow:'sdd-v2',scope_status:'defined',plan_gate:'approved',plan_path:'references/business-plan.json',approval_path:'references/approval.json'};
 const contextHash=fingerprint(readFileSync(join(repo,state.context_path))),meta=api.inspectSpecialist(repo);
 const consultation_paths=['register','list'].map(id=>api.recordConsultation({repo,record:consultation(meta,id)}).path);
 return {...finishFixture({repo,source,disk,state,contextHash,consultation_paths,save,external,api,seedSource:!sourceOverride}),manager};
}
function finishFixture({repo,source,disk,state,contextHash,consultation_paths,save,external,api,seedSource=true}){
  const specification = { schema_version: 1, context_sha256: contextHash, requirements: [
    { id: 'req-register', description: 'Register a request with an owner', scenarios: [{ id: 'scenario-register', given: 'A valid request and owner', when: 'Registration is requested', then: 'The request and owner are stored' }] },
    { id: 'req-list', description: 'List requests and their owners', scenarios: [{ id: 'scenario-list', given: 'A registered request', when: 'The operator requests the list', then: 'The request and owner are shown' }] }
  ] };
  const specificationHash = save('references/functional-spec.json', specification);
  const design = { schema_version: 1, context_sha256: contextHash, specification_sha256: specificationHash, architecture: ['Use the existing application service'], decisions: ['Preserve owner association'], validation_strategy: ['Exercise registration and listing in isolated Node tests'] };
  const designHash = save('references/technical-design.json', design);
  const task = (id, suffix) => ({ id, requirement_ids: [`req-${suffix}`], scenario_ids: [`scenario-${suffix}`], owner: 'application-engineer', read_files: ['src'], write_files: ['src'], deliverables: [`Implement ${suffix} use case`], validation_commands: ['node --test src/request.test.mjs'], test_paths: ['src/request.test.mjs'], experience_impact:{classification:'not_applicable',rationale:'Fluxo de manutenção sem alteração de experiência de usuário.'} });
  const phase = (id, tasks, depends_on) => ({ id, deliverables: [`Working ${id} flow`], acceptance_criteria: ['The linked scenario passes with an assigned owner'], validation_commands: ['node --test src/request.test.mjs'], depends_on, tasks });
  const plan = { ...(external?{source_binding_sha256:state.source_binding_sha256}:{}), schema_version: 2, context_sha256: contextHash, objective: 'Track requests and their owners', scope: ['Registration and listing'], out_of_scope: [], risks: [], consultation_paths, specification_path: 'references/functional-spec.json', specification_sha256: specificationHash, design_path: 'references/technical-design.json', design_sha256: designHash, phases: [phase('register', [task('register-task', 'register')], []), phase('list', [task('list-task', 'list')], ['register'])] };
  const approval = { schema_version: 1, decision: 'approved', context_sha256: contextHash, plan_sha256: save(state.plan_path, plan), approved_by: 'Synthetic product owner', approved_at: '2026-11-11T12:00:00Z', source_reference: 'references/approval-source.md' };
  save(approval.source_reference, 'Synthetic fixture approval: the product owner approves both described phases.');
  save(state.approval_path, approval); save('references/project-state.json', state);
  if(seedSource){save('src/request.mjs', 'export const value = 1;\n');
  save('src/request.test.mjs', "import test from 'node:test'; import assert from 'node:assert/strict'; import { value } from './request.mjs'; test('request retains owner', () => assert.ok(value > 0));\n");}
  return { repo, source, disk, state, plan, approval, specification, save, external, api };
}

// Only I/O observations are simulated; all state transitions, bindings and digests run.
async function simulateValidationAndReviews(f, state, attestTests = true) {
  const {validateCandidate,reviewCandidate}=f.api;
  const id = state.id;
  const frozenTest = readFileSync(f.disk('src/request.test.mjs'), 'utf8');
  let validationCalls = 0;
  state = await validateCandidate({ repo: f.repo, id, expectedRevision: state.revision, validator: async ({ repo, oracles, files, requestedTests }) => {
    assert.equal(repo,f.source);
    validationCalls++;
    assert.deepEqual(requestedTests, ['src/request.test.mjs']);
    assert.equal(readFileSync(join(oracles.root, 'src/request.test.mjs'), 'utf8'), frozenTest);
    assert.equal(oracles.files['src/request.test.mjs'], fingerprint(frozenTest));
    assert.equal(files['src/request.mjs'], fingerprint(readFileSync(f.disk('src/request.mjs'))));
    return { status: 'passed', isolation: 'unverified', execution_mode: 'host_controlled', checks: ['inventory', 'frozen_oracles', 'host_controls', 'node-tests-v1'].map(id => ({ id, code: 0 })), test_files: attestTests ? [{ path: 'src/request.test.mjs', sha256: fingerprint(frozenTest) }] : [], environment: { platform: 'synthetic-test', runtime: 'simulated-node' } };
  } });
  assert.equal(state.status, 'review_pending');
  const reviewedTypes = [];
  state = await reviewCandidate({ repo: f.repo, id, expectedRevision: state.revision, dispatcher: async ({ task, files, candidate }) => {
    const type = task.assigned_agent === 'code-reviewer' ? 'code' : 'security';
    reviewedTypes.push(type);
    const path = `qa-artifacts/${task.task_id}.json`;
    f.save(path, { schema_version: 1, task_id: task.task_id, review_type: type, verdict: 'approved', findings: [], residual_risk: '' });
    return { status: 'completed', verdict: 'approved', output: join(f.repo, path), run_id: task.task_id, candidate_sha256: candidate.sha256, package_sha256: fingerprint(files.map(path => ({ path, content: candidate.removed.includes(path) ? null : readFileSync(f.disk(path), 'utf8') }))) };
  } });
  assert.equal(validationCalls, 1);
  assert.deepEqual(reviewedTypes, ['code', 'security']);
  assert.equal(state.status, 'ready_for_delivery');
  return state;
}

test('SDD approved plan supports dry run, immutable materialization, and idempotent preparation', t => {
  const f = fixture(t);
  assert.equal(precheck(f.repo, 'business').status, 'ready');
  const preview = prepareActionPlan({ repo: f.repo, dryRun: true });
  assert.equal(preview.status, 'planned');
  assert.equal(existsSync(join(f.repo, preview.path)), false);
  assert.deepEqual(preview.tasks.map(task => task.id), ['register-task', 'list-task']);
  const prepared = prepareActionPlan(f);
  assert.equal(prepared.status, 'prepared');
  const bytes = readFileSync(join(f.repo, prepared.path), 'utf8');
  const artifact = JSON.parse(bytes);
  assert.equal(artifact.plan_sha256, f.approval.plan_sha256);
  assert.equal(artifact.approval_sha256, fingerprint(readFileSync(join(f.repo, f.state.approval_path))));
  assert.equal(artifact.specification_sha256, f.plan.specification_sha256);
  assert.equal(artifact.design_sha256, f.plan.design_sha256);
  assert.deepEqual(artifact.tasks[1].depends_on, ['register-task']);
  assert.equal(prepareActionPlan(f).status, 'unchanged');
  assert.equal(readFileSync(join(f.repo, prepared.path), 'utf8'), bytes);
});

test('SDD new approval for the same plan creates a distinct immutable execution epoch', t => {
  const f = fixture(t); const first = prepareActionPlan(f);
  const bytes = readFileSync(join(f.repo, first.path), 'utf8');
  const oldTask = sddDelegation({ repo: f.repo, id: 'register-task' });
  f.approval.approved_at = '2026-11-11T13:00:00Z';
  f.save(f.state.approval_path, f.approval);
  const second = prepareActionPlan(f);
  assert.equal(second.status, 'prepared');
  assert.notEqual(second.path, first.path);
  assert.notEqual(sddDelegation({ repo: f.repo, id: 'register-task' }).task_id, oldTask.task_id);
  assert.equal(readFileSync(join(f.repo, first.path), 'utf8'), bytes);
});

test('SDD rejects changes to a materialized action plan and preserves its bytes', t => {
  const f = fixture(t); const result = prepareActionPlan(f);
  const altered = JSON.parse(readFileSync(join(f.repo, result.path), 'utf8'));
  altered.tasks[0].owner = 'platform-engineer';
  f.save(result.path, altered);
  assert.throws(() => prepareActionPlan(f), /diverge/);
  assert.throws(() => sddDelegation({ repo: f.repo, id: 'register-task' }), /alterado|obsoleto/);
  assert.equal(JSON.parse(readFileSync(join(f.repo, result.path))).tasks[0].owner, 'platform-engineer');
});

test('SDD delegation binds exact task, approved ownership, owner, evidence, and plan digest', t => {
  const f = fixture(t); prepareActionPlan(f);
  const delegation = sddDelegation({ repo: f.repo, id: 'register-task' });
  assert.equal(delegation.sdd.task_id, 'register-task');
  assert.equal(delegation.sdd.plan_sha256, f.approval.plan_sha256);
  assert.equal(delegation.assigned_agent, 'application-engineer');
  assert.deepEqual(delegation.file_ownership, { read: ['src'], write: ['src'] });
  assert.deepEqual(delegation.evidence_required, ['src/request.test.mjs']);
  assert.doesNotThrow(() => assertSDDTask({ repo: f.repo, delegation, phase: 'business' }));
  assert.deepEqual(sddDelegation({ repo: f.repo, id: 'register-task' }), delegation);
  for (const change of [d => { d.assigned_agent = 'platform-engineer'; }, d => { d.file_ownership.write = ['references']; }, d => { d.validation_commands = ['skip']; }, d => { delete d.sdd; }, d => { d.sdd.plan_sha256 = 'a'.repeat(64); }]) {
    const changed = structuredClone(delegation); change(changed);
    assert.throws(() => assertSDDTask({ repo: f.repo, delegation: changed, phase: 'business' }));
  }
  assert.throws(() => sddDelegation({ repo: f.repo, id: 'unapproved-task' }), /ausente/);
});

test('SDD dependencies block the second phase before a verified checkpoint exists', t => {
  const f = fixture(t); prepareActionPlan(f);
  const status = sddStatus(f);
  assert.deepEqual(status.ready, ['register-task']);
  assert.deepEqual(status.completed, []);
  assert.deepEqual(status.phases, [{ id: 'register', completed: false }, { id: 'list', completed: false }]);
  const delegation = sddDelegation({ repo: f.repo, id: 'list-task' });
  assert.throws(() => assertSDDTask({ repo: f.repo, delegation, phase: 'business' }));
  assert.throws(() => startTask({ repo: f.repo, delegation, phase: 'business', provider: 'codex' }));
});

test('SDD status derives current phase and implementation readiness without rewriting project history',t=>{
 const f=fixture(t);prepareActionPlan(f);
 f.state.active_phase='design';f.state.business_implementation='blocked_until_scope_and_plan';f.save('references/project-state.json',f.state);
 const status=sddStatus(f);
 assert.deepEqual(status.project_progress,{schema_version:2,source:'references/project-state.json + approved SDD plan/checkpoints',scope_status:'defined',plan_gate:'approved',active_phase:'register',business_implementation:'graph_ready',graph_readiness:'ready',plan_binding:'checked_active_approved_action_plan',candidate_plan_status:'not_assessed',architecture:{status:'assessment_required',validation_status:'not_run',baseline_status:'not_applicable'},execution_authorized:false,limits:'Grafo pronto ou checkpoints completos não autorizam iniciar, retomar ou entregar. Confira a arquitetura, o baseline e os gates de execução da tarefa.'});
 const stored=JSON.parse(readFileSync(join(f.repo,'references/project-state.json'),'utf8'));
 assert.equal(stored.active_phase,'design');assert.equal(stored.business_implementation,'blocked_until_scope_and_plan');
});

test('SDD completion rejects a generic run and an exact but unobserved task run', t => {
  const f = fixture(t); prepareActionPlan(f);
  assert.throws(() => completeSDDTask({ repo: f.repo, id: 'register-task', runId: 'generic-run' }), /corresponde/);
  const delegation = sddDelegation({ repo: f.repo, id: 'register-task' });
  startTask({ repo: f.repo, delegation, phase: 'business', provider: 'codex' });
  assert.throws(() => completeSDDTask({ repo: f.repo, id: 'register-task', runId: delegation.task_id }), /observada/);
  assert.deepEqual(sddStatus(f).completed, []);
});

for (const artifact of ['specification', 'plan']) test(`SDD ${artifact} edits invalidate approval, delegation, status, and new action plans`, t => {
  const f = fixture(t); prepareActionPlan(f);
  const path = artifact === 'specification' ? f.plan.specification_path : f.state.plan_path;
  const changed = artifact === 'specification' ? { ...f.specification, requirements: [] } : { ...f.plan, objective: 'Changed after approval' };
  f.save(path, changed);
  assert.equal(precheck(f.repo, 'business').status, 'blocked');
  assert.throws(() => prepareActionPlan(f));
  assert.throws(() => sddDelegation({ repo: f.repo, id: 'register-task' }));
  assert.throws(() => sddStatus(f));
});

test('SDD reports legacy plans as requiring migration without claiming SDD approval', t => {
  const f = fixture(t);
  f.state.execution_workflow = 'legacy-v1';
  const { specification_path, specification_sha256, design_path, design_sha256, ...legacy } = f.plan;
  legacy.schema_version = 1;
  legacy.phases = legacy.phases.map(({ depends_on, tasks, ...phase }) => phase);
  f.save(f.state.plan_path, legacy); f.save('references/project-state.json', f.state);
  assert.deepEqual(sddStatus(f), { status: 'migration_required', workflow: 'legacy-v1', sdd: false });
  assert.throws(() => prepareActionPlan(f));
});

test('SDD CLI exposes plan preview, task bindings, phase readiness, and blocked unobserved completion', async t => {
  const f = fixture(t);
  const preview = await main(['sdd-plan', '--repo', f.repo, '--dry-run']);
  assert.equal(preview.status, 'planned');
  assert.equal(existsSync(join(f.repo, preview.path)), false);
  assert.equal((await main(['sdd-plan', '--repo', f.repo])).status, 'prepared');
  assert.equal((await main(['sdd-plan', '--repo', f.repo])).status, 'unchanged');
  const delegation = await main(['sdd-task', '--repo', f.repo, '--id', 'register-task']);
  assert.deepEqual(delegation, sddDelegation({ repo: f.repo, id: 'register-task' }));
  assert.deepEqual((await main(['sdd-status', '--repo', f.repo])).ready, ['register-task']);
  await assert.rejects(main(['sdd-complete', '--repo', f.repo, '--id', 'register-task', '--run-id', 'generic-run']));
  await assert.rejects(main(['sdd-complete', '--repo', f.repo, '--id', 'register-task', '--run-id', delegation.task_id, '--passed']));
});

test('SDD resumes the original workspace after preparing a separate plan, but rejects mixed inventories', async t => {
  const a = fixture(t);
  const planA = prepareActionPlan(a);
  const delegation = sddDelegation({ repo: a.repo, id: 'register-task' });
  const id = delegation.task_id;
  startTask({ repo: a.repo, delegation, phase: 'business', provider: 'codex' });
  let state = advanceTask({ repo: a.repo, id, expectedRevision: 1, event: { type: 'gate_checked' } });
  state = advanceTask({ repo: a.repo, id, expectedRevision: state.revision, event: { type: 'gate_checked' } });
  a.save('src/request.mjs', 'export const value = 2;\n');
  state = acceptCandidate({ repo: a.repo, id, expectedRevision: state.revision, profile: 'node-tests-v1' });
  state = await simulateValidationAndReviews(a, state);
  const checkpoint = completeSDDTask({ repo: a.repo, id: 'register-task', runId: id });
  const tracked = [planA.path, checkpoint.receipt, `qa-artifacts/loops/${id}/state.json`];
  const before = tracked.map(path => readFileSync(a.disk(path)));
  assert.equal(state.attempts, 1);

  const b = fixture(t);
  const planPath = 'references/plan-b.json';
  const approvalPath = 'references/approval-b.json';
  const planHash = b.save(planPath, { ...b.plan, objective: 'Plan B explores an alternative scope' });
  b.save(approvalPath, { ...b.approval, plan_sha256: planHash });
  b.save('references/project-state.json', { ...b.state, plan_path: planPath, approval_path: approvalPath });
  const planB = prepareActionPlan(b);
  assert.notEqual(planA.path, planB.path);
  assert.deepEqual(sddStatus(b).completed, []);

  // Work in B does not count as changes in A, and A can proceed without replaying its review.
  assert.equal(engineeringStatus({ repo: a.repo, id }).delivery_valid, true);
  assert.deepEqual(sddStatus(a).ready, ['list-task']);
  assert.equal(completeSDDTask({ repo: a.repo, id: 'register-task', runId: id }).status, 'unchanged');
  assert.deepEqual(tracked.map(path => readFileSync(a.disk(path))), before);

  // A manual switch that leaves B's files in A must still fail closed.
  for (const path of [planPath, approvalPath, planB.path]) a.save(path, readFileSync(b.disk(path), 'utf8'));
  assert.throws(() => sddStatus(a), /checkpoint SDD histórico/);
  assert.deepEqual(tracked.map(path => readFileSync(a.disk(path))), before);
  for (const path of [planPath, approvalPath, planB.path]) rmSync(a.disk(path));
  assert.deepEqual(sddStatus(a).ready, ['list-task']);
  a.save('src/request.test.mjs', readFileSync(a.disk('src/request.test.mjs'), 'utf8') + '// unreviewed edit\n');
  assert.throws(() => sddStatus(a), /checkpoint SDD histórico/);
  assert.deepEqual(tracked.map(path => readFileSync(a.disk(path))), before);
});

for (const external of [false,true]) for (const attestTests of [false, true]) test((external?'EXTERNAL SOURCE: ':'')+(attestTests
  ? 'SDD genuine engine transitions with simulated isolated checks and reviews unlock the next phase'
  : 'SDD passing engine validation and reviews still require observed execution of intended tests'), async t => {
  const f=external?await attachedFixture(t):fixture(t);
  const {prepareActionPlan,sddDelegation,assertSDDTask,sddStatus,sddResumeDiagnosis,completeSDDTask,startTask,advanceTask,acceptCandidate,engineeringStatus,runCoherenceChecks,completeCoherence,repositorySnapshot,initializeRelease,checkRelease,deployRelease,recordReleaseValidation,postReleaseCriteria,releaseCriteria,releaseEvidenceBinding}=f.api;
  prepareActionPlan(f);
  const delegation = sddDelegation({ repo: f.repo, id: 'register-task' });
  const id = delegation.task_id;
  startTask({ repo: f.repo, delegation, phase: 'business', provider: 'codex' });
  let state = advanceTask({ repo: f.repo, id, expectedRevision: 1, event: { type: 'gate_checked' } });
  state = advanceTask({ repo: f.repo, id, expectedRevision: state.revision, event: { type: 'gate_checked' } });
  assert.equal(state.status, 'implementation_pending');
  f.save('src/request.mjs', 'export const value = 2;\n');
  state = acceptCandidate({ repo: f.repo, id, expectedRevision: state.revision, profile: 'node-tests-v1' });
  state = await simulateValidationAndReviews(f, state, attestTests);
  assert.equal(engineeringStatus({ repo: f.repo, id }).delivery_valid, true);
  if (!attestTests) {
    assert.throws(() => completeSDDTask({ repo: f.repo, id: 'register-task', runId: id }), /execução observada/);
    assert.deepEqual(sddStatus(f).ready, ['register-task']);
    assert.deepEqual(sddStatus(f).completed, []);
    return;
  }
  const completed = completeSDDTask({ repo: f.repo, id: 'register-task', runId: id });
  assert.equal(completed.status, 'completed');
  assert.equal(completeSDDTask({ repo: f.repo, id: 'register-task', runId: id }).status, 'unchanged');
  const status = sddStatus(f);
  assert.deepEqual(status.completed, ['register-task']);
  assert.deepEqual(status.ready, ['list-task']);
  assert.deepEqual(status.phases, [{ id: 'register', completed: true }, { id: 'list', completed: false }]);
  const nextDelegation = sddDelegation({ repo: f.repo, id: 'list-task' });
  assert.doesNotThrow(() => assertSDDTask({ repo: f.repo, delegation: nextDelegation, phase: 'business' }));
  if(!external){
    const before=readFileSync(f.disk(completed.receipt));
    const local=sddResumeDiagnosis({repo:f.repo});
    assert.equal(local.status,'matches_checkpoint');
    assert.equal(local.checkpoints_verified,1);
    f.save('tools/Example.IA.Toolkit/scripts/private-secret-name.mjs','// unrelated toolkit change');
    const divergent=sddResumeDiagnosis({repo:f.repo});
    assert.equal(divergent.status,'reconciliation_required');
    assert.equal(divergent.areas.toolkit,1);
    assert.notEqual(divergent.current_sha256,divergent.reference_sha256);
    assert.ok(!JSON.stringify(divergent).includes('private-secret-name'));
    assert.throws(()=>sddStatus(f),/checkpoint SDD histórico/);
    const {productStatus}=await import('../scripts/lib/product-status.mjs');
    const report=await productStatus({repo:f.repo});
    assert.equal(report.resume.status,'reconciliation_required');
    assert.ok(report.blockers.some(item=>item.id==='candidate_divergence'));
    assert.deepEqual(readFileSync(f.disk(completed.receipt)),before);
    rmSync(f.disk('tools/Example.IA.Toolkit'),{recursive:true});
  }
  // Historical evidence cannot validate new bytes before an authorized task starts.
  for (const path of ['src/request.mjs', 'src/request.test.mjs']) {
    const bytes = readFileSync(f.disk(path), 'utf8');
    f.save(path, bytes + '// unobserved edit\n');
    assert.throws(() => sddStatus(f), /checkpoint SDD histórico/);
    assert.throws(() => completeSDDTask({ repo: f.repo, id: 'register-task', runId: id }), /checkpoint SDD histórico/);
    assert.throws(() => startTask({ repo: f.repo, delegation: nextDelegation, phase: 'business', provider: 'codex' }), /checkpoint SDD histórico/);
    f.save(path, bytes);
  }
  assert.equal(startTask({ repo: f.repo, delegation: nextDelegation, phase: 'business', provider: 'codex' }).status, 'awaiting_gate');
  let nextState = advanceTask({ repo: f.repo, id: nextDelegation.task_id, expectedRevision: 1, event: { type: 'gate_checked' } });
  nextState = advanceTask({ repo: f.repo, id: nextDelegation.task_id, expectedRevision: nextState.revision, event: { type: 'gate_checked' } });
  assert.equal(nextState.status, 'implementation_pending');
  // A task started on the verified frontier may evolve its approved files.
  f.save('src/request.mjs', 'export const value = 3;\n');
  assert.doesNotThrow(() => sddStatus(f));
  assert.doesNotThrow(() => assertSDDTask({ repo: f.repo, delegation: nextDelegation, phase: 'business' }));
  const receiptBytes = readFileSync(join(f.repo, completed.receipt), 'utf8');
  const receipt = JSON.parse(receiptBytes);
  f.save(completed.receipt, { ...receipt, candidate_sha256: fingerprint(inventory(f.repo)), completed_at: '2099-01-01T00:00:00Z' });
  assert.throws(() => sddStatus(f), /candidato de checkpoint/);
  f.save(completed.receipt, receiptBytes);
  assert.equal(fingerprint(nextState.baseline_files), receipt.candidate_sha256);
  nextState = acceptCandidate({ repo: f.repo, id: nextDelegation.task_id, expectedRevision: nextState.revision, profile: 'node-tests-v1' });
  nextState = await simulateValidationAndReviews(f, nextState);
  assert.notEqual(nextState.engineering.candidate_sha256, receipt.candidate_sha256);
  const secondCompleted = completeSDDTask({ repo: f.repo, id: 'list-task', runId: nextDelegation.task_id });
  assert.equal(secondCompleted.status, 'completed');
  const finalStatus = sddStatus(f);
  assert.equal(finalStatus.status, 'completed');
  if(external){assert.equal(existsSync(join(f.source,'references')),false);assert.equal(existsSync(join(f.source,'qa-artifacts')),false);assert.equal(runCoherenceChecks({repo:f.repo,execute:()=>{throw new Error('must never run stock commands in legacy');}}).status,'ready');}
  if(external){
    const meta=JSON.parse(readFileSync(join(f.repo,f.state.specialist_path),'utf8'));
    completeCoherence({repo:f.repo,report:{schema_version:1,context_sha256:meta.context_sha256,preparation_sha256:meta.preparation_sha256,skill_sha256:meta.skill_sha256,snapshot_sha256:repositorySnapshot(f.repo),assessments:['structure','code','tests','dependencies','configuration','documentation','skills','context'].map(area=>({area,status:'passed',conclusion:'Synthetic regression fixture'})),changes:[],pending:[]}});
    assert.equal(engineeringStatus({repo:f.repo,id:nextDelegation.task_id}).delivery_valid,true);
    assert.equal(runCoherenceChecks({repo:f.repo}).status,'ready');
    const stateBytes=readFileSync(join(f.repo,'references/project-state.json'),'utf8');
    f.save('references/project-state.json',{...JSON.parse(stateBytes),scope_status:'pending'});
    assert.equal(engineeringStatus({repo:f.repo,id:nextDelegation.task_id}).delivery_valid,false);
    f.save('references/project-state.json',stateBytes);
  }
  // Actual readiness gates and local distribution; human/runtime observations remain synthetic.
  const releaseId='candidate';const draft=initializeRelease({repo:f.repo,id:releaseId});
  const plan=JSON.parse(readFileSync(join(f.repo,draft.path),'utf8'));
  const destinationRoot=mkdtempSync(join(tmpdir(),'release-destination-'));t.after(()=>rmSync(destinationRoot,{recursive:true,force:true}));
  const destination=join(destinationRoot,'product.zip');
  const evidencePath='qa-artifacts/release-evidence.md';const evidence='Synthetic operator inspection: acceptance, build provenance and operational recovery verified for this fixture.';
  f.save(evidencePath,evidence);f.save('qa-artifacts/product.zip','synthetic artifact bytes');
  const attestation={status:'passed',verified_by:'Synthetic fixture owner',verified_at:new Date().toISOString(),statement:'Synthetic evidence for the exact release and environment',evidence_path:evidencePath,evidence_sha256:fingerprint(evidence)};
  plan.run_id=nextDelegation.task_id;plan.artifact={path:'qa-artifacts/product.zip',sha256:fingerprint('synthetic artifact bytes')};
  plan.target={kind:'local-artifact',environment:'staging',destination:destinationRoot+'/./product.zip',rationale:'Synthetic local distribution fixture with an explicit approved destination',research:[{url:'https://example.com/fixture-reference',accessed_at:'2026-01-01',finding:'Synthetic source fixture, not an external consultation'}]};
  for(const key of releaseCriteria)plan.criteria[key]={...attestation,release_binding_sha256:releaseEvidenceBinding(plan)};
  f.save(draft.path,plan);assert.equal(checkRelease({repo:f.repo,id:releaseId}).status,'ready_for_staging');
  const preparedPath='qa-artifacts/releases/'+releaseId+'/distribution-12345678-1234-1234-1234-123456789012.json';
  assert.ok(checkRelease({repo:f.repo,id:releaseId,stage:'production'}).blockers.includes('staging_validation'));
  const stageReady=checkRelease({repo:f.repo,id:releaseId});
  const stageApproval='qa-artifacts/stage-approval.json';
  f.save(stageApproval,{kind:'release_deploy',decision:'approved',stage:'staging',manifest_sha256:stageReady.manifest_sha256,approved_by:'Synthetic fixture owner',approved_at:new Date().toISOString(),source_reference:evidencePath,source_reference_sha256:fingerprint(evidence)});
  f.save(preparedPath,{status:'prepared'});
  assert.ok(checkRelease({repo:f.repo,id:releaseId}).blockers.includes('distribution_reconciliation'));
  assert.throws(()=>deployRelease({repo:f.repo,id:releaseId,approvalFile:f.disk(stageApproval)}),/reconciliação/);
  rmSync(f.disk(preparedPath));
  const fixtureLock='qa-artifacts/releases/'+releaseId+'/deploy.lock';
  f.save(fixtureLock,{});
  assert.ok(checkRelease({repo:f.repo,id:releaseId}).blockers.includes('distribution_reconciliation'));
  rmSync(f.disk(fixtureLock));
  const staging=deployRelease({repo:f.repo,id:releaseId,approvalFile:f.disk(stageApproval)});
  const verification='qa-artifacts/staging-validation-input.json';
  const postChecks=Object.fromEntries(postReleaseCriteria.map(key=>[key,{status:'passed',statement:'Synthetic fixture evidence: '+key,evidence_path:evidencePath,evidence_sha256:fingerprint(evidence)}]));
  const validation={checks:postChecks,schema_version:1,release_id:releaseId,stage:'staging',manifest_sha256:stageReady.manifest_sha256,artifact_sha256:plan.artifact.sha256,destination:plan.target.destination,receipt_path:'qa-artifacts/releases/'+releaseId+'/'+staging.receipt.split(/[\\/]/).at(-1),...attestation,verified_at:new Date().toISOString()};
  f.save(verification,{...validation,evidence_sha256:'wrong'});
  assert.throws(()=>recordReleaseValidation({repo:f.repo,id:releaseId,stage:'staging',evidenceFile:verification}),/evidência/i);
  f.save(verification,{...validation,checks:{...postChecks,smoke_tests:{...postChecks.smoke_tests,status:'not_applicable'}}});
  assert.throws(()=>recordReleaseValidation({repo:f.repo,id:releaseId,stage:'staging',evidenceFile:verification}),/evidência/i);
  f.save(verification,validation);
  assert.equal(checkRelease({repo:f.repo,id:releaseId}).post_deploy_validation.distribution,'distributed');
  writeFileSync(destination,'changed after distribution');
  assert.throws(()=>recordReleaseValidation({repo:f.repo,id:releaseId,stage:'staging',evidenceFile:verification}),/artefato alterado/);
  writeFileSync(destination,'synthetic artifact bytes');
  const stageVerification=recordReleaseValidation({repo:f.repo,id:releaseId,stage:'staging',evidenceFile:verification});
  assert.equal(stageVerification.status,'validated');
  assert.equal(checkRelease({repo:f.repo,id:releaseId}).post_deploy_validation.status,'validated');
  plan.target.destination=join(destinationRoot,'production.zip');
  plan.staging_validation_sha256=stageVerification.validation_sha256;
  plan.target.environment='production';plan.criteria.staging_validation={...attestation};f.save(draft.path,plan);
  assert.ok(checkRelease({repo:f.repo,id:releaseId,stage:'production'}).blockers.includes('configuration'));
  for(const key of [...releaseCriteria,'staging_validation'])plan.criteria[key].release_binding_sha256=releaseEvidenceBinding(plan);f.save(draft.path,plan);
  const intended=plan.target.destination;
  plan.target.destination=destination;
  for(const key of releaseCriteria)plan.criteria[key].release_binding_sha256=releaseEvidenceBinding(plan);
  f.save(draft.path,plan);
  assert.ok(checkRelease({repo:f.repo,id:releaseId,stage:'production'}).blockers.includes('staging_validation'));
  plan.target.destination=intended;
  for(const key of releaseCriteria)plan.criteria[key].release_binding_sha256=releaseEvidenceBinding(plan);
  f.save(draft.path,plan);
  const stagedRecord='qa-artifacts/releases/' +releaseId+'/validation-staging.json';
  const stagedBytes=readFileSync(f.disk(stagedRecord),'utf8');
  const changedStage=JSON.parse(stagedBytes);
  changedStage.evidence.statement='Alternate valid operator observation for same version';
  f.save(stagedRecord,changedStage);
  assert.ok(checkRelease({repo:f.repo,id:releaseId,stage:'production'}).blockers.includes('staging_validation'));
  f.save(stagedRecord,stagedBytes);
  const ready=checkRelease({repo:f.repo,id:releaseId,stage:'production'});assert.equal(ready.status,'ready_for_production');assert.equal(ready.metric.satisfied,ready.metric.required);
  const approvalPath='qa-artifacts/release-approval.json';const approval={kind:'release_deploy',decision:'approved',stage:'production',manifest_sha256:ready.manifest_sha256,approved_by:'Synthetic fixture owner',approved_at:new Date().toISOString(),source_reference:evidencePath,source_reference_sha256:fingerprint(evidence)};f.save(approvalPath,approval);
  const deploy={repo:f.repo,id:releaseId,stage:'production',approvalFile:join(f.repo,approvalPath)};
  assert.equal(deployRelease({...deploy,dryRun:true}).status,'planned');assert.equal(existsSync(plan.target.destination),false);
  f.save(approvalPath,{...approval,stage:'staging'});assert.throws(()=>deployRelease(deploy),/aceite/);assert.equal(existsSync(plan.target.destination),false);f.save(approvalPath,approval);
  assert.equal(deployRelease(deploy).status,'distributed');assert.equal(readFileSync(plan.target.destination,'utf8'),'synthetic artifact bytes');assert.throws(()=>deployRelease(deploy),/existente/);
  const prodReceipt=checkRelease({repo:f.repo,id:releaseId,stage:'production'}).post_deploy_validation;
  assert.deepEqual(prodReceipt,{status:'pending',distribution:'distributed'});
  const manualId='manual-candidate';
  const md=initializeRelease({repo:f.repo,id:manualId});
  const manualPlan={...plan,release_id:manualId,target:{...plan.target,kind:'manual',environment:'staging',destination:'https://example.com/staging'}};
  for(const key of releaseCriteria)manualPlan.criteria[key]={...attestation,release_binding_sha256:releaseEvidenceBinding(manualPlan)};
  f.save(md.path,manualPlan);
  const manual={repo:f.repo,id:manualId,stage:'staging'};
  const manualReady=checkRelease(manual);
  assert.equal(manualReady.status,'ready_for_staging');
  assert.throws(()=>deployRelease({...manual,dryRun:true}),/sem executor/);
  const manualEvidence={...validation,release_id:manualId,destination:manualPlan.target.destination,manifest_sha256:manualReady.manifest_sha256,verified_at:new Date().toISOString()};
  delete manualEvidence.receipt_path;
  f.save(verification,manualEvidence);
  assert.throws(()=>recordReleaseValidation({...manual,evidenceFile:verification}),/aceite específico/);
  f.save(verification,{...manualEvidence,approval:{...approval,stage:'staging',approved_at:manualEvidence.verified_at,manifest_sha256:manualReady.manifest_sha256}});
  assert.equal(recordReleaseValidation({...manual,evidenceFile:verification}).distribution,'manual_attestation');
  assert.deepEqual(checkRelease(manual).post_deploy_validation,{status:'validated',distribution:'manual_attestation'});
  const manualValidationPath='qa-artifacts/releases/'+manualId+'/validation-staging.json';
  const historical=JSON.parse(readFileSync(join(f.repo,manualValidationPath),'utf8'));
  f.save(manualValidationPath,{...historical,destination_identity:'url:https://example.invalid/other'});
  assert.equal(checkRelease(manual).post_deploy_validation.status,'pending');
  f.save(manualValidationPath,historical);
  f.save('qa-artifacts/product.zip','tampered bytes');assert.ok(checkRelease({repo:f.repo,id:releaseId,stage:'production'}).blockers.includes('artifact'));
  const sourceBytes=readFileSync(f.disk('src/request.mjs'),'utf8');f.save('src/request.mjs',sourceBytes+'// unobserved release change');assert.ok(checkRelease({repo:f.repo,id:releaseId,stage:'production'}).blockers.includes('version_binding'));f.save('src/request.mjs',sourceBytes);
  assert.deepEqual(finalStatus.completed, ['register-task', 'list-task']);
  assert.deepEqual(finalStatus.ready, []);
  assert.deepEqual(finalStatus.phases, [{ id: 'register', completed: true }, { id: 'list', completed: true }]);
  // Completion timestamps cannot reorder the verified baseline → candidate chain.
  f.save(completed.receipt, { ...receipt, completed_at: '2099-01-01T00:00:00Z' });
  assert.deepEqual(sddStatus(f), finalStatus);
  assert.equal(completeSDDTask({ repo: f.repo, id: 'register-task', runId: id }).status, 'unchanged');
  assert.equal(completeSDDTask({ repo: f.repo, id: 'list-task', runId: nextDelegation.task_id }).status, 'unchanged');
  f.save(completed.receipt, { ...receipt, candidate_sha256: fingerprint(inventory(f.repo)), completed_at: '2099-01-01T00:00:00Z' });
  assert.throws(() => sddStatus(f), /candidato de checkpoint/);
  f.save(completed.receipt, receiptBytes);
  assert.deepEqual(sddStatus(f), finalStatus);
  f.save(receipt.evidence[0].path, { altered: true });
  assert.throws(() => sddStatus(f), /evidência/);
});


test('SDD completion rejects a delivered toolkit run that reuses the canonical ID with a different owner and ownership', async t => {
  const f = fixture(t); prepareActionPlan(f);
  const canonical = sddDelegation({ repo: f.repo, id: 'register-task' });
  const altered = { ...canonical, assigned_agent: 'platform-engineer', file_ownership: { read: ['.'], write: ['src', 'references'] } };
  const id = canonical.task_id;
  startTask({ repo: f.repo, delegation: altered, phase: 'toolkit', provider: 'codex' });
  let state = advanceTask({ repo: f.repo, id, expectedRevision: 1, event: { type: 'gate_checked' } });
  state = advanceTask({ repo: f.repo, id, expectedRevision: state.revision, event: { type: 'gate_checked' } });
  assert.equal(state.status, 'implementation_pending');
  f.save('src/request.mjs', 'export const value = 2;\n');
  state = acceptCandidate({ repo: f.repo, id, expectedRevision: state.revision, profile: 'node-tests-v1' });
  state = await simulateValidationAndReviews(f, state);
  assert.equal(state.status, 'ready_for_delivery');
  assert.equal(engineeringStatus({ repo: f.repo, id }).delivery_valid, true);
  assert.throws(() => completeSDDTask({ repo: f.repo, id: 'register-task', runId: id }), /vínculo exato/);
  assert.deepEqual(sddStatus(f).completed, []);
  assert.deepEqual(sddStatus(f).ready, ['register-task']);
});

for(const path of ['src/screen.tsx','src/screen.css','src/frontend/screen.js','src/screen.js','src/angular.ts'])test(`attached UI without profile blocks application-engineer change: ${path}`,async t=>{
 const f=await attachedFixture(t);const {prepareActionPlan,sddDelegation,startTask,advanceTask,acceptCandidate}=f.api;prepareActionPlan(f);const delegation=sddDelegation({repo:f.repo,id:'register-task'});let state=startTask({repo:f.repo,delegation,phase:'business',provider:'codex'});
 for(let i=0;i<2;i++)state=advanceTask({repo:f.repo,id:state.id,expectedRevision:state.revision,event:{type:'gate_checked'}});
 f.save(path,path==='src/screen.js'?"export function screen(){return document.createElement('button')}":path==='src/angular.ts'?"import {Component} from '@angular/core';":'/* synthetic interface source */');
 assert.throws(()=>acceptCandidate({repo:f.repo,id:state.id,expectedRevision:state.revision,profile:'node-tests-v1'}),/interface.*perfil|perfil.*interface|impacto UX marcado/i);
});
for(const [path,content] of [['src/backend.cs','public List<Request> GetRequests() => requests;'],['src/backend.ts','export async function load(): Promise<Result> { return result; }'],['src/backend.js','export const reactionCount = 0;'],['src/obsolete.mjs',null]])test(`attached backend without interface profile remains editable: ${path}`,async t=>{
 const f=await attachedFixture(t);const {prepareActionPlan,sddDelegation,startTask,advanceTask,acceptCandidate}=f.api;if(content===null)f.save(path,'export const obsolete = true;');prepareActionPlan(f);const delegation=sddDelegation({repo:f.repo,id:'register-task'});let state=startTask({repo:f.repo,delegation,phase:'business',provider:'codex'});
 for(let i=0;i<2;i++)state=advanceTask({repo:f.repo,id:state.id,expectedRevision:state.revision,event:{type:'gate_checked'}});
 if(content===null)rmSync(f.disk(path));else f.save(path,content);
 assert.equal(acceptCandidate({repo:f.repo,id:state.id,expectedRevision:state.revision,profile:'node-tests-v1'}).status,'validation_pending');
});

test('managed architecture binds SDD and blocks an obsolete migration baseline',async t=>{
 const f=fixture(t);const {architectureDigest,architectureTechnologyHash}=await import('../scripts/lib/architecture-decision.mjs');
 const {architectureSourceSnapshot}=await import('../scripts/lib/architecture-inspection.mjs');
 const {generationOptions}=await import('./generation-fixture.mjs');
 const args=generationOptions({name:'Atendimento',presentation:'worker',context:fullContext,decisionRepo:f.repo});
 f.save('references/technology-decision.json',args.technologyDecision);
 const d=args.architectureDecision;d.mode='evolution';d.migration={from_profile:'simple-application',baseline_sha256:architectureSourceSnapshot(f.repo),phases:['register','list'],compatibility:['Preserve owner association'],rollback:['Restore compatible old service and validate ownership'],data_changes:false,irreversible:false,validation_profile:'node-tests-v1'};d.approval.decision_sha256=architectureDigest(d);
 f.save('references/architecture-decision.json',d);f.state.architecture_mode='managed-v1';f.state.architecture_path='references/architecture-decision.json';f.state.technology_decision_path='references/technology-decision.json';f.save('references/project-state.json',f.state);
 assert.equal(precheck(f.repo,'business').status,'blocked');
 f.plan.architecture_sha256=architectureDigest(d);for(const task of f.plan.phases.flatMap(phase=>phase.tasks))task.architecture_impact={classification:'N1',rationale:'Alteração localizada em módulo existente.',signals:['local_change','single_module'],affected_modules:['request'],evidence_requirement_ids:task.requirement_ids,decision_refs:[]};f.approval.plan_sha256=f.save(f.state.plan_path,f.plan);f.save(f.state.approval_path,f.approval);
 assert.equal(precheck(f.repo,'business').status,'ready');
 f.save('src/request.mjs','export const value = 99;');assert.throws(()=>prepareActionPlan(f),/fonte alterado/);
});

test('approved architecture migration does not auto-generate or compare a source oracle',async t=>{
 const f=fixture(t);const {architectureDigest}=await import('../scripts/lib/architecture-decision.mjs');
 const {architectureSourceSnapshot,architectureStatus}=await import('../scripts/lib/architecture-inspection.mjs');
 const {generationOptions}=await import('./generation-fixture.mjs');
 const args=generationOptions({name:'Atendimento',presentation:'worker',context:fullContext,decisionRepo:f.repo});f.save('references/technology-decision.json',args.technologyDecision);
 const d=args.architectureDecision;d.mode='evolution';d.migration={from_profile:'simple-application',baseline_sha256:architectureSourceSnapshot(f.repo),phases:['register','list'],compatibility:['Preservar contratos existentes'],rollback:['Restaurar a versão anterior'],data_changes:false,irreversible:false,validation_profile:'node-tests-v1',oracle_transition:{task_id:'register-task',original_sha256:'a'.repeat(64),target_sha256:'b'.repeat(64)}};d.approval.decision_sha256=architectureDigest(d);
 f.save('references/architecture-decision.json',d);Object.assign(f.state,{architecture_mode:'managed-v1',architecture_path:'references/architecture-decision.json',technology_decision_path:'references/technology-decision.json'});f.save('references/project-state.json',f.state);
 f.plan.architecture_sha256=architectureDigest(d);for(const task of f.plan.phases.flatMap(phase=>phase.tasks))task.architecture_impact={classification:'N1',rationale:'Alteração localizada em módulo existente.',signals:['local_change','single_module'],affected_modules:['request'],evidence_requirement_ids:task.requirement_ids,decision_refs:[]};f.approval.plan_sha256=f.save(f.state.plan_path,f.plan);f.save(f.state.approval_path,f.approval);prepareActionPlan(f);
 const before=readFileSync(f.disk('src/request.mjs'),'utf8');
 const delegation=sddDelegation({repo:f.repo,id:'register-task'});
 assert.throws(()=>startTask({repo:f.repo,delegation,phase:'business',provider:'codex'}),/Transição automática de oráculo indisponível/);
 assert.equal(readFileSync(f.disk('src/request.mjs'),'utf8'),before);
 assert.equal(existsSync(join(f.repo,'qa-artifacts/loops',delegation.task_id)),false);
 assert.equal(architectureStatus({repo:f.repo}).validation_status,'not_run');
});

test('SDD preflight validates an explicit alternate draft without approval or state changes', async t => {
  const f = fixture(t);
  const draft = 'references/proposta/business-plan-v2.json';
  const plan = { ...f.plan, objective: 'Track new requests and their assigned owners' };
  const hash = f.save(draft, plan);
  const statePath = join(f.repo, 'references/project-state.json');
  // The draft must not depend on an approval, even if the active plan has none.
  f.state.plan_gate = 'pending';
  f.save('references/project-state.json', f.state);
  rmSync(join(f.repo, f.state.approval_path));
  const stateBefore = readFileSync(statePath);
  const activeBefore = readFileSync(join(f.repo, f.state.plan_path));
  const result = await main(['sdd-plan-check', '--repo', f.repo, '--plan-file', draft]);
  assert.equal(result.status, 'valid');
  assert.equal(result.plan_sha256, hash);
  assert.equal(result.specification_sha256, f.plan.specification_sha256);
  assert.equal(result.design_sha256, f.plan.design_sha256);
  assert.equal(result.approval_required, true);
  assert.equal(result.implementation_authorized, false);
  assert.deepEqual(readFileSync(statePath), stateBefore);
  assert.deepEqual(readFileSync(join(f.repo, f.state.plan_path)), activeBefore);
  assert.equal(existsSync(join(f.repo, 'references/action-plans')), false);
  assert.equal(existsSync(join(f.repo, 'qa-artifacts')), false);
  assert.equal(existsSync(join(f.repo, f.state.approval_path)), false);
  assert.equal(precheck(f.repo, 'business').status, 'blocked');
});

test('SDD preflight rejects out-of-scope tests and incompatible UX before approval', async t => {
  const f = fixture(t);
  const draft = 'references/proposta/business-plan-v2.json';
  const designPath = f.plan.design_path;
  const plan = structuredClone(f.plan);
  const check = () => main(['sdd-plan-check', '--repo', f.repo, '--plan-file', draft]);
  const saveDraft = () => f.save(draft, plan);
  plan.phases[0].tasks[0].test_paths = ['other/regression.test.mjs'];
  saveDraft();
  const badTest = await check();
  assert.equal(badTest.status, 'blocked');
  assert.match(badTest.reason, /teste fora do ownership/i);
  assert.equal('plan_sha256' in badTest, false);

  plan.phases[0].tasks[0].test_paths = f.plan.phases[0].tasks[0].test_paths;
  const design = JSON.parse(readFileSync(join(f.repo, designPath), 'utf8'));
  f.state.system_design_mode = 'contextual-v1';
  f.save('references/project-state.json', f.state);
  design.system_design = { applicability: 'not_required', decision: 'not_applicable',
    rationale: 'O requisito não altera arquitetura de sistema.', signals: [],
    components: [], flows: [], data_boundaries: [], integrations: [], failure_modes: [],
    quality_attributes: [], security: [], observability: [], ux_touchpoints: ['PRIVATE_UI_MARKER'], validation_strategy: [] };
  plan.design_sha256 = f.save(designPath, design);
  saveDraft();
  const badUx = await check();
  assert.equal(badUx.status, 'blocked');
  assert.match(badUx.reason, /ux_touchpoints/);
  assert.doesNotMatch(JSON.stringify(badUx), /PRIVATE_UI_MARKER/);
  design.system_design.ux_touchpoints = [];
  plan.design_sha256 = f.save(designPath, design);
  saveDraft();
  assert.equal((await check()).status, 'valid');
});

test('SDD preflight also checks the current specialist consultation and requires an explicit draft', async t => {
  const f = fixture(t);
  const draft = 'references/proposta/business-plan-v2.json';
  f.save(draft, { ...f.plan, consultation_paths: [f.plan.consultation_paths[0]] });
  const invalid = await main(['sdd-plan-check', '--repo', f.repo, '--plan-file', draft]);
  assert.equal(invalid.status, 'blocked');
  assert.match(invalid.reason, /cada fase funcional/i);
  assert.equal((await main(['sdd-plan-check', '--repo', f.repo])).status, 'blocked');
  assert.equal((await main(['sdd-plan-check', '--repo', f.repo, '--plan-file', '../outside.json'])).status, 'blocked');
});

test('fonte .NET aprovada permanece vinculada à delegação SDD e não aceita substituição posterior',t=>{
 const f=fixture(t);const sha='a'.repeat(64);
 const plan={...f.plan,phases:f.plan.phases.map((phase,index)=>index?phase:{...phase,tasks:phase.tasks.map(task=>({...task,dotnet_package_source_sha256:sha}))})};
 const planHash=f.save(f.state.plan_path,plan);
 f.save(f.state.approval_path,{...f.approval,plan_sha256:planHash});
 prepareActionPlan(f);
 const delegation=sddDelegation({repo:f.repo,id:'register-task'});
 assert.equal(delegation.sdd.dotnet_package_source_sha256,sha);
 const changed={...delegation,sdd:{...delegation.sdd,dotnet_package_source_sha256:'b'.repeat(64)}};
 assert.throws(()=>assertSDDTask({repo:f.repo,delegation:changed,phase:'business'}),/delegação diverge/);
});

test('MSTest SDD validation carries approved package hash and requires candidate-bound nonzero counts',async t=>{
 const f=fixture(t),sha='a'.repeat(64),path='tests/Nested/Demo.Tests.csproj';
 const testHash=f.save(path,'<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><PackageReference Include="MSTest.TestFramework" Version="3.6.4"/></ItemGroup></Project>');
 const plan=structuredClone(f.plan),task=plan.phases[0].tasks[0];
 Object.assign(task,{read_files:['src','tests'],test_paths:[path],validation_commands:['dotnet test '+path],dotnet_package_source_sha256:sha});
 const planHash=f.save(f.state.plan_path,plan);
 f.save(f.state.approval_path,{...f.approval,plan_sha256:planHash});
 prepareActionPlan(f);
 const delegation=sddDelegation({repo:f.repo,id:task.id});
 let state=startTask({repo:f.repo,delegation,phase:'business',provider:'codex'});
 for(let i=0;i<2;i++)state=advanceTask({repo:f.repo,id:state.id,expectedRevision:state.revision,event:{type:'gate_checked'}});
 f.save('src/request.mjs','export const value = 2;\n');
 state=acceptCandidate({repo:f.repo,id:state.id,expectedRevision:state.revision,profile:'dotnet-mstest-offline-v1'});
 const result=(test_count)=>async options=>{
  assert.deepEqual(options.dotnetPackageSource,{path:join(f.repo,'qa-artifacts','dotnet-packages',sha),sha256:sha});
  assert.deepEqual(options.requestedTests,[path]);assert.equal(options.files[path],testHash);
  return {status:'passed',execution_mode:'host_controlled',isolation:'unverified',execution_started:true,
   checks:['inventory','frozen_oracles','host_controls','dotnet-mstest-offline-v1'].map(id=>({id,code:0})),
   environment:{platform:'synthetic-test',runtime:'synthetic-dotnet'},test_files:[{path,sha256:testHash,test_count}]};
 };
 state=await validateCandidate({repo:f.repo,id:state.id,expectedRevision:state.revision,validator:result(0)});
 assert.equal(state.status,'validation_blocked');assert.equal(state.attempts,1);
 state=await validateCandidate({repo:f.repo,id:state.id,expectedRevision:state.revision,validator:result(2)});
 assert.equal(state.status,'review_pending');assert.equal(state.engineering.validation.test_files[0].test_count,2);
 assert.equal(engineeringStatus({repo:f.repo,id:state.id}).delivery_valid,false);
});

test('SDD serializa escritores mesmo em fases independentes',t=>{
 const f=fixture(t);const plan={...f.plan,phases:f.plan.phases.map(phase=>({...phase,depends_on:[]}))};
 f.save(f.state.approval_path,{...f.approval,plan_sha256:f.save(f.state.plan_path,plan)});
 prepareActionPlan(f);
 const first=sddDelegation({repo:f.repo,id:'register-task'}), second=sddDelegation({repo:f.repo,id:'list-task'});
 startTask({repo:f.repo,delegation:first,phase:'business',provider:'codex'});
 assert.throws(()=>startTask({repo:f.repo,delegation:second,phase:'business',provider:'codex'}),/escritor/i);
 assert.deepEqual(sddStatus(f).ready,['register-task']);
 assert.equal(startTask({repo:f.repo,delegation:first,phase:'business',provider:'codex'}).revision,1);
});

test('SDD bloqueia dependentes se um oráculo congelado histórico desaparece',async t=>{
 const f=fixture(t);prepareActionPlan(f);
 const delegation=sddDelegation({repo:f.repo,id:'register-task'});const id=delegation.task_id;
 let state=startTask({repo:f.repo,delegation,phase:'business',provider:'codex'});
 for(let i=0;i<2;i++)state=advanceTask({repo:f.repo,id,expectedRevision:state.revision,event:{type:'gate_checked'}});
 f.save('src/request.mjs','export const value = 2;\n');
 state=acceptCandidate({repo:f.repo,id,expectedRevision:state.revision,profile:'node-tests-v1'});
 await simulateValidationAndReviews(f,state);
 completeSDDTask({repo:f.repo,id:'register-task',runId:id});
 rmSync(f.disk('qa-artifacts/loops/'+id+'/oracles/src/request.test.mjs'));
 assert.throws(()=>sddStatus(f),/oráculo/i);
 assert.throws(()=>startTask({repo:f.repo,delegation:sddDelegation({repo:f.repo,id:'list-task'}),phase:'business',provider:'codex'}),/oráculo/i);
});

test('SDD documental executa testes previstos e preserva os pareceres exigidos',async t=>{
 const f=fixture(t);
 const plan={...f.plan,phases:f.plan.phases.map((phase,index)=>index?phase:{...phase,tasks:phase.tasks.map(task=>({...task,write_files:['docs'],read_files:['src','docs']}))})};
 f.save(f.state.approval_path,{...f.approval,plan_sha256:f.save(f.state.plan_path,plan)});
 prepareActionPlan(f);
 const delegation=sddDelegation({repo:f.repo,id:'register-task'});const id=delegation.task_id;
 let state=startTask({repo:f.repo,delegation,phase:'business',provider:'codex'});
 for(let i=0;i<2;i++)state=advanceTask({repo:f.repo,id,expectedRevision:state.revision,event:{type:'gate_checked'}});
 f.save('docs/guide.md','# Fixture guide');
 state=acceptCandidate({repo:f.repo,id,expectedRevision:state.revision,profile:'node-tests-v1'});
 await simulateValidationAndReviews(f,state);
 assert.equal(completeSDDTask({repo:f.repo,id:'register-task',runId:id}).status,'completed');
 assert.deepEqual(sddStatus(f).completed,['register-task']);
});

test('SDD writer lease rejects another manager attached to the same physical source',async t=>{
 const a=await attachedFixture(t),b=await attachedFixture(t,a.source);
 assert.notEqual(a.repo,b.repo);assert.equal(a.source,b.source);assert.notEqual(a.state.source_binding_sha256,b.state.source_binding_sha256);
 a.api.prepareActionPlan(a);b.api.prepareActionPlan(b);
 const first=a.api.sddDelegation({repo:a.repo,id:'register-task'}),second=b.api.sddDelegation({repo:b.repo,id:'register-task'});
 a.api.startTask({repo:a.repo,delegation:first,phase:'business',provider:'codex'});
 const lease=join(a.source,'.integratech/sdd-writer.json'),before=readFileSync(lease);
 assert.throws(()=>b.api.startTask({repo:b.repo,delegation:second,phase:'business',provider:'codex'}),/escritor/i);
 assert.deepEqual(b.api.sddStatus(b).ready,[]);assert.deepEqual(readFileSync(lease),before);
});
test('SDD writer lease distinguishes copied management workspace even with identical run and source binding',async t=>{
 const a=await attachedFixture(t);a.api.prepareActionPlan(a);
 const copyRoot=mkdtempSync(join(realpathSync(tmpdir()),'sdd-manager-copy-'));t.after(()=>rmSync(copyRoot,{recursive:true,force:true}));
 const foreign=join(copyRoot,'foreign-control');cpSync(a.repo,foreign,{recursive:true});
 assert.equal(a.api.precheck(foreign,'business').status,'blocked');assert.throws(()=>a.api.sddDelegation({repo:foreign,id:'register-task'}));
 const manager=join(copyRoot,'manager');cpSync(a.manager,manager,{recursive:true});const copied=join(manager,'.integratech/projects/legacy'),api=await loadManagerApis(manager);
 const first=a.api.sddDelegation({repo:a.repo,id:'register-task'}),second=api.sddDelegation({repo:copied,id:'register-task'});
 assert.equal(first.task_id,second.task_id);assert.deepEqual(readFileSync(join(a.repo,'project-link.json')),readFileSync(join(copied,'project-link.json')));
 a.api.startTask({repo:a.repo,delegation:first,phase:'business',provider:'codex'});
 const lease=join(a.source,'.integratech/sdd-writer.json'),before=readFileSync(lease);
 assert.throws(()=>api.startTask({repo:copied,delegation:second,phase:'business',provider:'codex'}),/escritor/i);
 assert.deepEqual(api.sddStatus({repo:copied}).ready,[]);assert.deepEqual(readFileSync(lease),before);assert.equal(a.api.precheck(copied,'business').status,'blocked');
});
test('historical attached SDD evidence remains preserved but cannot authorize new execution without current binding',async t=>{
 const f=await attachedFixture(t),protectedPaths=['references/domain-preparation.json','references/domain-specialist.json',...f.plan.consultation_paths],before=protectedPaths.map(p=>readFileSync(f.disk(p)));
 rmSync(f.disk('references/domain-preparation.json.capability-binding.json'));for(const p of f.plan.consultation_paths)rmSync(f.disk(p+'.capability-binding.json'));rmSync(f.disk('references/capability-recommendations.md'));
 const state=JSON.parse(readFileSync(f.disk('references/project-state.json')));for(const k of ['current_capability_binding_sha256','capability_recommendations_current_binding_sha256','capability_recommendations_sha256'])delete state[k];f.save('references/project-state.json',state);
 assert.equal(f.api.precheck(f.repo,'business').status,'blocked');assert.throws(()=>f.api.prepareActionPlan(f),/SDD exige/i);assert.equal(existsSync(join(f.repo,'qa-artifacts/loops')),false);assert.equal(existsSync(join(f.source,'.integratech/sdd-writer.json')),false);assert.deepEqual(protectedPaths.map(p=>readFileSync(f.disk(p))),before);
});
test('SDD writer lease from legacy format is preserved, not silently reclaimed',t=>{
 const f=fixture(t);prepareActionPlan(f);
 const delegation=sddDelegation({repo:f.repo,id:'register-task'});
 const lease='.integratech/sdd-writer.json';
 const original={schema_version:1,run_id:delegation.task_id,source_binding_sha256:null};
 f.save(lease,original);
 const before=readFileSync(f.disk(lease));
 assert.throws(()=>startTask({repo:f.repo,delegation,phase:'business',provider:'codex'}),/escritor/i);
 assert.deepEqual(readFileSync(f.disk(lease)),before);
});

test('SDD freezes newly declared test-only oracles after start without rewriting the baseline or prior oracles', async t=>{
 const {freezeTaskOracles,inspectTask}=await import('../scripts/lib/task-loop.mjs');
 const f=fixture(t),newPath='src/new.test.mjs';
 f.plan.phases[0].tasks[0].test_paths.push(newPath);f.approval.plan_sha256=f.save(f.state.plan_path,f.plan);f.save(f.state.approval_path,f.approval);
 prepareActionPlan(f);const delegation=sddDelegation({repo:f.repo,id:'register-task'});
 const started=startTask({repo:f.repo,delegation,phase:'business',provider:'codex'});
 const id=started.id;advanceTask({repo:f.repo,id,expectedRevision:1,event:{type:'gate_checked'}});advanceTask({repo:f.repo,id,expectedRevision:2,event:{type:'gate_checked'}});
 f.save(newPath,"import test from 'node:test';test('new required scenario',()=>{});");
 const frozen=freezeTaskOracles({repo:f.repo,id,expectedRevision:3});
 assert.deepEqual(frozen.baseline_files,started.baseline_files);
 assert.equal(frozen.oracle_files.find(x=>x.path===newPath).sha256,fingerprint(readFileSync(f.disk(newPath))));
 assert.ok(frozen.events.some(e=>e.type==='oracles_frozen'&&/^[a-f0-9]{64}$/.test(e.oracle_append_sha256)));
 assert.equal(frozen.oracle_files.find(x=>x.path==='src/request.test.mjs').sha256,started.oracle_files.find(x=>x.path==='src/request.test.mjs').sha256);
 assert.throws(()=>freezeTaskOracles({repo:f.repo,id,expectedRevision:frozen.revision}));
 f.save('src/request.mjs','export const value=2;');
 assert.doesNotThrow(()=>acceptCandidate({repo:f.repo,id,expectedRevision:frozen.revision,profile:'node-tests-v1'}));
 assert.equal(inspectTask({repo:f.repo,id}).baseline_files.find(x=>x.path===newPath),undefined);
});

test('SDD refuses late oracle freezing after any product/undeclared changes',async t=>{
 const {freezeTaskOracles}=await import('../scripts/lib/task-loop.mjs');
 const f=fixture(t),newPath='src/new.test.mjs';
 f.plan.phases[0].tasks[0].test_paths.push(newPath);f.approval.plan_sha256=f.save(f.state.plan_path,f.plan);f.save(f.state.approval_path,f.approval);
 prepareActionPlan(f);const delegation=sddDelegation({repo:f.repo,id:'register-task'});
 const started=startTask({repo:f.repo,delegation,phase:'business',provider:'codex'});
 const id=started.id;advanceTask({repo:f.repo,id,expectedRevision:1,event:{type:'gate_checked'}});advanceTask({repo:f.repo,id,expectedRevision:2,event:{type:'gate_checked'}});
 f.save(newPath,"import test from 'node:test';test('new',()=>{});");
 f.save('src/request.mjs','export const value=2;');
 assert.throws(()=>freezeTaskOracles({repo:f.repo,id,expectedRevision:3}),/oráculo|testes/);
 assert.equal(existsSync(join(f.repo,'qa-artifacts/loops',id,'oracle-append.json')),false);
});

test('SDD oracle append event and previous frozen bytes are immutable across later candidate validation',async t=>{
 const {freezeTaskOracles,inspectTask}=await import('../scripts/lib/task-loop.mjs');
 const f=fixture(t),newPath='src/new.test.mjs';
 f.plan.phases[0].tasks[0].test_paths.push(newPath);f.approval.plan_sha256=f.save(f.state.plan_path,f.plan);f.save(f.state.approval_path,f.approval);
 prepareActionPlan(f);const delegation=sddDelegation({repo:f.repo,id:'register-task'});const started=startTask({repo:f.repo,delegation,phase:'business',provider:'codex'}),id=started.id;
 advanceTask({repo:f.repo,id,expectedRevision:1,event:{type:'gate_checked'}});advanceTask({repo:f.repo,id,expectedRevision:2,event:{type:'gate_checked'}});
 f.save(newPath,"import test from 'node:test';test('new',()=>{});");const frozen=freezeTaskOracles({repo:f.repo,id,expectedRevision:3});
 const journal=join(f.repo,'qa-artifacts/loops',id,'oracle-append.json');
 const bytes=readFileSync(journal);writeFileSync(journal,bytes.toString()+' ');
 assert.throws(()=>inspectTask({repo:f.repo,id}),/histórico|oráculos/);
 writeFileSync(journal,bytes);
 assert.equal(inspectTask({repo:f.repo,id}).revision,frozen.revision);
});

test('handoff autorizado preserva execução e transfere somente o escritor ao destino',async t=>{
 const {transferCandidateWriter}=await import('../scripts/lib/engineering-loop.mjs');
 const {cpSync,realpathSync}=await import('node:fs');
 const f=fixture(t);prepareActionPlan(f);
 const delegation=sddDelegation({repo:f.repo,id:'register-task'});
 let state=startTask({repo:f.repo,delegation,phase:'business',provider:'codex'});
 for(let i=0;i<2;i++)state=advanceTask({repo:f.repo,id:state.id,expectedRevision:state.revision,event:{type:'gate_checked'}});
 f.save('src/request.mjs','export const value = 2;\n');
 state=acceptCandidate({repo:f.repo,id:state.id,expectedRevision:state.revision,profile:'node-tests-v1'});
 const target=mkdtempSync(join(tmpdir(),'sdd-transfer-destination-'));t.after(()=>rmSync(target,{recursive:true,force:true}));
 const statePath=join(f.repo,'qa-artifacts/loops',state.id,'state.json');
 const before=readFileSync(statePath),targetRoot=realpathSync.native(target);
 const approval={schema_version:1,approved_by:'Synthetic owner',source_reference:'Synthetic explicit relocation approval',approved_at:'2026-11-11T12:00:00Z',run_id:state.id,revision:state.revision,state_sha256:fingerprint(before),candidate_sha256:state.engineering.candidate_sha256,target_manager_sha256:fingerprint(process.platform==='win32'?targetRoot.replace(/\\/g,'/').toLowerCase():targetRoot)};
 assert.throws(()=>transferCandidateWriter({repo:f.repo,id:state.id,expectedRevision:state.revision,targetRoot,approval:{...approval,state_sha256:'0'.repeat(64)}}),/aprovação|estado/i);
 assert.equal(readFileSync(statePath).equals(before),true);
 const receipt=transferCandidateWriter({repo:f.repo,id:state.id,expectedRevision:state.revision,targetRoot,approval});
 assert.equal(receipt.status,'transferred');assert.equal(readFileSync(statePath).equals(before),true);
 assert.throws(()=>acceptCandidate({repo:f.repo,id:state.id,expectedRevision:state.revision,profile:'node-tests-v1'}),/escritor/i);
 cpSync(f.repo,target,{recursive:true});
 const restored=engineeringStatus({repo:target,id:state.id});
 assert.equal(restored.snapshot_matches,true);assert.equal(restored.revision,state.revision);
 assert.equal(restored.attempts,state.attempts);assert.equal(restored.correction_count,state.correction_count);
 const {claimSDDWriter}=await import('../scripts/lib/sdd-workflow.mjs');
 const lease=join(target,'.integratech/sdd-writer.json'),leaseBytes=readFileSync(lease);
 const receiptName=JSON.parse(leaseBytes).transfer_receipt;
 assert.match(receiptName,/^writer-transfer-/);
 const receiptPath=join(target,'qa-artifacts/loops',state.id,receiptName),receiptBytes=readFileSync(receiptPath);
 rmSync(lease);assert.throws(()=>claimSDDWriter({repo:target,delegation,phase:'business'}),/transferência|escritor/i);
 writeFileSync(lease,leaseBytes);
 rmSync(receiptPath);assert.throws(()=>claimSDDWriter({repo:target,delegation,phase:'business'}),/transferência|ENOENT/i);
 writeFileSync(receiptPath,Buffer.concat([receiptBytes,Buffer.from(' ')]));
 assert.throws(()=>claimSDDWriter({repo:target,delegation,phase:'business'}),/transferência/i);
 writeFileSync(receiptPath,receiptBytes);
 const importedState=join(target,'qa-artifacts/loops',state.id,'state.json');
 writeFileSync(importedState,Buffer.concat([before,Buffer.from(' ')]));
 assert.throws(()=>claimSDDWriter({repo:target,delegation,phase:'business'}),/estado|transferência/i);
 writeFileSync(importedState,before);
 assert.doesNotThrow(()=>claimSDDWriter({repo:target,delegation,phase:'business'}));
 const pending=join(target,'qa-artifacts/loops',state.id,'writer-transfer-pending.json');
 writeFileSync(pending,'{}');assert.throws(()=>claimSDDWriter({repo:target,delegation,phase:'business'}),/pendente/i);rmSync(pending);
 assert.throws(()=>claimSDDWriter({repo:f.repo,delegation,phase:'business'}),/escritor/i);
 assert.deepEqual(sddStatus({repo:target}).ready,['register-task']);
 const third=mkdtempSync(join(tmpdir(),'sdd-transfer-second-'));t.after(()=>rmSync(third,{recursive:true,force:true}));
 const thirdRoot=realpathSync.native(third);
 const nextApproval={...approval,target_manager_sha256:fingerprint(process.platform==='win32'?thirdRoot.replace(/\\/g,'/').toLowerCase():thirdRoot)};
 transferCandidateWriter({repo:target,id:state.id,expectedRevision:state.revision,targetRoot:thirdRoot,approval:nextApproval});
 cpSync(target,third,{recursive:true});
 const priorReceipt=join(third,'qa-artifacts/loops',state.id,receiptName);
 rmSync(priorReceipt);
 assert.throws(()=>claimSDDWriter({repo:third,delegation,phase:'business'}),/transferência/i);
 writeFileSync(priorReceipt,receiptBytes);
 assert.doesNotThrow(()=>claimSDDWriter({repo:third,delegation,phase:'business'}));
});

test('native observed review reserves exact batch and accepts only bound independent reports',async t=>{
 const {prepareNativeReview,completeNativeReview}=await import('../scripts/lib/engineering-loop.mjs');
 const f=fixture(t);prepareActionPlan(f);
 const delegation=sddDelegation({repo:f.repo,id:'register-task'});
 let state=startTask({repo:f.repo,delegation,phase:'business',provider:'codex'});
 for(let i=0;i<2;i++)state=advanceTask({repo:f.repo,id:state.id,expectedRevision:state.revision,event:{type:'gate_checked'}});
 f.save('src/request.mjs','export const value = 2;\n');
 state=acceptCandidate({repo:f.repo,id:state.id,expectedRevision:state.revision,profile:'node-tests-v1'});
 state=await validateCandidate({repo:f.repo,id:state.id,expectedRevision:state.revision,validator:async()=>({status:'passed',isolation:'unverified',execution_mode:'host_controlled',checks:['inventory','frozen_oracles','host_controls','node-tests-v1'].map(id=>({id,code:0})),test_files:[{path:'src/request.test.mjs',sha256:fingerprint(readFileSync(f.disk('src/request.test.mjs')))}],environment:{platform:'fixture',runtime:'simulated'}})});
 const id=state.id,root=join(f.repo,'qa-artifacts/loops',id),stateSha=fingerprint(readFileSync(join(root,'state.json')));
 const approval={schema_version:1,mode:'native_operator_observed_v1',run_id:id,revision:state.revision,state_sha256:stateSha,candidate_sha256:state.engineering.candidate_sha256,approved_by:'Fixture owner',approved_at:'2026-11-11T12:00:00Z',source_reference:'Synthetic owner approval; not real review',visual_review_authorized:true};
 const prepared=prepareNativeReview({repo:f.repo,id,expectedRevision:state.revision,approval});
 assert.deepEqual(prepared.reservation.roles.map(x=>x.type),['code','security']);
 const rows=prepared.reservation.roles.map((role,i)=>({type:role.type,task_id:role.task_id,nonce:role.nonce,package_sha256:prepared.reservation.package_sha256,session_id:'fixture-independent-'+i,reviewer_role:role.type,read_probe_sha256:role.probe_sha256,write_probe_result:'EACCES',visual_observed:[],observer:{mode:'operator_observed_not_host_signed',observer_id:'fixture-controller',source_reference:'Synthetic observed session transcript',read_only_effective:true,independent:true},report:{schema_version:1,task_id:role.task_id,review_type:role.type,verdict:'approved',findings:[],residual_risk:''}}));
 assert.throws(()=>completeNativeReview({repo:f.repo,id,expectedRevision:prepared.revision,responses:[{...rows[0],nonce:'0'.repeat(64)},rows[1]]}),/reserva|nonce|vínculo/i);
 assert.throws(()=>completeNativeReview({repo:f.repo,id,expectedRevision:prepared.revision,responses:[rows[0],{...rows[1],session_id:rows[0].session_id}]}),/independ|sessão/i);
 const probe=join(f.repo,prepared.reservation.roles[0].write_probe_path);writeFileSync(probe,'unexpected write');
 assert.throws(()=>completeNativeReview({repo:f.repo,id,expectedRevision:prepared.revision,responses:rows}),/divergente|reserva/i);rmSync(probe);
 const extra=join(f.repo,prepared.package_path,'unexpected.txt');writeFileSync(extra,'extra');
 assert.throws(()=>completeNativeReview({repo:f.repo,id,expectedRevision:prepared.revision,responses:rows}),/divergente/i);rmSync(extra);
 assert.throws(()=>completeNativeReview({repo:f.repo,id,expectedRevision:prepared.revision,responses:[{...rows[0],observer:{...rows[0].observer,read_only_effective:false}},rows[1]]}),/observados/i);
 const completed=completeNativeReview({repo:f.repo,id,expectedRevision:prepared.revision,responses:rows});
 assert.equal(completed.status,'ready_for_delivery');assert.equal(engineeringStatus({repo:f.repo,id}).delivery_valid,true);
 assert.equal(completeSDDTask({repo:f.repo,id:'register-task',runId:id}).status,'completed');
 assert.throws(()=>completeNativeReview({repo:f.repo,id,expectedRevision:completed.revision,responses:rows}));
 const record=completed.engineering.reviews[0].native_record_path;
 writeFileSync(join(f.repo,record),'{}');
 assert.throws(()=>sddStatus({repo:f.repo}),/parecer|evidência|nativ/i);
});

test('native review write probe success blocks the reserved batch without replay or erasing evidence',async t=>{
 const {prepareNativeReview,blockNativeReview}=await import('../scripts/lib/engineering-loop.mjs');
 const f=fixture(t);prepareActionPlan(f);const delegation=sddDelegation({repo:f.repo,id:'register-task'});
 let state=startTask({repo:f.repo,delegation,phase:'business',provider:'codex'});
 for(let i=0;i<2;i++)state=advanceTask({repo:f.repo,id:state.id,expectedRevision:state.revision,event:{type:'gate_checked'}});
 f.save('src/request.mjs','export const value = 2;\n');
 state=acceptCandidate({repo:f.repo,id:state.id,expectedRevision:state.revision,profile:'node-tests-v1'});
 state=await validateCandidate({repo:f.repo,id:state.id,expectedRevision:state.revision,validator:async()=>({status:'passed',isolation:'unverified',execution_mode:'host_controlled',checks:['inventory','frozen_oracles','host_controls','node-tests-v1'].map(id=>({id,code:0})),test_files:[{path:'src/request.test.mjs',sha256:fingerprint(readFileSync(f.disk('src/request.test.mjs')))}],environment:{platform:'fixture',runtime:'simulated'}})});
 const id=state.id,root=join(f.repo,'qa-artifacts/loops',id),stateSha=fingerprint(readFileSync(join(root,'state.json')));
 const approval={schema_version:1,mode:'native_operator_observed_v1',run_id:id,revision:state.revision,state_sha256:stateSha,candidate_sha256:state.engineering.candidate_sha256,approved_by:'Fixture owner',approved_at:'2026-11-11T12:00:00Z',source_reference:'Synthetic owner approval; not real review',visual_review_authorized:true};
 const prepared=prepareNativeReview({repo:f.repo,id,expectedRevision:state.revision,approval});
 assert.throws(()=>blockNativeReview({repo:f.repo,id,expectedRevision:prepared.revision}),/probe|evidência/i);
 const probe=join(f.repo,prepared.reservation.roles[0].write_probe_path);writeFileSync(probe,'unexpected write');
 const blocked=blockNativeReview({repo:f.repo,id,expectedRevision:prepared.revision});
 assert.equal(blocked.status,'review_blocked');assert.equal(blocked.engineering.review_attempts.length,2);assert.equal(blocked.engineering.reviews.length,0);
 assert.equal(readFileSync(probe,'utf8'),'unexpected write');assert.equal(engineeringStatus({repo:f.repo,id}).delivery_valid,false);
 assert.throws(()=>prepareNativeReview({repo:f.repo,id,expectedRevision:blocked.revision,approval}),/estado/i);
});

test('recuperação de escritor efêmero exige evidência terminal e aceite vinculados, sem reiniciar execução', {skip:process.platform!=='linux'}, async t=>{
 const {cpSync,realpathSync}=await import('node:fs');
 const {claimSDDWriter}=await import('../scripts/lib/sdd-workflow.mjs');
 const f=fixture(t);prepareActionPlan(f);
 const delegation=sddDelegation({repo:f.repo,id:'register-task'});
 let state=startTask({repo:f.repo,delegation,phase:'business',provider:'codex'});
 for(let i=0;i<2;i++)state=advanceTask({repo:f.repo,id:state.id,expectedRevision:state.revision,event:{type:'gate_checked'}});
 f.save('src/request.mjs','export const value = 2;\n');
 state=acceptCandidate({repo:f.repo,id:state.id,expectedRevision:state.revision,profile:'node-tests-v1'});
 state=await validateCandidate({repo:f.repo,id:state.id,expectedRevision:state.revision,validator:async()=>({status:'passed',isolation:'unverified',execution_mode:'host_controlled',checks:['inventory','frozen_oracles','host_controls','node-tests-v1'].map(id=>({id,code:0})),test_files:[{path:'src/request.test.mjs',sha256:fingerprint(readFileSync(f.disk('src/request.test.mjs')))}],environment:{platform:'linux',runtime:'synthetic fixture'}})});
 assert.equal(state.status,'review_pending');
 const target=mkdtempSync(join(tmpdir(),'sdd-ephemeral-recovery-'));t.after(()=>rmSync(target,{recursive:true,force:true}));
 cpSync(f.repo,target,{recursive:true});
 const id=state.id,base=join(target,'qa-artifacts/loops',id),statePath=join(base,'state.json'),leasePath=join(target,'.integratech/sdd-writer.json');
 const before=readFileSync(statePath),oldLease=readFileSync(leasePath),owner=JSON.parse(oldLease);
 const evidence={schema_version:1,kind:'operator_verified_github_hosted_job',run_id:id,job_url:'https://github.com/example/fixture/actions/runs/123/job/456',artifact_url:'https://github.com/example/fixture/actions/runs/123/artifacts/789',source_commit:'a'.repeat(40),artifact_sha256:'b'.repeat(64),encrypted_backup_sha256:'c'.repeat(64),state_sha256:fingerprint(before),candidate_sha256:state.engineering.candidate_sha256,source_manager_sha256:owner.manager_sha256,source_lease_sha256:fingerprint(oldLease),platform:'linux',runner:'ubuntu-24.04',job_status:'completed',job_conclusion:'success',completed_at:'2026-01-01T12:00:00Z',observed_at:'2026-01-01T12:01:00Z',verified_by:'Synthetic fixture operator',source_terminated:true,exclusive_restore:true};
 const approval={schema_version:1,mode:'ephemeral_writer_recovery_v1',approved_by:'Synthetic owner',source_reference:'Synthetic exact recovery approval',approved_at:'2026-01-01T12:02:00Z',run_id:id,revision:state.revision,state_sha256:fingerprint(before),candidate_sha256:state.engineering.candidate_sha256,target_manager_sha256:fingerprint(realpathSync.native(target)),evidence_sha256:fingerprint(evidence)};
 const ep=join(tmpdir(),'recovery-evidence-'+fingerprint(target)+'.json'),ap=join(tmpdir(),'recovery-approval-'+fingerprint(target)+'.json');t.after(()=>{rmSync(ep,{force:true});rmSync(ap,{force:true});});
 const run=async(e=evidence,a=approval)=>{writeFileSync(ep,JSON.stringify(e));writeFileSync(ap,JSON.stringify(a));return main(['loop-recover-ephemeral-writer','--repo',target,'--id',id,'--revision',String(state.revision),'--evidence-file',ep,'--approval-file',ap]);};
 assert.throws(()=>claimSDDWriter({repo:target,delegation,phase:'business'}),/escritor/i);
 for(const patch of [{source_terminated:false},{job_status:'in_progress'},{runner:'self-hosted'},{state_sha256:'0'.repeat(64)},{source_lease_sha256:'0'.repeat(64)},{exclusive_restore:false}]){
  const e={...evidence,...patch};await assert.rejects(run(e,{...approval,evidence_sha256:fingerprint(e)}),/recuperação|evidência|estado|escritor/i);
  assert.equal(readFileSync(leasePath).equals(oldLease),true);
 }
 await assert.rejects(run(evidence,{...approval,target_manager_sha256:'0'.repeat(64)}),/aprovação|destino/i);
 const lock=join(target,'qa-artifacts/loops',id+'.transition.lock');writeFileSync(lock,'active');
 await assert.rejects(run(),/EEXIST|lock|bloque/i);rmSync(lock);
 const receipt=await run();assert.equal(receipt.status,'transferred');assert.equal(receipt.recovery.kind,evidence.kind);
 assert.equal(readFileSync(statePath).equals(before),true);
 assert.equal(engineeringStatus({repo:target,id}).status,'review_pending');
 assert.equal(engineeringStatus({repo:target,id}).delivery_valid,false);
 assert.equal(engineeringStatus({repo:target,id}).attempts,1);
 assert.doesNotThrow(()=>claimSDDWriter({repo:target,delegation,phase:'business'}));
 await assert.rejects(run(),/recuperação|escritor|transferência/i);
 const lease=JSON.parse(readFileSync(leasePath)),rpath=join(base,lease.transfer_receipt),sourceLeaseArchive=rpath.replace(/\.json$/,'.source-lease.json');
 assert.equal(readFileSync(sourceLeaseArchive).equals(oldLease),true);
 writeFileSync(sourceLeaseArchive,'{}');assert.throws(()=>claimSDDWriter({repo:target,delegation,phase:'business'}),/recuperação|evidência|transferência/i);
});

// Local projection only: synthetic approvals/reviewer outputs remain fixture evidence.
async function evidenceFixture(t,external=false,withFuture=false){
 const f=external?await attachedFixture(t):fixture(t);
 if(withFuture){f.plan.phases[0].tasks[0].test_paths.push('src/future.test.mjs');f.approval.plan_sha256=f.save(f.state.plan_path,f.plan);f.save(f.state.approval_path,f.approval);}
 const syncGraph=external?f.api.syncGraph:(await import('../scripts/lib/traceability-sync.mjs')).syncGraph;assert.equal(syncGraph({repo:f.repo}).status,'synced');
 f.api.prepareActionPlan(f);const graph=JSON.parse(readFileSync(join(f.repo,'references/traceability-graph.json'),'utf8'));
 const node=graph.nodes.find(n=>n.kind==='task'&&n.source.pointer==='/phases/0/tasks/0');assert.ok(node);
 const inspect=()=>f.api.main(['graph','evidence','--id',node.id,'--repo',f.repo]);
 return {...f,node,inspect};
}
test('graph evidence distinguishes declared, present and missing run without creating state',async t=>{
 const f=await evidenceFixture(t,false,true);const before=inventory(f.repo);const result=await f.inspect();
 assert.equal(result.status,'history_unavailable_or_not_started');assert.equal(result.scope,'local_records_only');assert.equal(result.initialization_recorded,false);assert.equal(result.attempts,null);assert.equal(result.delivery_valid,false);
 assert.deepEqual(result.tests.map(x=>x.source),['present_unverified','unavailable']);assert.ok(result.tests.every(x=>x.evidence==='not_verified'));
 assert.deepEqual(inventory(f.repo),before);assert.equal(existsSync(join(f.repo,'qa-artifacts/loops')),false);
});
test('graph evidence observes historical checkpoint and current inventory separately, then blocks altered artifact',async t=>{
 const f=await evidenceFixture(t);const delegation=sddDelegation({repo:f.repo,id:'register-task'});const id=delegation.task_id;
 startTask({repo:f.repo,delegation,phase:'business',provider:'codex'});let state=advanceTask({repo:f.repo,id,expectedRevision:1,event:{type:'gate_checked'}});state=advanceTask({repo:f.repo,id,expectedRevision:state.revision,event:{type:'gate_checked'}});
 f.save('src/request.mjs','export const value = 2;\n');state=acceptCandidate({repo:f.repo,id,expectedRevision:state.revision,profile:'node-tests-v1'});state=await simulateValidationAndReviews(f,state);
 let record=await f.inspect();assert.equal(record.status,'current_delivery_valid');assert.equal(record.checkpoint,'not_recorded');assert.equal(record.delivery_valid,true);
 const done=completeSDDTask({repo:f.repo,id:'register-task',runId:id});const statePath=`qa-artifacts/loops/${id}/state.json`;const snapshots=[done.receipt,statePath,'references/traceability-graph.json'].map(path=>readFileSync(join(f.repo,path)));
 record=await f.inspect();assert.equal(record.status,'checkpoint_verified_historical');assert.equal(record.current_candidate_matches,true);assert.equal(record.tests[0].evidence,'checkpoint_verified');assert.equal(record.delivery_valid,false); // historical index never authorizes delivery
 assert.equal(record.checkpoint,'verified_historical');assert.deepEqual([done.receipt,statePath,'references/traceability-graph.json'].map(path=>readFileSync(join(f.repo,path))),snapshots);
 f.save('src/request.mjs','export const value = 3;\n');record=await f.inspect();assert.equal(record.status,'checkpoint_verified_historical');assert.equal(record.current_candidate_matches,false);assert.equal(record.delivery_valid,false);
 const receipt=JSON.parse(snapshots[0]);f.save(receipt.evidence[0].path,'changed evidence');record=await f.inspect();assert.equal(record.status,'blocked');assert.equal(record.reason_code,'checkpoint_unverified');assert.equal(record.delivery_valid,false);assert.equal(record.tests[0].evidence,'not_verified');
});
test('graph evidence resolves source in the approved attached root and rejects stale or manual task',async t=>{
 const f=await evidenceFixture(t,true);f.save('src/request.test.mjs','export {};\n');const shadow=join(f.repo,'src/request.test.mjs');mkdirSync(dirname(shadow),{recursive:true});writeFileSync(shadow,'shadow');
 const r=await f.inspect();assert.equal(r.tests[0].source,'present_unverified');rmSync(f.disk('src/request.test.mjs'));const m=await f.inspect();assert.equal(m.tests[0].source,'unavailable');
 const graph=JSON.parse(readFileSync(join(f.repo,'references/traceability-graph.json'),'utf8'));graph.nodes.push({...f.node,id:'manual-task'});f.save('references/traceability-graph.json',graph);
 const manual=await f.api.main(['graph','evidence','--id','manual-task','--repo',f.repo]);assert.equal(manual.status,'blocked');assert.equal(manual.reason_code,'graph_task_not_managed');
 f.save(f.state.plan_path,readFileSync(join(f.repo,f.state.plan_path),'utf8')+'\n');const stale=await f.inspect();assert.equal(stale.status,'blocked');assert.equal(stale.reason_code,'graph_unverified');
});
test('graph evidence never suggests completion when loop passes but planned test attestation is absent',async t=>{
 const f=await evidenceFixture(t);const delegation=sddDelegation({repo:f.repo,id:'register-task'}),id=delegation.task_id;
 startTask({repo:f.repo,delegation,phase:'business',provider:'codex'});let state=advanceTask({repo:f.repo,id,expectedRevision:1,event:{type:'gate_checked'}});state=advanceTask({repo:f.repo,id,expectedRevision:state.revision,event:{type:'gate_checked'}});
 f.save('src/request.mjs','export const value = 2;\n');state=acceptCandidate({repo:f.repo,id,expectedRevision:state.revision,profile:'node-tests-v1'});await simulateValidationAndReviews(f,state,false);
 assert.equal(engineeringStatus({repo:f.repo,id}).delivery_valid,true);assert.throws(()=>completeSDDTask({repo:f.repo,id:'register-task',runId:id}),/execução observada/);
 const projected=await f.inspect();assert.equal(projected.status,'blocked');assert.equal(projected.reason_code,'planned_tests_unverified');assert.equal(projected.loop_delivery_valid,true);assert.equal(projected.delivery_valid,false);assert.equal(projected.tests[0].evidence,'not_verified');
});
test('graph evidence preserves attempt during actual local failure/correction and distinguishes stale review candidate',async t=>{
 const f=await evidenceFixture(t);const delegation=sddDelegation({repo:f.repo,id:'register-task'}),id=delegation.task_id;
 startTask({repo:f.repo,delegation,phase:'business',provider:'codex'});let state=advanceTask({repo:f.repo,id,expectedRevision:1,event:{type:'gate_checked'}});state=advanceTask({repo:f.repo,id,expectedRevision:state.revision,event:{type:'gate_checked'}});
 f.save('src/request.mjs','export const value = -1;\n');state=acceptCandidate({repo:f.repo,id,expectedRevision:state.revision,profile:'node-tests-v1'});state=await validateCandidate({repo:f.repo,id,expectedRevision:state.revision});assert.equal(state.status,'correction_pending');assert.equal(state.attempts,1);
 const path=join(f.repo,`qa-artifacts/loops/${id}/state.json`),before=readFileSync(path);const failed=await f.inspect();assert.equal(failed.status,'execution_recorded');assert.equal(failed.attempts,1);assert.equal(failed.recorded_run_status,'correction_pending');assert.equal(failed.delivery_valid,false);assert.deepEqual(readFileSync(path),before);
 f.save('src/request.mjs','export const value = 2;\n');state=acceptCandidate({repo:f.repo,id,expectedRevision:state.revision,profile:'node-tests-v1'});state=await validateCandidate({repo:f.repo,id,expectedRevision:state.revision});assert.equal(state.status,'review_pending');assert.equal(state.attempts,2);
 const pending=await f.inspect();assert.equal(pending.status,'validation_recorded_review_pending');assert.equal(pending.attempts,2);assert.equal(pending.delivery_valid,false);assert.equal(pending.current_candidate_matches,true);
 f.save('src/request.mjs','export const value = 999;\n');const stale=await f.inspect();assert.equal(stale.status,'blocked');assert.equal(stale.reason_code,'run_stale');assert.equal(stale.delivery_valid,false);
});
test('graph impact offers exact task evidence IDs and product status preserves authoritative next step',async t=>{
 const f=await evidenceFixture(t);const graph=JSON.parse(readFileSync(join(f.repo,'references/traceability-graph.json'),'utf8'));const req=graph.nodes.find(n=>n.kind==='requirement'&&n.source.pointer==='/requirements/0');
 const impact=await main(['graph','impact','--id',req.id,'--repo',f.repo]);assert.deepEqual(impact.evidence_task_ids,[f.node.id]);
 const direct=await main(['graph','impact','--id',f.node.id,'--repo',f.repo]);assert.deepEqual(direct.evidence_task_ids,[f.node.id]);
 const before=inventory(f.repo);const status=await main(['product-status','--repo',f.repo]);assert.equal(status.traceability.scope,'advisory_only');assert.deepEqual(status.traceability.evidence_action.required_inputs,['graph_task_id']);assert.match(status.next_action.command,/\bsdd-status\b/);assert.deepEqual(status.next_action.invocation.args.slice(-2),['--repo',f.repo]);assert.deepEqual(inventory(f.repo),before);
});
test('graph evidence reports lost initialized history without inventing zero attempts or writing replacement',async t=>{
 const f=await evidenceFixture(t);const delegation=sddDelegation({repo:f.repo,id:'register-task'}),id=delegation.task_id;startTask({repo:f.repo,delegation,phase:'business',provider:'codex'});
 const file=join(f.repo,`qa-artifacts/loops/${id}/state.json`);rmSync(file);const marker=join(f.repo,`qa-artifacts/loops/${id}.history.json`),before=readFileSync(marker);const r=await f.inspect();assert.equal(r.status,'history_unavailable_or_not_started');assert.equal(r.initialization_recorded,true);assert.equal(r.attempts,null);assert.equal(r.delivery_valid,false);assert.equal(existsSync(file),false);assert.deepEqual(readFileSync(marker),before);
});
test('graph evidence rejects paired forged inventory and test attestation hashes even if engine status remains valid',async t=>{
 const f=await evidenceFixture(t);const delegation=sddDelegation({repo:f.repo,id:'register-task'}),id=delegation.task_id;
 startTask({repo:f.repo,delegation,phase:'business',provider:'codex'});let state=advanceTask({repo:f.repo,id,expectedRevision:1,event:{type:'gate_checked'}});state=advanceTask({repo:f.repo,id,expectedRevision:state.revision,event:{type:'gate_checked'}});f.save('src/request.mjs','export const value = 2;\n');state=acceptCandidate({repo:f.repo,id,expectedRevision:state.revision,profile:'node-tests-v1'});await simulateValidationAndReviews(f,state);
 const file=`qa-artifacts/loops/${id}/state.json`,stored=JSON.parse(readFileSync(join(f.repo,file),'utf8'));stored.engineering.files.find(x=>x.path==='src/request.test.mjs').sha256='a'.repeat(64);stored.engineering.validation.test_files.find(x=>x.path==='src/request.test.mjs').sha256='a'.repeat(64);f.save(file,stored);
 assert.equal(engineeringStatus({repo:f.repo,id}).delivery_valid,true);assert.throws(()=>completeSDDTask({repo:f.repo,id:'register-task',runId:id}),/execução observada/);
 const before=readFileSync(join(f.repo,file));const projected=await f.inspect();assert.equal(projected.status,'blocked');assert.equal(projected.reason_code,'candidate_inventory_unverified');assert.equal(projected.delivery_valid,false);assert.equal(projected.tests[0].evidence,'not_verified');assert.deepEqual(readFileSync(join(f.repo,file)),before);
});

test('attached SDD graph-ready differs from architecture migration baseline readiness after source drift',async t=>{
 const f=await attachedFixture(t);const {architectureDigest}=await import('../scripts/lib/architecture-decision.mjs');
 const {architectureSourceSnapshot}=await import('../scripts/lib/architecture-inspection.mjs');
 const {generationOptions}=await import('./generation-fixture.mjs');
 const args=generationOptions({name:'Atendimento',presentation:'worker',context:fullContext,decisionRepo:f.repo});
 f.save('references/technology-decision.json',args.technologyDecision);
 const d=args.architectureDecision;d.mode='evolution';d.source_binding_sha256=f.state.source_binding_sha256;d.migration={from_profile:'simple-application',baseline_sha256:architectureSourceSnapshot(f.repo),phases:['register','list'],compatibility:['Preserve owner association'],rollback:['Restore compatible old service and validate ownership'],data_changes:false,irreversible:false,validation_profile:'node-tests-v1'};d.approval.decision_sha256=architectureDigest(d);
 f.save('references/architecture-decision.json',d);Object.assign(f.state,{architecture_mode:'managed-v1',architecture_path:'references/architecture-decision.json',technology_decision_path:'references/technology-decision.json'});f.save('references/project-state.json',f.state);
 f.plan.architecture_sha256=architectureDigest(d);for(const task of f.plan.phases.flatMap(phase=>phase.tasks))task.architecture_impact={classification:'N1',rationale:'Alteração localizada em módulo existente.',signals:['local_change','single_module'],affected_modules:['request'],evidence_requirement_ids:task.requirement_ids,decision_refs:[]};f.approval.plan_sha256=f.save(f.state.plan_path,f.plan);f.save(f.state.approval_path,f.approval);
 f.api.prepareActionPlan(f);
 const status=f.api.sddStatus(f);assert.deepEqual(status.ready,['register-task']);assert.equal(status.project_progress.business_implementation,'graph_ready');assert.equal(status.project_progress.architecture.status,'migration_pending');assert.equal(status.project_progress.architecture.validation_status,'not_run');assert.equal(status.project_progress.architecture.baseline_status,'matches');assert.equal(status.project_progress.execution_authorized,false);
 const delegation=f.api.sddDelegation({repo:f.repo,id:'register-task'});assert.doesNotThrow(()=>f.api.assertSDDTask({repo:f.repo,delegation,phase:'business',starting:true}));
 f.save('src/request.mjs','export const value = 99;');
 const before=readFileSync(join(f.repo,'references/project-state.json'));
 const drift=f.api.sddStatus(f);assert.deepEqual(drift.ready,['register-task']);assert.deepEqual(drift.completed,[]);assert.equal(drift.project_progress.business_implementation,'blocked_architecture_baseline');assert.equal(drift.project_progress.architecture.baseline_status,'drift_before_first_run');assert.equal(drift.project_progress.architecture.validation_status,'not_run');assert.equal(drift.project_progress.execution_authorized,false);assert.equal(drift.project_progress.architecture.source_sha256,architectureSourceSnapshot(f.repo));
 assert.throws(()=>f.api.assertSDDTask({repo:f.repo,delegation,phase:'business',starting:true}),/baseline alterado/);
 assert.deepEqual(readFileSync(join(f.repo,'references/project-state.json')),before);assert.equal(existsSync(join(f.repo,'qa-artifacts/loops',delegation.task_id)),false);
 // A legitimate migration may change its baseline after the first real
 // SDD run exists. The status does not invent a new block or a new approval.
 f.save('src/request.mjs','export const value = 1;\n');
 f.api.startTask({repo:f.repo,delegation,phase:'business',provider:'codex'});
 f.save('src/request.mjs','export const value = 2;\n');
 const resumed=f.api.sddStatus(f);assert.equal(resumed.project_progress.architecture.baseline_status,'drift_with_existing_run');assert.notEqual(resumed.project_progress.business_implementation,'blocked_architecture_baseline');assert.equal(resumed.project_progress.execution_authorized,false);
});
