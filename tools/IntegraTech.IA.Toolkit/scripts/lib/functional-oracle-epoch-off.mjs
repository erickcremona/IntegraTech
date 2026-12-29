// Optional, pure OFF proposal inspector. Never called by a validator, loop,
// architecture, approval, dispatch or writer. This does NOT verify authority,
// semantic oracle equivalence, execution, durable history or custody of inputs.
// The caller supplies every expected binding; coherent fabrication is possible.
// An independent authority must establish provenance OUTSIDE this diagnostic.
import {createHash} from 'node:crypto';
const MAX_PACKET=256*1024,MAX_FILES=2048,MAX_FILE=2*1024*1024,MAX_TOTAL=32*1024*1024,MAX_ROWS=1024;
const base=Object.freeze({mode:'off',executionAuthorized:false,gateSatisfied:false,reviewAuthorityVerified:false,observedExecutionVerified:false,replayCheck:'supplied_history_only'});
const fail=reason=>{throw Object.assign(new Error('blocked'),{reason})};
const need=(ok,reason='shape')=>{if(!ok)fail(reason)};
const sha=b=>createHash('sha256').update(b).digest('hex');
const plain=o=>o!==null&&typeof o==='object'&&Object.getPrototypeOf(o)===Object.prototype;
const shape=(o,keys,reason='shape')=>need(plain(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k)),reason);
const id=s=>typeof s==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(s);
const hex=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const order=(a,b)=>a<b?-1:a>b?1:0;
const pathName=p=>typeof p==='string'&&p.length<=240&&/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(p)&&!p.split('/').some(x=>x==='.'||x==='..');
const cleanList=(a,check,limit=MAX_ROWS)=>Array.isArray(a)&&a.length>0&&a.length<=limit&&a.every(check)&&new Set(a).size===a.length;
function canonicalNode(v,depth=0){
 need(depth<=24,'canonical');
 if(v===null||typeof v==='string'||typeof v==='boolean')return v;
 if(typeof v==='number'){need(Number.isSafeInteger(v),'canonical');return v;}
 if(Array.isArray(v)){need(v.length<=MAX_FILES,'canonical');return v.map(x=>canonicalNode(x,depth+1));}
 need(plain(v)&&Object.keys(v).length<=MAX_FILES,'canonical');
 return Object.fromEntries(Object.keys(v).sort(order).map(k=>[k,canonicalNode(v[k],depth+1)]));
}
const canonical=v=>Buffer.from(JSON.stringify(canonicalNode(v)),'utf8');
const fingerprint=v=>sha(canonical(v));
const equal=(a,b)=>canonical(a).equals(canonical(b));
function decode(b,limit=MAX_PACKET,reason='canonical'){
 need(Buffer.isBuffer(b)&&b.length>0&&b.length<=limit,reason);
 try{const s=new TextDecoder('utf-8',{fatal:true}).decode(b),v=JSON.parse(s);need(canonical(v).equals(b),reason);return v;}
 catch{fail(reason);}
}
function inventory(m){
 need(m instanceof Map&&m.size>0&&m.size<=MAX_FILES,'baseline_binding');const rows=[],lower=new Set();let total=0;
 for(const [path,b] of m){need(pathName(path)&&!lower.has(path.toLowerCase())&&Buffer.isBuffer(b)&&b.length<=MAX_FILE,'baseline_binding');lower.add(path.toLowerCase());total+=b.length;need(total<=MAX_TOTAL,'baseline_binding');rows.push({path,sha256:sha(b),bytes:b.length});}
 rows.sort((a,b)=>order(a.path,b.path));return fingerprint(rows);
}
function scopeShape(s,reason='shape'){shape(s,['repositoryId','projectId','planSha256','architectureSha256'],reason);need(id(s.repositoryId)&&id(s.projectId)&&hex(s.planSha256)&&hex(s.architectureSha256),reason);}
function epochShape(e){shape(e,['id','baselineSha256','planSha256','architectureSha256'],'epoch_binding');need(id(e.id)&&hex(e.baselineSha256)&&hex(e.planSha256)&&hex(e.architectureSha256),'epoch_binding');}
function originalShape(o,reason='original_binding'){
 shape(o,['rowId','path','sha256','caseId','requirementIds','assertionIds'],reason);
 need(id(o.rowId)&&pathName(o.path)&&hex(o.sha256)&&id(o.caseId)&&cleanList(o.requirementIds,id)&&cleanList(o.assertionIds,id),reason);
}
function proofRef(p){shape(p,['id','sha256'],'evidence_binding');need(id(p.id)&&hex(p.sha256),'evidence_binding');}
function proof({ref,expected,t,seen,scopeSha,epoch}){
 proofRef(ref);need(!seen.has(ref.id),'evidence_binding');seen.add(ref.id);
 const b=t.evidence.get(ref.id),log=t.logs.get(ref.id);
 need(Buffer.isBuffer(b)&&sha(b)===ref.sha256&&Buffer.isBuffer(log)&&log.length>0&&log.length<=MAX_FILE,'evidence_binding');
 const d=decode(b,MAX_PACKET,'evidence_binding');shape(d,['schemaVersion','evidenceId','scopeSha256','epochId','epochSha256','baselineSha256','path','oracleSha256','caseId','assertionIds','observation','testCount','runId','logSha256'],'evidence_binding');
 need(d.schemaVersion===1&&d.evidenceId===ref.id&&d.scopeSha256===scopeSha&&d.epochId===epoch.id&&d.epochSha256===fingerprint(epoch)&&d.baselineSha256===epoch.baselineSha256&&d.path===expected.path&&d.oracleSha256===expected.sha256&&d.caseId===expected.caseId&&equal(d.assertionIds,expected.assertionIds)&&d.observation==='reported_pass'&&Number.isSafeInteger(d.testCount)&&d.testCount>0&&d.testCount<=100000&&id(d.runId)&&d.logSha256===sha(log),'evidence_binding');
}
function boundedMap(m,reason,maxEntries=MAX_ROWS*2,max=MAX_TOTAL){
 need(m instanceof Map&&m.size<=maxEntries,reason);let total=0;for(const [k,b] of m){need(id(k)&&Buffer.isBuffer(b)&&b.length>0&&b.length<=MAX_FILE,reason);total+=b.length;need(total<=max,reason);}
}
function historyShape(h){shape(h,['usedTransitionIds','usedPacketSha256','usedEpochIds'],'replay');for(const [k,v] of Object.entries(h)){const check=k==='usedPacketSha256'?hex:id;need(Array.isArray(v)&&v.length<=MAX_FILES&&v.every(check)&&new Set(v).size===v.length,'replay');}}
export function inspectFunctionalOracleEpoch(packetBytes,supplied){
 try{
  const p=decode(packetBytes),packetSha256=sha(packetBytes);shape(p,['core','references']);
  const c=p.core;shape(c,['schemaVersion','transitionId','scope','oldEpoch','newEpoch','requirementsSha256','originalsSha256','rows']);
  need(c.schemaVersion===1&&id(c.transitionId)&&hex(c.requirementsSha256)&&hex(c.originalsSha256));
  shape(supplied,['scope','expectedTransitionId','expectedOldEpoch','expectedNewEpoch','requirements','originals','requiredRoles','implementerId','history','oldFiles','newFiles','evidence','logs','references']);
  const t=supplied;scopeShape(c.scope);scopeShape(t.scope,'scope_binding');need(equal(c.scope,t.scope)&&c.transitionId===t.expectedTransitionId,'scope_binding');
  epochShape(c.oldEpoch);epochShape(c.newEpoch);epochShape(t.expectedOldEpoch);epochShape(t.expectedNewEpoch);need(c.oldEpoch.id!==c.newEpoch.id&&c.oldEpoch.id===t.expectedOldEpoch.id&&c.newEpoch.id===t.expectedNewEpoch.id&&c.oldEpoch.planSha256===t.expectedOldEpoch.planSha256&&c.oldEpoch.architectureSha256===t.expectedOldEpoch.architectureSha256&&c.newEpoch.planSha256===t.expectedNewEpoch.planSha256&&c.newEpoch.architectureSha256===t.expectedNewEpoch.architectureSha256&&c.newEpoch.planSha256===c.scope.planSha256&&c.newEpoch.architectureSha256===c.scope.architectureSha256,'epoch_binding');
  historyShape(t.history);need(t.history.usedEpochIds.includes(c.oldEpoch.id)&&!t.history.usedEpochIds.includes(c.newEpoch.id)&&!t.history.usedTransitionIds.includes(c.transitionId)&&!t.history.usedPacketSha256.includes(packetSha256),'replay');
  need(c.oldEpoch.baselineSha256===t.expectedOldEpoch.baselineSha256&&c.newEpoch.baselineSha256===t.expectedNewEpoch.baselineSha256&&inventory(t.oldFiles)===c.oldEpoch.baselineSha256&&inventory(t.newFiles)===c.newEpoch.baselineSha256&&c.oldEpoch.baselineSha256!==c.newEpoch.baselineSha256,'baseline_binding');
  need(Array.isArray(t.requirements)&&t.requirements.length>0&&t.requirements.length<=MAX_ROWS&&fingerprint(t.requirements)===c.requirementsSha256,'requirement_binding');
  const req=new Map();
  for(const x of t.requirements){shape(x,['id','kind'],'requirement_binding');need(id(x.id)&&!req.has(x.id)&&['version_bound','positive_product','invariant'].includes(x.kind),'requirement_binding');req.set(x.id,x.kind);}
  need(Array.isArray(t.originals)&&t.originals.length>0&&t.originals.length<=MAX_ROWS&&fingerprint(t.originals)===c.originalsSha256,'original_binding');
  const old=new Map(),oldCases=new Set(),covered=new Set();
  for(const o of t.originals){originalShape(o);const key=o.path+'|'+o.caseId;need(!old.has(o.rowId)&&!oldCases.has(key)&&o.requirementIds.every(x=>req.has(x)),'original_binding');old.set(o.rowId,o);oldCases.add(key);o.requirementIds.forEach(x=>covered.add(x));const b=t.oldFiles.get(o.path),n=t.newFiles.get(o.path);need(Buffer.isBuffer(b)&&sha(b)===o.sha256,'original_binding');need(Buffer.isBuffer(n)&&sha(n)===o.sha256,'frozen_original_preservation');}
  need(covered.size===req.size,'requirement_binding');
  need(Array.isArray(c.rows)&&c.rows.length===old.size,'row_inventory');
  boundedMap(t.evidence,'evidence_binding');boundedMap(t.logs,'evidence_binding');boundedMap(t.references,'reference_binding',16,MAX_PACKET);
  const scopeSha=fingerprint(c.scope),seenRows=new Set(),seenEvidence=new Set(),seenCurrentCases=new Set();let retained=0,historicalSuccessors=0;
  for(const r of c.rows){
   shape(r,['rowId','original','disposition','historical','successor']);
   need(old.has(r.rowId)&&!seenRows.has(r.rowId),'row_inventory');seenRows.add(r.rowId);
   originalShape(r.original);const o=old.get(r.rowId);need(equal(o,r.original),'original_binding');
   need(['retain_current','historical_successor'].includes(r.disposition));
   if(r.disposition==='historical_successor')need(o.requirementIds.every(x=>req.get(x)==='version_bound'),'positive_requirement');
   const s=r.successor;shape(s,['path','sha256','caseId','assertionIds','evidence']);need(pathName(s.path)&&hex(s.sha256)&&id(s.caseId)&&cleanList(s.assertionIds,id));
   need(equal(s.assertionIds,o.assertionIds),'assertion_coverage');
   const current=t.newFiles.get(s.path);need(Buffer.isBuffer(current)&&sha(current)===s.sha256,'baseline_binding');
   const currentKey=s.path+'|'+s.caseId;need(!seenCurrentCases.has(currentKey),'assertion_coverage');seenCurrentCases.add(currentKey);
   if(r.disposition==='retain_current'){need(s.path===o.path&&s.sha256===o.sha256&&s.caseId===o.caseId,'original_binding');retained++;}
   else{need(s.path!==o.path&&!t.oldFiles.has(s.path)&&!oldCases.has(currentKey),'original_binding');historicalSuccessors++;}
   proof({ref:r.historical,expected:o,t,seen:seenEvidence,scopeSha,epoch:c.oldEpoch});
   proof({ref:s.evidence,expected:s,t,seen:seenEvidence,scopeSha,epoch:c.newEpoch});
  }
  need(seenRows.size===old.size,'row_inventory');need(seenEvidence.size===t.evidence.size&&seenEvidence.size===t.logs.size,'evidence_binding');
  need(cleanList(t.requiredRoles,id,8)&&['owner','architecture','qa'].every(k=>t.requiredRoles.includes(k))&&id(t.implementerId),'reference_binding');
  need(Array.isArray(p.references)&&p.references.length===t.requiredRoles.length&&t.references.size===t.requiredRoles.length,'reference_binding');
  const roles=new Set(),actors=new Set(),transitionSha256=fingerprint(c);
  for(const a of p.references){shape(a,['role','sha256'],'reference_binding');need(t.requiredRoles.includes(a.role)&&!roles.has(a.role)&&hex(a.sha256),'reference_binding');roles.add(a.role);const b=t.references.get(a.role);need(Buffer.isBuffer(b)&&sha(b)===a.sha256,'reference_binding');
   const d=decode(b,MAX_PACKET,'reference_binding');shape(d,['schemaVersion','role','actorId','decision','transitionSha256','scopeSha256','oldBaselineSha256','newBaselineSha256'],'reference_binding');
   need(d.schemaVersion===1&&d.role===a.role&&id(d.actorId)&&d.actorId!==t.implementerId&&!actors.has(d.actorId)&&d.decision==='acknowledged_reference'&&d.transitionSha256===transitionSha256&&d.scopeSha256===scopeSha&&d.oldBaselineSha256===c.oldEpoch.baselineSha256&&d.newBaselineSha256===c.newEpoch.baselineSha256,'reference_binding');actors.add(d.actorId);
  }
  return {...base,status:'consistent_unverified',rows:old.size,retained,historicalSuccessors,packetSha256};
 }catch(e){return {...base,status:'blocked',reason:typeof e?.reason==='string'&&['canonical','shape','scope_binding','epoch_binding','replay','baseline_binding','requirement_binding','original_binding','frozen_original_preservation','row_inventory','positive_requirement','assertion_coverage','evidence_binding','reference_binding'].includes(e.reason)?e.reason:'invalid_input'};}
}
