import {lstatSync,openSync,fstatSync,readSync,closeSync,constants} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,relative,isAbsolute,dirname} from 'node:path';
import {assertNoLinks} from './paths.mjs';
import {validateContract} from './contracts.mjs';

const maxBytes=256*1024;
const limits=Object.freeze({phases:64,tasks:128,requirements:128,scenarios:256,capabilities:512});
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const hash=b=>createHash('sha256').update(b).digest('hex');
const text=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\u0000-\u001f\u007f]/u.test(v);
const codes=new Set(['input_required','invalid_path','input_changed','invalid_input','invalid_contract','invalid_plan_digest','invalid_specification_digest','invalid_binding','duplicate_binding','invalid_graph','limit','invalid_ownership','invalid_modality']);
function fail(code){throw new Error('proof_review_'+code);}
function require(ok,code){if(!ok)fail(code);}
export function proofReviewFailure(error){
 const code=typeof error?.message==='string'&&error.message.startsWith('proof_review_')?error.message.slice(13):'';
 return {status:'blocked',reason_code:'proof_review_'+(codes.has(code)?code:'invalid_input'),authority:'none',evidence_status:'not_verified',gate_effect:'none'};
}
function canonical(name){
 return typeof name==='string'&&name.length>0&&name.length<=240&&!isAbsolute(name)&&
 !/[\\:\u0000-\u001f\u007f*?"<>|]/u.test(name)&&name.split('/').every(p=>p&&p!=='.'&&p!=='..'&&p===p.trim()&&!p.endsWith('.')&&!/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p));
}
const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.nlink===b.nlink&&a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ctimeMs===b.ctimeMs;
const sameDir=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.isDirectory()&&b.isDirectory()&&!a.isSymbolicLink()&&!b.isSymbolicLink();
function ancestors(root,full){
 const rows=[];let at=dirname(full);
 while(true){
  const stat=lstatSync(at);require(stat.isDirectory()&&!stat.isSymbolicLink(),'invalid_path');rows.push([at,stat]);
  if(at===root)break;
  const parent=dirname(at);require(parent!==at,'invalid_path');at=parent;
 }
 return rows;
}
// JSON.parse validates syntax; separately reject ambiguous duplicate object keys
// (including escape-equivalent keys) and excessive nesting. No evaluation.
function uniqueKeys(text){
 const stack=[];
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(c==='{'||c==='['){stack.push(c==='{'?new Set():null);require(stack.length<=64,'limit');}
  else if(c==='}'||c===']')stack.pop();
  else if(c==='"'){
   const start=i;
   for(i++;i<text.length;){
    if(text[i]==='\\'){i+=2;continue;}
    if(text[i]==='"')break;
    i++;
   }
   let after=i+1;while(/\s/.test(text[after]??''))after++;
   if(text[after]===':'){
    const parent=stack.at(-1),key=JSON.parse(text.slice(start,i+1));
    require(parent instanceof Set&&!parent.has(key),'duplicate_binding');parent.add(key);
   }
  }
 }
}
function readJson(root,name){
 require(canonical(name)&&name.endsWith('.json')&&!name.split('/').some(part=>/^\.|^(?:secrets?|node_modules|qa-artifacts|runtime-publish|bin|obj)$/i.test(part)),'invalid_path');
 const full=resolve(root,name),rel=relative(root,full);
 require(rel&&!rel.startsWith('..')&&!isAbsolute(rel),'invalid_path');
 try{
  assertNoLinks(full);const dirs=ancestors(root,full),initial=lstatSync(full);
  require(initial.isFile()&&initial.nlink===1&&!initial.isSymbolicLink()&&initial.size>0&&initial.size<=maxBytes,'invalid_input');
  const fd=openSync(full,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
  let bytes;
  try{
   const opened=fstatSync(fd);require(opened.isFile()&&same(initial,opened),'input_changed');
   bytes=Buffer.alloc(opened.size);
   for(let count=0;count<bytes.length;){const n=readSync(fd,bytes,count,bytes.length-count,count);require(n>0,'input_changed');count+=n;}
   require(readSync(fd,Buffer.alloc(1),0,1,bytes.length)===0&&same(opened,fstatSync(fd)),'input_changed');
   assertNoLinks(full);
   require(same(opened,lstatSync(full))&&dirs.every(([path,before])=>sameDir(before,lstatSync(path))),'input_changed');
  }finally{closeSync(fd);}
  const content=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  require(!content.includes('\0'),'invalid_input');
  const value=JSON.parse(content);uniqueKeys(content);
  return {value,sha256:hash(bytes)};
 }catch(error){
  if(typeof error?.message==='string'&&error.message.startsWith('proof_review_'))throw error;
  fail('invalid_input');
 }
}
function contract(kind,value){try{return validateContract(kind,value);}catch{fail('invalid_contract');}}
function unique(array,code='duplicate_binding'){require(new Set(array).size===array.length,code);}
function checkIds(array,code='invalid_binding'){require(array.every(id),code);unique(array);}
function exact(value,keys){require(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k)),'invalid_binding');}
function graph(plan,spec){
 require(plan.phases.length<=limits.phases&&spec.requirements.length<=limits.requirements,'limit');
 const phaseIds=plan.phases.map(p=>p.id);checkIds(phaseIds,'invalid_graph');
 const phases=new Map(plan.phases.map(p=>[p.id,p]));
 const all=plan.phases.flatMap(p=>p.tasks);require(all.length<=limits.tasks,'limit');checkIds(all.map(t=>t.id),'invalid_graph');
 const taskMap=new Map(all.map(t=>[t.id,t]));
 for(const phase of plan.phases){
  checkIds(phase.depends_on,'invalid_graph');
  require(phase.depends_on.every(p=>phases.has(p)&&p!==phase.id),'invalid_graph');
 }
 // Same stable phase ordering and edge derivation as sdd-plan.mjs:
 // previous task within phase; otherwise each predecessor's final task.
 const ordered=[],done=new Set();
 while(ordered.length<plan.phases.length){
  const phase=plan.phases.find(p=>!done.has(p.id)&&p.depends_on.every(d=>done.has(d)));
  require(phase,'invalid_graph');ordered.push(phase);done.add(phase.id);
 }
 const ancestors=new Map();
 for(const phase of ordered)for(const [index,t] of phase.tasks.entries()){
  const predecessors=index>0?[phase.tasks[index-1].id]:phase.depends_on.map(p=>phases.get(p).tasks.at(-1).id);
  const reached=new Set();
  for(const p of predecessors){require(ancestors.has(p),'invalid_graph');reached.add(p);for(const a of ancestors.get(p))reached.add(a);}
  ancestors.set(t.id,reached);
 }
 checkIds(spec.requirements.map(r=>r.id));
 const scenarioOwners=new Map();
 for(const r of spec.requirements)for(const s of r.scenarios){
  require(id(s.id)&&!scenarioOwners.has(s.id),'duplicate_binding');scenarioOwners.set(s.id,r.id);
 }
 require(scenarioOwners.size<=limits.scenarios,'limit');
 const assigned=new Map();
 for(const t of all){
  checkIds(t.requirement_ids);checkIds(t.scenario_ids);
  require(t.requirement_ids.every(r=>spec.requirements.some(x=>x.id===r)),'invalid_binding');
  for(const paths of [t.read_files,t.write_files,t.test_paths]){unique(paths);for(const path of paths)require(canonical(path),'invalid_ownership');}
  require(t.test_paths.every(path=>[...t.read_files,...t.write_files].some(p=>path===p||path.startsWith(p+'/'))),'invalid_ownership');
  for(const s of t.scenario_ids){
   require(scenarioOwners.has(s)&&t.requirement_ids.includes(scenarioOwners.get(s)),'invalid_binding');
   if(!assigned.has(s))assigned.set(s,[]);assigned.get(s).push(t.id);
  }
 }
 return {taskMap,ancestors,scenarioOwners,assigned};
}
function modality(cap){
 for(const [mode,surface] of [['required_mode','required_surface'],['declared_mode','declared_surface']]){
  if(cap[mode]==='real_surface')require(id(cap[surface]),'invalid_modality');
  else require(!Object.hasOwn(cap,surface),'invalid_modality');
 }
 if(cap.required_mode==='declared_only')return 'modality_declared_not_observed';
 if(cap.required_mode!==cap.declared_mode||cap.required_mode==='real_surface'&&cap.required_surface!==cap.declared_surface)return 'surface_evidence_insufficient';
 return 'modality_declared_not_observed';
}
function bindingReport(decl,g){
 const seen=new Set(),capIds=new Set(),result=[];
 require(decl.bindings.length===g.scenarioOwners.size,'invalid_binding');
 for(const binding of decl.bindings){
  const s=binding.scenario_id,c=binding.consumer_task_id;
  require(id(s)&&id(c)&&g.scenarioOwners.has(s)&&g.taskMap.has(c),'invalid_binding');
  require(!seen.has(s),'duplicate_binding');seen.add(s);
  const owners=g.assigned.get(s);
  require(owners?.length===1&&owners[0]===c,'invalid_binding');
  const capabilities=[];
  for(const cap of binding.capabilities){
   require(id(cap.capability_id)&&text(cap.description,512),'invalid_binding');
   require(!capIds.has(cap.capability_id),'duplicate_binding');capIds.add(cap.capability_id);
   require(capIds.size<=limits.capabilities,'limit');
   let precedence,producer;
   const origin=cap.origin;
   if(origin.kind==='baseline_observed'){
    exact(origin,['kind','reference_digest','scope']);
    require(digest(origin.reference_digest)&&text(origin.scope,240),'invalid_binding');
    precedence='baseline_unverified';
   }else{
    exact(origin,['kind','producer_task_id','allowed_source_or_artifact_ref']);
    producer=origin.producer_task_id;
    require(id(producer)&&g.taskMap.has(producer),'invalid_binding');
    const ref=origin.allowed_source_or_artifact_ref;
    require(canonical(ref)&&g.taskMap.get(producer).write_files.some(p=>ref===p||ref.startsWith(p+'/')),'invalid_ownership');
    precedence=producer===c?'same_task_prospective_not_observed':g.ancestors.get(c).has(producer)?'precedence_satisfied':g.ancestors.get(producer).has(c)?'future_producer':'producer_not_reachable';
   }
   const declaredModality=modality(cap);
   capabilities.push({capability_id:cap.capability_id,kind:cap.kind,precedence,modality:declaredModality,
    required_mode:cap.required_mode,declared_mode:cap.declared_mode,
    ...(cap.required_surface?{required_surface:cap.required_surface}:{}),...(cap.declared_surface?{declared_surface:cap.declared_surface}:{}),
    ...(producer?{producer_task_id:producer}:{})});
  }
  result.push({scenario_id:s,consumer_task_id:c,capabilities});
 }
 return result;
}
export function planProofReview(options){
 require(typeof options.repo==='string'&&typeof options['plan-file']==='string'&&typeof options['specification-file']==='string','input_required');
 const root=resolve(options.repo);
 try{assertNoLinks(root);require(lstatSync(root).isDirectory(),'invalid_path');}catch{fail('invalid_path');}
 const plan=readJson(root,options['plan-file']),spec=readJson(root,options['specification-file']);
 contract('business-plan-v2',plan.value);contract('functional-spec',spec.value);
 require(plan.value.specification_path===options['specification-file']&&digest(plan.value.specification_sha256)&&plan.value.specification_sha256===spec.sha256,'invalid_specification_digest');
 require(digest(plan.value.context_sha256)&&plan.value.context_sha256===spec.value.context_sha256,'invalid_binding');
 const result={status:'advisory_only',review_status:'not_assessed',authority:'none',evidence_status:'not_verified',gate_effect:'none',
  plan_sha256:plan.sha256,specification_sha256:spec.sha256,bindings:[],message:'Sem declaração de pré-requisitos: a viabilidade não foi avaliada. Nenhum teste ou aprovação efetuado.'};
 if(options['declarations-file']===undefined)return result;
 const decl=readJson(root,options['declarations-file']);
 contract('proof-dependency-review-v1',decl.value);
 require(digest(decl.value.plan_sha256)&&decl.value.plan_sha256===plan.sha256,'invalid_plan_digest');
 require(digest(decl.value.specification_sha256)&&decl.value.specification_sha256===spec.sha256,'invalid_specification_digest');
 const g=graph(plan.value,spec.value);
 const bindings=bindingReport(decl.value,g);
 const findings=bindings.some(b=>b.capabilities.some(c=>['future_producer','producer_not_reachable','baseline_unverified'].includes(c.precedence)||c.modality==='surface_evidence_insufficient'));
 return {...result,review_status:findings?'findings':'no_structural_findings',declarations_sha256:decl.sha256,bindings,
   message:findings?'Revise pré-requisitos, ordem das tarefas ou superfície de prova antes de pedir aprovação. Nenhuma mudança automática.':'As declarações não apresentam conflito estrutural de precedência/modalidade. Isso não comprova capacidade, baseline, execução ou aprovação.'};
}
