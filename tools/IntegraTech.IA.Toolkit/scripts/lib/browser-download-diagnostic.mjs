// Optional evidence only, not a gate, and no browser installation/dependency.
import {createHash} from 'node:crypto';
const H=b=>createHash('sha256').update(b).digest('hex');
const kinds=['blob','http_attachment'],states=new Set(['passed','canceled','unsupported','timeout','failed','bytes_mismatch']);
const fail=()=>{throw Error('browser_download_diagnostic_invalid')},need=x=>{if(!x)fail()};
const exact=(x,ks)=>need(x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k)));
const digest=(x,n=64)=>typeof x==='string'&&x.length===n&&/^[a-f0-9]+$/.test(x);
const configKeys=['executorRunId','browserSha256','driver','driverVersion','launchProfileSha256','contextProfileSha256','sandbox'];
const controlText=Object.freeze({blob:'IntegraTech fictional Blob download canary v1\n',http_attachment:'IntegraTech fictional HTTP attachment canary v1\n'});
export function downloadControl(kind){
 need(kinds.includes(kind));const body=Buffer.from(controlText[kind]);
 return Object.freeze({kind,bytes:body.length,sha256:H(body),body});
}
export function downloadBinding(input){
 exact(input,configKeys);
 need(digest(input.executorRunId,32)&&digest(input.browserSha256)&&digest(input.launchProfileSha256)&&digest(input.contextProfileSha256)&&input.sandbox===true);
 need(typeof input.driver==='string'&&/^[a-z][a-z0-9_-]{0,31}$/.test(input.driver)&&typeof input.driverVersion==='string'&&/^\d{1,3}\.\d{1,3}\.\d{1,3}(?:-[a-z0-9.-]{1,20})?$/.test(input.driverVersion));
 const value=Object.fromEntries(configKeys.map(k=>[k,input[k]]));
 return Object.freeze({...value,bindingSha256:H(JSON.stringify(value))});
}
function validateBinding(binding){
 exact(binding,[...configKeys,'bindingSha256']);const rebuilt=downloadBinding(Object.fromEntries(configKeys.map(k=>[k,binding[k]])));need(binding.bindingSha256===rebuilt.bindingSha256);return rebuilt;
}
function validateProbe(probe){
 const v2=probe?.schema==='browser-download-canary-v2';
 exact(probe,['schema','bindingSha256','observations',...(v2?['cleanupStatus','contextReuse']:[])]);
 if(v2)need(['clean','uncertain'].includes(probe.cleanupStatus)&&probe.contextReuse===(probe.cleanupStatus==='clean'?'allowed':'reset_required'));
 need((v2||probe.schema==='browser-download-canary-v1')&&digest(probe.bindingSha256)&&Array.isArray(probe.observations)&&probe.observations.length===2);
 for(const [i,o] of probe.observations.entries()){
  exact(o,['kind','status','observedBytes','observedSha256']);need(o.kind===kinds[i]&&states.has(o.status));const expected=downloadControl(o.kind);
  if(o.status==='passed')need(o.observedBytes===expected.bytes&&o.observedSha256===expected.sha256);
  else if(o.status==='bytes_mismatch')need(Number.isSafeInteger(o.observedBytes)&&o.observedBytes>=0&&o.observedBytes<=4096&&digest(o.observedSha256)&&(o.observedBytes!==expected.bytes||o.observedSha256!==expected.sha256));
  else need(o.observedBytes===null&&o.observedSha256===null);
 }
}
export function inspectDownloadDiagnostic(input){
 exact(input,['binding','probe','applicationStatus']);const binding=validateBinding(input.binding);validateProbe(input.probe);
 need(['passed','failed','not_run'].includes(input.applicationStatus));
 const obs=input.probe.observations.map(o=>Object.freeze({...o}));let status;
 if(binding.bindingSha256!==input.probe.bindingSha256)status='incomparable_binding';
 else if(input.probe.cleanupStatus==='uncertain')status='canary_cleanup_uncertain';
 else if(obs.some(o=>['canceled','bytes_mismatch'].includes(o.status)))status='independent_download_failure_observed';
 else if(obs.every(o=>o.status==='passed'))status=input.applicationStatus==='failed'?'application_failure_not_reproduced_by_canary':'canary_bytes_verified_only';
 else status='canary_inconclusive';
 return Object.freeze({schema:'browser-download-diagnostic-v1',status,applicationStatus:input.applicationStatus,observations:Object.freeze(obs),bindingSha256:binding.bindingSha256,probeBindingSha256:input.probe.bindingSha256,...(input.probe.schema==='browser-download-canary-v2'?{cleanupStatus:input.probe.cleanupStatus,contextReuse:input.probe.contextReuse}:{}),authority:'none',gateEffect:'none',causeEstablished:false});
}
