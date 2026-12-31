// Consultative local metadata inspection only. This is not an epoch transition,
// a lease, an approval, or a substitute for the official SDD gates.
import {lstatSync,readdirSync,realpathSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {contained,assertNoLinks} from './paths.mjs';
import {parseStrict} from './current-capability-check.mjs';
import {readTechnicalFileSnapshot} from './technical-research.mjs';
import {assessContext,meaningful} from './domain-specialist.mjs';
import {validateContract} from './contracts.mjs';
const canonical='references/business-context.json';
const hash=b=>createHash('sha256').update(b).digest('hex');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const validId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,140}$/.test(x);
const phases=new Set(['discovery','design','business','completed','toolkit']);
const flags={authority:'none',gate_effect:'none',transition_authorized:false,execution_authorized:false,approval:false,business_authorized:false,quiescence:'not_proven',sdd_consistency:'not_verified',historical_quality:'not_assessed',network:'not_checked'};
const out=(status,reason_code,extra={})=>({status,reason_code,...flags,...extra,next_step:status==='inputs_observed'?'Os documentos declarados foram observados; nenhuma transição existe. Preserve contexto canônico e aceite; prossiga somente com revisão formal.':'Preserve registros e contexto canônico; revise a condição no fluxo oficial. Não readote, reescreva estado, altere aceites ou remova locks.'});
function present(p){assertNoLinks(p);try{return lstatSync(p);}catch(e){if(e.code==='ENOENT')return null;throw e;}}
function observation(root){
 const seen=new Map();let count=0,total=0;
 const record=(path,value)=>{if(++count>5000)throw Error('bounded');seen.set(path,JSON.stringify(value));};
 const meta=st=>st?{dev:st.dev,ino:st.ino,nlink:st.nlink,size:st.size,mtimeMs:st.mtimeMs,ctimeMs:st.ctimeMs,mode:st.mode}:null;
 const check=(path)=>{const full=contained(root,path),s=present(full);return {full,s};};
 function metadata(path){
  const {full,s}=check(path);record(path,{kind:'metadata',stat:meta(s)});if(s&&(!s.isFile()||s.nlink!==1))throw Error('metadata');return Boolean(s);
 }
 function directory(path){
  const {full,s}=check(path);if(!s){record(path,{kind:'directory',stat:null});return [];}
  if(!s.isDirectory()||realpathSync(full)!==full)throw Error('directory');
  const names=readdirSync(full).sort();if(names.length>1000)throw Error('bounded');record(path,{kind:'directory',stat:meta(s),names});return names;
 }
 function read(path,max=128*1024){
  const {full,s}=check(path);if(!s?.isFile()||s.nlink!==1)throw Error('file');
  const snap=readTechnicalFileSnapshot(full,max);total+=snap.bytes.length;if(total>8*1024*1024)throw Error('bounded');
  record(path,{kind:'read',identity:snap.identity,sha256:hash(snap.bytes),max});return {value:parseStrict(snap.bytes),sha256:hash(snap.bytes)};
 }
 function verify(){
  for(const [p,prior] of seen){const prev=JSON.parse(prior),{full,s}=check(p);let now;
   if(prev.kind==='metadata')now={kind:prev.kind,stat:meta(s)};
   else if(prev.kind==='directory')now=s?{kind:prev.kind,stat:meta(s),names:readdirSync(full).sort()}:{kind:prev.kind,stat:null};
   else {const r=readTechnicalFileSnapshot(full,prev.max);now={kind:prev.kind,identity:r.identity,sha256:hash(r.bytes),max:prev.max};}
   if(JSON.stringify(now)!==prior)throw Error('drift');
  }
 }
 return {read,metadata,directory,verify,fingerprint:()=>hash(JSON.stringify([...seen.entries()].sort((a,b)=>a[0].localeCompare(b[0]))))};
}
function inspectHistory(o){
 const hist={total:0,completed_recorded:0,pending_recorded:0,incomplete_recorded:0,receipt_records:0,verification:'not_performed'};
 let active=o.metadata('.integratech/sdd-writer.json');
 for(const kind of ['runs','loops']){
  const root='qa-artifacts/'+kind;
  for(const name of o.directory(root)){
   if(name.endsWith('.lock')){o.metadata(root+'/'+name);active=true;continue;}
   if(kind==='loops'&&name.endsWith('.history.json')){o.metadata(root+'/'+name);hist.total++;hist.incomplete_recorded++;continue;}
   if(!validId(name))throw Error('history');
   const dir=root+'/'+name,names=o.directory(dir);
   if(!names.includes('state.json'))throw Error('history');
   if(names.some(n=>n.endsWith('.lock')||n==='writer-transfer-pending.json'))active=true;
   const v=o.read(dir+'/state.json',1024*1024).value;if(v.id!==name||typeof v.status!=='string')throw Error('history');
   hist.total++;
   if(kind==='runs'){
    if(v.status==='running'){active=true;hist.incomplete_recorded++;}
    else if(v.status==='completed')hist.completed_recorded++;
    else if(['blocked','failed','paused','cancelled'].includes(v.status))hist.incomplete_recorded++;
    else throw Error('history');
   }else{
    if(['validating','reviewing'].includes(v.status)||v.engineering?.operation)active=true;
    if(['awaiting_gate','implementation_pending','validation_pending','review_pending','correction_pending'].includes(v.status))hist.pending_recorded++;
    else if(['ready_for_delivery','validating','reviewing','validation_blocked','review_blocked'].includes(v.status))hist.incomplete_recorded++;
    else throw Error('history');
   }
  }
 }
 for(const epoch of o.directory('qa-artifacts/sdd')){
  if(!hex(epoch))throw Error('history');
  for(const name of o.directory('qa-artifacts/sdd/'+epoch)){
   if(!/^[a-f0-9]{64}\.json$/.test(name)||!o.metadata('qa-artifacts/sdd/'+epoch+'/'+name))throw Error('history');
   hist.receipt_records++;
  }
 }
 return {hist,active};
}
export function contextEpochCheck(input={}){
 try{
  const {repo,proposedContextFile,expectedCurrentSha256,expectedProposedSha256,localReview}=input;
  if(localReview!=='exclusive_stable_reviewed'||typeof repo!=='string'||!repo||!hex(expectedCurrentSha256)||!hex(expectedProposedSha256)||!/^references\/context-proposals\/[A-Za-z0-9][A-Za-z0-9_-]{0,80}\.json$/.test(proposedContextFile??''))return out('unverified','input_scope_unconfirmed');
  const root=resolve(repo);assertNoLinks(root);const identity=lstatSync(root);
  if(!identity.isDirectory()||identity.ino<=0||realpathSync(root)!==root)throw Error('root');
  const o=observation(root),project=o.read('project.json'),state=o.read('references/project-state.json'),p=project.value,s=state.value;
  if(p.schema_version!==1||p.is_model!==false||p.adoption?.status!=='adopted'||p.adoption.context_path!==canonical||p.mode==='attached'||s.project_mode==='attached'||Object.hasOwn(s,'source_binding_sha256')||o.metadata('project-link.json')||s.schema_version!==1||s.execution_workflow!=='sdd-v2'||s.context_path!==canonical||!phases.has(s.active_phase)||!['pending','defined'].includes(s.scope_status)||!['pending','approved'].includes(s.plan_gate))return out('unverified','standalone_or_context_binding_unconfirmed');
  const current=o.read(canonical),proposed=o.read(proposedContextFile);
  if(current.sha256!==expectedCurrentSha256||proposed.sha256!==expectedProposedSha256||current.sha256===proposed.sha256)return out('unverified','context_hash_mismatch');
  for(const c of [current,proposed]){validateContract('business-context',c.value);meaningful(c.value);if(assessContext(c.value).status!=='ready'||c.value.open_questions.length)throw Error('context');}
  if(assessContext(current.value).context_sha256===assessContext(proposed.value).context_sha256)return out('unverified','no_semantic_change');
  const {hist,active}=inspectHistory(o);
  o.verify();const now=lstatSync(root);if(identity.dev!==now.dev||identity.ino!==now.ino||realpathSync(root)!==root)throw Error('drift');
  const extra={current_context_sha256:current.sha256,proposed_context_sha256:proposed.sha256,observation_sha256:o.fingerprint(),phase_declaration:s.active_phase,history:hist};
  if(active)return out('unverified','active_or_pending_record_observed',extra);
  // No plan/receipt validation or source inventory is performed here. Preserve
  // their authority and ask for separate official review, even if names match.
  if(s.plan_gate==='approved'||s.plan_path!==null||s.approval_path!==null||hist.total||hist.receipt_records)return out('review_required','historical_or_plan_consistency_not_assessed',extra);
  return out('inputs_observed','local_context_inputs_observed',extra);
 }catch{return out('unverified','local_evidence_unavailable_or_changed');}
}
