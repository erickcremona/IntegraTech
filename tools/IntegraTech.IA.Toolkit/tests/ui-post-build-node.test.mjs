import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as ui from '../scripts/lib/ui-isolated-linux.mjs';
const a='tests/with-assets.test.mjs', b='tests/without-assets.test.mjs', browser='frontend/tests/flow.spec.mjs', axe='frontend/tests/flow.a11y.spec.mjs';
const marker='ui-node-after-build:'+a, hash=x=>createHash('sha256').update(x).digest('hex');
const rows=[a,b,browser,axe].map(p=>[p,Buffer.from('synthetic '+p)]), requiredUiChecks=['ui_build','ui_browser','ui_accessibility'];
const opts={buffers:rows,frozen:rows,requestedTests:rows.map(x=>x[0]),requiredUiChecks};
test('explicit declaration is a strict path subset, never a free command or implicit inference',()=>{
 assert.deepEqual(ui.postBuildNodePaths(['node --test',marker],[a,b]),[a]);
 assert.deepEqual(ui.postBuildNodePaths(['node --test'],[a,b]),[]);
 for(const invalid of ['ui-node-after-build:','ui-node-after-build:../x.test.mjs','ui-node-after-build:'+a+' ; echo x','ui-node-after-build:'+browser,'ui-node-after-build:'+b])assert.throws(()=>ui.postBuildNodePaths([invalid],[a,browser]),/ui_post_build_tests_invalid/);
 assert.throws(()=>ui.postBuildNodePaths([marker,marker],[a]),/ui_post_build_tests_invalid/);
});
test('pre/post-build partition preserves every Node path once and refuses undeclared or non-Node paths',()=>{
 const nodeRows=[a,b].map(p=>({path:p,sha256:hash(p)}));
 assert.deepEqual(ui.partitionUiNodeTests(nodeRows,[a]),{before:[nodeRows[1]],after:[nodeRows[0]]});
 assert.deepEqual(ui.partitionUiNodeTests(nodeRows,[]),{before:nodeRows,after:[]});
 assert.equal(ui.uiPlan({...opts,postBuildNodeTests:[a]}).reason,undefined);
 for(const bad of [[browser],[a,a],['tests/missing.test.mjs'],['../x.test.mjs']])assert.equal(ui.uiPlan({...opts,postBuildNodeTests:bad}).reason,'ui_post_build_tests_invalid');
 assert.equal(ui.uiPlan({...opts,requestedTests:[b,browser,axe],postBuildNodeTests:[a]}).reason,'ui_post_build_tests_invalid');
 assert.equal(ui.uiPlan({...opts,buffers:[[a,Buffer.from("import {test} from '@playwright/test'")],...rows.slice(1)],postBuildNodeTests:[a]}).reason,'ui_post_build_tests_invalid');
 assert.equal(ui.uiPlan({...opts,requiredUiChecks:[],postBuildNodeTests:[a]}).reason,'ui_post_build_tests_invalid');
});
const pair=rows=>hash(JSON.stringify(rows.map(r=>[r.path,r.sha256]).sort(([x],[y])=>x.localeCompare(y,'en'))));
const sources=rows.map(([path,bytes])=>({path,sha256:hash(bytes)}));
const state={ownership:{read:['tests','frontend'],write:[]},engineering:{files:sources},oracle_files:sources,delegation:{sdd:{task_id:'synthetic'},validation_commands:[marker],evidence_required:sources.map(x=>x.path)}};
const evidence=()=>{const v={backend:ui.DOCKER_BACKEND,isolation:'verified',image_id:'sha256:'+hash('image'),inputs_sha256:pair(sources),oracles_sha256:pair(sources)};for(const k of ['cache_sha256','browser_sha256','source_manifest_sha256','source_approval_sha256','source_evidence_sha256','frozen_dependencies_sha256','candidate_dependencies_sha256','frozen_dist_sha256','candidate_dist_sha256'])v[k]=hash(k);const tr=(p,kind)=>({...sources.find(x=>x.path===p),kind,test_count:1});v.frozen_test_files=[tr(browser,'browser'),tr(axe,'accessibility'),{...tr(a,'node_after_build'),dist_sha256:v.frozen_dist_sha256}];v.candidate_test_files=structuredClone(v.frozen_test_files);v.candidate_test_files[2].dist_sha256=v.candidate_dist_sha256;return v;};
test('post-build observations must match exact declared source identities in both snapshots',()=>{
 const v=evidence();assert.equal(ui.validUiExecution(v),true);assert.equal(ui.uiExecutionMatchesState(v,state),true);
 for(const mutate of [e=>e.frozen_test_files.pop(),e=>e.candidate_test_files.pop(),e=>e.candidate_test_files[2].sha256=hash('wrong'),e=>e.candidate_test_files[2].test_count=0,e=>e.candidate_test_files.push(e.candidate_test_files[2]),e=>e.candidate_test_files[2].kind='browser',e=>e.frozen_dist_sha256='wrong',e=>e.frozen_test_files[2].dist_sha256=e.candidate_dist_sha256,e=>delete e.candidate_test_files[2].dist_sha256,e=>e.candidate_dist_sha256=hash('other-dist')]){const x=evidence();mutate(x);assert.equal(ui.uiExecutionMatchesState(x,state),false)}
 const legacy=structuredClone(state);legacy.delegation.validation_commands=[];assert.equal(ui.uiExecutionMatchesState(v,legacy),false);v.frozen_test_files.pop();v.candidate_test_files.pop();assert.equal(ui.uiExecutionMatchesState(v,legacy),true);
 const nonSdd=structuredClone(state);delete nonSdd.delegation.sdd;assert.equal(ui.uiExecutionMatchesState(evidence(),nonSdd),false);
});
