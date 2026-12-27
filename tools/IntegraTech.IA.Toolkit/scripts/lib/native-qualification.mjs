// P1 offline evidence contract. It never collects, executes, or attests a host.
// Only explicitly supplied, independently bound metadata is examined.
import {createHash} from 'node:crypto';
const PROFILE='native-tool-qualification-evidence-v1';
const MAX_BYTES=256*1024, MAX_OBSERVATIONS=40;
const digest=v=>typeof v==='string'&&v.length===64&&/^[a-f0-9]+$/.test(v);
const version=v=>typeof v==='string'&&v.length<=35&&/^\d{1,8}(?:\.\d{1,8}){1,3}$/.exec(v)?.[0]===v;
const toolId=v=>typeof v==='string'&&v.length<=40&&/^[a-z][a-z0-9-]*$/.exec(v)?.[0]===v;
const hash=b=>createHash('sha256').update(b).digest('hex');
const exact=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const fail=reason=>{throw Object.assign(new Error('Evidência P1 rejeitada.'),{nativeQualificationReason:reason});};
const require=(ok,reason='invalid_packet')=>{if(!ok)fail(reason);};
const common=()=>({profile_id:PROFILE,mode:'metadata_only',execution:'not_performed',qualification:'not_established',host_attestation:'not_verified',authorization:'not_verified',network_isolation:'not_asserted',gate_effect:'none',replay_protection:'binding_only_no_state'});
const bindingDigests=['context_sha256','decision_sha256','requirements_sha256','p0_manifest_sha256','candidate_set_sha256','adapter_catalog_sha256','approval_reference_sha256','run_nonce_sha256'];
const editions={windows:['home','pro','enterprise','education','server','other','unknown'],linux:['community','enterprise','other','unknown'],macos:['other','unknown'],android:['other','unknown']};
function platform(p,synthetic){
  require(exact(p,['os','arch','version','edition','environment_class'])&&typeof p.os==='string'&&Object.hasOwn(editions,p.os)&&editions[p.os].includes(p.edition)&&['x86','x64','arm','arm64','riscv64'].includes(p.arch)&&version(p.version)&&['synthetic','ci','virtual','physical','declared_target'].includes(p.environment_class));
  require(synthetic?p.environment_class==='synthetic':p.environment_class!=='synthetic');
}
export function inspectNativeQualification(bytes,{packetHash,bindingHash}={}){
  require(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=MAX_BYTES,'resource_limit');
  require([packetHash,bindingHash].every(digest),'invalid_arguments');
  const computed=hash(bytes);require(computed===packetHash,'hash_mismatch');
  let value;
  try{
    let text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
    if(text.endsWith('\n'))text=text.slice(0,-1);
    value=JSON.parse(text);
    require(JSON.stringify(value)===text,'noncanonical_packet');
  }catch{fail('noncanonical_packet');}
  const phase=value?.binding?.phase, isA=phase==='P1A', isB=phase==='P1B';
  require((isA||isB)&&exact(value,['schema_version','profile_id','evidence_class','binding',isA?'observations':'fixture_result'])&&value.schema_version===1&&value.profile_id===PROFILE&&['synthetic','external_assertion'].includes(value.evidence_class));
  const binding=value.binding, extra=isB?['p1a_packet_sha256','fixture_sha256']:[];
  require(exact(binding,['phase',...bindingDigests,'host','target',...extra])&&[...bindingDigests,...extra].every(k=>digest(binding[k])));
  require(hash(Buffer.from(JSON.stringify(binding)))===bindingHash,'binding_mismatch');
  const synthetic=value.evidence_class==='synthetic';
  platform(binding.host,synthetic);platform(binding.target,synthetic);
  const result={...common(),status:'evidence_contract_validated',phase,evidence_class:synthetic?'synthetic':'external_assertion_unverified',packet_sha256:computed,binding_sha256:bindingHash};
  if(isA){
    const entries=value.observations;
    require(Array.isArray(entries)&&entries.length>0&&entries.length<=MAX_OBSERVATIONS);
    const ids=new Set();
    for(const entry of entries){
      const status=entry?.status, observed=status==='reported_observed';
      require(['reported_observed','reported_failure','not_run'].includes(status)&&exact(entry,['tool_id','candidate_sha256','status',...(observed?['version','version_output_sha256','provenance_evidence_sha256']:[])])&&toolId(entry.tool_id)&&digest(entry.candidate_sha256)&&!ids.has(entry.tool_id));
      ids.add(entry.tool_id);
      if(observed)require(version(entry.version)&&digest(entry.version_output_sha256)&&digest(entry.provenance_evidence_sha256));
    }
    result.observation_count=entries.length;
  }else{
    const fixture=value.fixture_result,status=fixture?.status;
    require(['reported_success','reported_failure','not_run'].includes(status)&&exact(fixture,['status','output_execution',...(status==='not_run'?[]:['result_receipt_sha256']),...(status==='reported_success'?['artifact_sha256']:[])])&&fixture.output_execution==='not_performed');
    if(status!=='not_run')require(digest(fixture.result_receipt_sha256));
    if(status==='reported_success')require(digest(fixture.artifact_sha256));
    result.fixture_status=status;
    result.p1a_packet_sha256=binding.p1a_packet_sha256;
  }
  return result;
}
const reasons=new Set(['invalid_arguments','invalid_packet','binding_mismatch','hash_mismatch','resource_limit','noncanonical_packet','stdin_required','stdin_timeout','stdin_unavailable']);
export function nativeQualificationFailure(error){
  const reason=error?.nativeQualificationReason;
  return {...common(),status:'blocked',reason_code:reasons.has(reason)?reason:'invalid_arguments'};
}
function boundedStdin(stream){
  return new Promise((resolve,reject)=>{
    let size=0,done=false;const chunks=[];
    const finish=reason=>{
      if(done)return;done=true;clearTimeout(timer);
      stream.off('data',data);stream.off('end',end);stream.off('error',onError);stream.pause();
      if(reason){stream.destroy();reject(Object.assign(new Error('Evidência P1 rejeitada.'),{nativeQualificationReason:reason}));}
      else resolve(Buffer.concat(chunks,size));
    };
    const data=chunk=>{if(!Buffer.isBuffer(chunk)||chunk.length>MAX_BYTES-size)return finish('resource_limit');size+=chunk.length;chunks.push(chunk);};
    const end=()=>finish(),onError=()=>finish('stdin_unavailable');
    const timer=setTimeout(()=>finish('stdin_timeout'),5000);
    if(stream.isTTY)return finish('stdin_required');
    stream.on('data',data);stream.once('end',end);stream.once('error',onError);
  });
}
export async function nativeQualificationCommand(options,stream=process.stdin){
  require(exact(options,['packet-sha256','binding-sha256'])&&Object.values(options).every(digest),'invalid_arguments');
  return inspectNativeQualification(await boundedStdin(stream),{packetHash:options['packet-sha256'],bindingHash:options['binding-sha256']});
}
