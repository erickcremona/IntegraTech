import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cli=fileURLToPath(new URL('../scripts/toolkit.mjs',import.meta.url));
const sha=b=>createHash('sha256').update(b).digest('hex');
const encode=v=>Buffer.from(JSON.stringify(v));
const d=c=>c.repeat(64);
const platform=(environment_class='synthetic')=>({os:'windows',arch:'x64',version:'10.0.19045',edition:'home',environment_class});
const binding=phase=>({phase,context_sha256:d('1'),decision_sha256:d('2'),requirements_sha256:d('3'),p0_manifest_sha256:d('4'),candidate_set_sha256:d('5'),adapter_catalog_sha256:d('6'),approval_reference_sha256:d('7'),run_nonce_sha256:d('8'),host:platform(),target:platform(),...(phase==='P1B'?{p1a_packet_sha256:d('9'),fixture_sha256:d('a')}: {})});
const a=()=>({schema_version:1,profile_id:'native-tool-qualification-evidence-v1',evidence_class:'synthetic',binding:binding('P1A'),observations:[{tool_id:'example-compiler',candidate_sha256:d('a'),status:'reported_observed',version:'1.2.3',version_output_sha256:d('b'),provenance_evidence_sha256:d('c')}]});
const b=()=>({schema_version:1,profile_id:'native-tool-qualification-evidence-v1',evidence_class:'synthetic',binding:binding('P1B'),fixture_result:{status:'reported_success',result_receipt_sha256:d('b'),artifact_sha256:d('c'),output_execution:'not_performed'}});
function run(packet,{bytes=encode(packet),bind=sha(encode(packet.binding)),hash=sha(bytes),extra=[],permission=false}={}){
 const root=fileURLToPath(new URL('../../../',import.meta.url));
 const args=[...(permission?['--permission','--allow-fs-read='+root]:[]),cli,'native-qualification-check','--packet-sha256',hash,'--binding-sha256',bind,...extra];
 return spawnSync(process.execPath,args,{input:bytes,encoding:'utf8',timeout:12000,maxBuffer:256*1024});
}
function parsed(r){return JSON.parse(r.stdout);}
function pass(r){assert.equal(r.status,0,r.stderr);const x=parsed(r);assert.equal(x.status,'evidence_contract_validated');assert.equal(x.execution,'not_performed');assert.equal(x.qualification,'not_established');assert.equal(x.host_attestation,'not_verified');assert.equal(x.authorization,'not_verified');assert.equal(x.gate_effect,'none');assert.equal(x.replay_protection,'binding_only_no_state');return x;}
function reject(r,code){assert.equal(r.status,2);const x=parsed(r);assert.equal(x.status,'blocked');assert.equal(x.qualification,'not_established');assert.equal(x.gate_effect,'none');assert.equal(x.reason_code,code);assert.ok(!r.stdout.includes('PRIVATE_CANARY'));assert.ok(!r.stderr.includes('PRIVATE_CANARY'));}
test('P1A synthetic fixture validates metadata only, without promotion or raw fields',()=>{
 const p=a(),x=pass(run(p));assert.equal(x.phase,'P1A');assert.equal(x.evidence_class,'synthetic');assert.equal(x.packet_sha256,sha(encode(p)));assert.equal(x.binding_sha256,sha(encode(p.binding)));assert.equal(x.observation_count,1);assert.ok(!JSON.stringify(x).includes('example-compiler'));assert.ok(!JSON.stringify(x).includes('10.0.19045'));
});
test('P1B is a separately bound compile/link fixture receipt, never execution or product proof',()=>{
 const p=b(),x=pass(run(p));assert.equal(x.phase,'P1B');assert.equal(x.fixture_status,'reported_success');assert.equal(x.p1a_packet_sha256,p.binding.p1a_packet_sha256);
 const orig=sha(encode(p.binding));p.binding.p1a_packet_sha256=d('b');reject(run(p,{bind:orig}),'binding_mismatch');
});
test('external assertion of physical host remains unverified; synthetic cannot claim physical host',()=>{
 const p=a();p.binding.host=platform('physical');reject(run(p),'invalid_packet');
 p.evidence_class='external_assertion';reject(run(p),'invalid_packet');p.binding.target=platform('declared_target');const x=pass(run(p));assert.equal(x.evidence_class,'external_assertion_unverified');assert.equal(x.host_attestation,'not_verified');
});
test('unobserved tools and failed or unrun fixtures are distinct, no invented metadata',()=>{
 for(const status of ['not_run','reported_failure']){const p=a();p.observations[0]={tool_id:'example-compiler',candidate_sha256:d('a'),status};assert.equal(pass(run(p)).observation_count,1);}
 for(const status of ['not_run','reported_failure']){const p=b();p.fixture_result={status,output_execution:'not_performed',...(status==='reported_failure'?{result_receipt_sha256:d('b')}: {})};assert.equal(pass(run(p)).fixture_status,status);}
});
test('independent exact-byte and binding digests reject tampering',()=>{
 const p=a(),original=sha(encode(p)),bind=sha(encode(p.binding));p.binding.requirements_sha256=d('f');reject(run(p,{hash:original}),'hash_mismatch');reject(run(p,{bind}),'binding_mismatch');
 for(const k of ['p0_manifest_sha256','candidate_set_sha256','adapter_catalog_sha256','approval_reference_sha256','run_nonce_sha256']){const v=a();v.binding[k]=d('f');reject(run(v,{bind:sha(encode(a().binding))}),'binding_mismatch');}
});
test('strict closed packet rejects malformed IDs, paths, commands, forged flags and phase crossover',()=>{
 const cases=[p=>p.path='PRIVATE_CANARY',p=>p.binding.command='PRIVATE_CANARY',p=>p.observations[0].command='PRIVATE_CANARY',p=>p.observations[0].tool_id='../PRIVATE_CANARY',p=>p.observations[0].status='ready',p=>p.observations[0].version='1.2\n',p=>p.observations.push({...p.observations[0]}),p=>p.observations[0].candidate_sha256='INVALID',p=>p.binding.host.arch='bogus',p=>p.binding.host.version='PRIVATE_CANARY',p=>p.binding.host.edition='PRIVATE_CANARY',p=>p.binding.p1a_packet_sha256=d('b'),p=>p.binding.phase='P1B',p=>delete p.observations[0].provenance_evidence_sha256,p=>p.evidence_class='verified',p=>p.observations[0].status='not_run'];
 for(const change of cases){const p=a();change(p);reject(run(p),'invalid_packet');}
 const p=b();p.fixture_result.output_execution='performed';reject(run(p),'invalid_packet');
 const q=b();q.fixture_result.status='reported_failure';reject(run(q),'invalid_packet');
});
test('noncanonical encoding, duplicate flags and fields, oversized inputs reject; optional LF binds exactly',()=>{
 const p=a(),s=JSON.stringify(p);
 for(const bytes of [Buffer.from(' '+s),Buffer.from(s.replace('"schema_version":1','"schema_version":1,"schema_version":1')),Buffer.from(s+'\n\n'),Buffer.from([0xff])])reject(run(p,{bytes}),'noncanonical_packet');
 reject(run(p,{bytes:Buffer.alloc(256*1024+1,32)}),'resource_limit');
 reject(run(p,{extra:['--file','PRIVATE_CANARY']}),'invalid_arguments');
 reject(run(p,{extra:['--packet-sha256',d('f')]}),'invalid_arguments');
 assert.equal(pass(run(p,{bytes:Buffer.from(s+'\n')})).packet_sha256,sha(Buffer.from(s+'\n')));
});
test('metadata CLI needs no fs-write or child-process grant',()=>{pass(run(a(),{permission:true}));pass(run(b(),{permission:true}));});
test('OS must be a scalar string in both platform declarations',()=>{
 for(const field of ['host','target'])for(const value of [['windows'],null,12,{name:'windows'}]){const p=a();p.binding[field].os=value;reject(run(p),'invalid_packet');}
});
test('closed observation bounds, BOM and malformed digests remain enforced',()=>{
 const p=a();p.observations=Array.from({length:40},(_,i)=>({...a().observations[0],tool_id:'tool-'+i}));assert.equal(pass(run(p)).observation_count,40);
 const q=a();q.observations=[];reject(run(q),'invalid_packet');
 p.observations.push({...a().observations[0],tool_id:'tool-40'});reject(run(p),'invalid_packet');
 const v=a();reject(run(v,{bytes:Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),encode(v)])}),'noncanonical_packet');
 reject(run(v,{hash:'a'.repeat(63)+'\n'}),'invalid_arguments');
 const w=b();w.binding.p1a_packet_sha256='a'.repeat(63)+'\n';reject(run(w),'invalid_packet');
});
