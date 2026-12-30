import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {downloadBinding,downloadControl,inspectDownloadDiagnostic} from '../scripts/lib/browser-download-diagnostic.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const cfg={executorRunId:'1'.repeat(32),browserSha256:'2'.repeat(64),driver:'playwright',driverVersion:'1.65.0',launchProfileSha256:'3'.repeat(64),contextProfileSha256:'4'.repeat(64),sandbox:true};
const binding=downloadBinding(cfg);
function observed(kind,status){const c=downloadControl(kind);return {kind,status,observedBytes:status==='passed'?c.bytes:null,observedSha256:status==='passed'?c.sha256:null};}
const probe=(blob='passed',http='passed')=>({schema:'browser-download-canary-v1',bindingSha256:binding.bindingSha256,observations:[observed('blob',blob),observed('http_attachment',http)]});
const inspect=(result=probe(),status='failed',b=binding)=>inspectDownloadDiagnostic({binding:b,probe:result,applicationStatus:status});
test('closed binding is deterministic, differs with executor/profile/browser and disallows path or sandbox relaxation',()=>{
 assert.deepEqual(downloadBinding(cfg),binding);assert.match(binding.bindingSha256,/^[a-f0-9]{64}$/);
 for(const edit of [{executorRunId:'5'.repeat(32)},{browserSha256:'5'.repeat(64)},{contextProfileSha256:'5'.repeat(64)},{launchProfileSha256:'5'.repeat(64)}])assert.notEqual(downloadBinding({...cfg,...edit}).bindingSha256,binding.bindingSha256);
 for(const edit of [{sandbox:false},{executablePath:'/secret'},{driverVersion:'/private/path'},{executorRunId:'my-laptop'}])assert.throws(()=>downloadBinding({...cfg,...edit}));
});
test('independent cancellation is not a skip or a proven cause; application status preserved',()=>{
 const result=inspect(probe('canceled','canceled'));
 assert.equal(result.status,'independent_download_failure_observed');assert.equal(result.applicationStatus,'failed');assert.equal(result.gateEffect,'none');
 assert.equal(result.authority,'none');assert.equal(result.causeEstablished,false);
 assert.equal(inspect(probe('canceled','canceled'),'passed').applicationStatus,'passed');
});
test('passing exact synthetic bytes does not bless product; mismatched configuration incomparable',()=>{
 assert.equal(inspect().status,'application_failure_not_reproduced_by_canary');
 assert.equal(inspect(probe(),'not_run').status,'canary_bytes_verified_only');
 assert.equal(inspect(probe(),'failed',downloadBinding({...cfg,browserSha256:'9'.repeat(64)})).status,'incomparable_binding');
});
test('unknown, unsupported and timed out controls are inconclusive, observed mismatched bytes failure',()=>{
 for(const s of ['unsupported','timeout','failed'])assert.equal(inspect(probe(s,s)).status,'canary_inconclusive');
 const r=probe();r.observations[0]={kind:'blob',status:'bytes_mismatch',observedBytes:3,observedSha256:hash(Buffer.from('bad'))};
 assert.equal(inspect(r).status,'independent_download_failure_observed');
});
test('reject fabricated success, raw errors or secret fields, duplicate/missing case, invalid status or malformed digest',()=>{
 for(const change of [
  x=>x.observations[0].observedSha256='f'.repeat(64),x=>x.observations[0].observedBytes++,x=>x.observations[0].rawError='/secret',x=>x.privatePath='/home/private',x=>x.observations[1]=x.observations[0],x=>x.observations.pop(),x=>x.observations[0].status='skip',x=>x.bindingSha256='x',x=>x.observations.reverse()
 ]){const r=probe();change(r);assert.throws(()=>inspect(r));}
});
test('an oversized file prefix is never represented as an exact whole-file digest',()=>{
 const r=probe();r.observations[0]={kind:'blob',status:'bytes_mismatch',observedBytes:4097,observedSha256:'e'.repeat(64)};
 assert.throws(()=>inspect(r));
});
test('v2 cleanup uncertainty overrides matching verified bytes without changing actual app result',()=>{
 const p=probe();p.schema='browser-download-canary-v2';p.cleanupStatus='uncertain';p.contextReuse='reset_required';
 assert.equal(inspect(p,'passed').status,'canary_cleanup_uncertain');assert.equal(inspect(p,'passed').applicationStatus,'passed');
 const q={...p,contextReuse:'allowed'};assert.throws(()=>inspect(q));
});
