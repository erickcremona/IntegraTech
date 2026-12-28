// Stage A: local, read-only diagnostic, not an authorization or trust root.
import {lstatSync,realpathSync} from 'node:fs';
import {resolve,isAbsolute,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {assertNoLinks,contained,assertSanitized} from './paths.mjs';
import {readTechnicalFileSnapshot} from './technical-research.mjs';
import {inspectPreparation} from './domain-specialist.mjs';
import {selectedProviders} from './provider-selection.mjs';
import {recommendationCategories} from './capability-recommendations.mjs';
import {overlaps} from './project-locations.mjs';
const installedRoot=resolve(fileURLToPath(new URL('../../../../',import.meta.url)));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const flags=Object.freeze({scope:'current_declarations_only',binding_authenticity:'not_established',preparation_origin:'not_authenticated',network:'not_checked',approval:false,business_authorized:false,execution_authorized:false,current_capability_validated:false,gate_effect:'none'});
const label=value=>typeof value==='string'&&value.length<=80&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const knownKeys=(value,keys)=>object(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
const need=condition=>{if(!condition)throw new Error('invalid');};
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const projectName=value=>typeof value==='string'&&/^[A-Z][A-Za-z0-9]{0,49}$/.test(value);
const inside=(root,path)=>{const rel=relative(root,path);return !rel||(!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep));};
const decoder=new TextDecoder('utf-8',{fatal:true});
const limit=128*1024,skillLimit=256*1024,totalLimit=8*1024*1024;
const comparable=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.nlink===b.nlink&&a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ctimeMs===b.ctimeMs;
// Duplicate keys (including escaped equivalents) are invalid. Mirrors the
// strict historical scanner without changing its consumer.
export function parseStrict(bytes){
 const text=decoder.decode(bytes),value=JSON.parse(text);let pos=0;
 const space=()=>{while(pos<text.length&&/\s/.test(text[pos]))pos++;};
 const string=()=>{space();const start=pos;need(text[pos++]==='"');while(pos<text.length){const c=text[pos++];if(c==='\\'){pos++;continue;}if(c==='"')return JSON.parse(text.slice(start,pos));}throw new Error('invalid');};
 function scan(depth=0){
  need(depth<=64);space();const c=text[pos];
  if(c==='{'){pos++;space();const keys=new Set();if(text[pos]==='}'){pos++;return;}while(true){const key=string();need(!keys.has(key));keys.add(key);space();need(text[pos++]===':');scan(depth+1);space();const end=text[pos++];if(end==='}')return;need(end===',');}}
  if(c==='['){pos++;space();if(text[pos]===']'){pos++;return;}while(true){scan(depth+1);space();const end=text[pos++];if(end===']')return;need(end===',');}}
  if(c==='"'){string();return;}
  const match=/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(pos));need(match);pos+=match[0].length;
 }
 scan();space();need(pos===text.length);return value;
}
const step=(reason,action)=>{try{return action();}catch{throw new Error(reason);}};
const reasons=new Set(['manager_root_mismatch','project_selection_invalid','preparation_path_invalid','attachment_invalid','manager_identity_invalid','catalog_invalid','preparation_invalid','canonical_recommendation_invalid','snapshot_changed']);
const blocked=reason_code=>({status:'blocked',reason_code:reasons.has(reason_code)?reason_code:'snapshot_changed',...flags,next_step:'Confira a gestão anexada, a preparação e o catálogo indicado. Preserve os arquivos e não avance usando este diagnóstico como aprovação.'});

const preparationPath=value=>typeof value==='string'&&/^references\/(?:domain-preparation|current-[a-zA-Z0-9][a-zA-Z0-9_-]{0,90})\.json$/.test(value);
export function currentPreparationPath(value){return preparationPath(value);}
function diagnose({repo,project,preparationFile}={}, {requireReceipts=true}={}){
 const root=step('manager_root_mismatch',()=>{
  assertNoLinks(installedRoot);need(realpathSync(installedRoot)===installedRoot&&lstatSync(installedRoot).isDirectory());
  if(repo!==undefined){need(typeof repo==='string'&&repo.length>0);const requested=resolve(repo);assertNoLinks(requested);need(realpathSync(requested)===installedRoot);}
  return installedRoot;
 });
 step('project_selection_invalid',()=>need(typeof project==='string'&&/^[a-z0-9][a-z0-9-]{0,59}$/.test(project)));
 step('preparation_path_invalid',()=>need(preparationPath(preparationFile)));
 const observed=new Map(),directories=new Map();let total=0;
 const directory=path=>{
  assertNoLinks(path);const info=lstatSync(path);need(info.isDirectory()&&realpathSync(path)===path);
  if(!directories.has(path))directories.set(path,{dev:info.dev,ino:info.ino});return path;
 };
 const snapshot=(base,path,max=limit)=>{
  const file=contained(base,path);if(observed.has(file))return observed.get(file).bytes;
  const snap=readTechnicalFileSnapshot(file,max);total+=snap.bytes.length;need(total<=totalLimit);observed.set(file,{...snap,max});
  return snap.bytes;
 };
 const read=(base,path)=>{const bytes=snapshot(base,path);return {bytes,value:parseStrict(bytes)};};
 step('manager_root_mismatch',()=>directory(root));
 const manager=step('manager_identity_invalid',()=>{
  const d=read(root,'project.json'),v=d.value;
  need(knownKeys(v,['schema_version','name','slug','provider','is_model'])&&v.schema_version===1&&v.is_model===true&&projectName(v.name)&&v.slug===v.name.toLowerCase());
  need(resolve(root,'tools',v.name+'.IA.Toolkit','scripts','lib')===resolve(fileURLToPath(new URL('.',import.meta.url))));
  selectedProviders(v.provider);return d;
 });
 const {control,identity,state,binding}=step('attachment_invalid',()=>{
  // Same registry path/link invariants as attachedProject/linkedProject, with
  // bounded snapshots instead of rereading via their current localDocument.
  const control=directory(contained(root,'.integratech/projects/'+project));
  const identity=read(control,'project.json'),link=read(control,'project-link.json'),state=read(control,'references/project-state.json');
  const i=identity.value,l=link.value,s=state.value;
  need(knownKeys(i,['schema_version','id','name','display_name','provider','is_model','mode','presentation'])&&i.schema_version===1&&i.is_model===false&&i.mode==='attached'&&i.id===project&&projectName(i.name)&&typeof i.display_name==='string'&&i.presentation==='existing');
  selectedProviders(i.provider);
  need(knownKeys(l,['schema_version','mode','id','source_root','binding_id'])&&l.schema_version===1&&l.mode==='attached'&&l.id===project&&typeof l.source_root==='string'&&isAbsolute(l.source_root)&&typeof l.binding_id==='string'&&/^[a-f0-9]{32}$/.test(l.binding_id));
  const binding=sha(link.bytes);need(s.project_mode==='attached'&&s.source_binding_sha256===binding&&s.context_path==='references/business-context.json');
  const source=directory(l.source_root);
  need(!inside(root,source)&&!inside(source,root)&&!overlaps(control,source)&&!overlaps(source,control));
  return {control,identity,state,binding};
 });
 const factory='tools/'+manager.value.name+'.IA.Toolkit/fabrica/';
 const {baseline,manifest,catalog,roles,checkOwned}=step('catalog_invalid',()=>{
  const baseline=read(root,factory+'template-baseline.json'),manifest=read(root,factory+'project-template.json');
  const b=baseline.value,m=manifest.value;
  need(b.version===1&&object(b.files)&&Object.keys(b.files).length<=1000&&Object.values(b.files).every(hex));
  need(m.schema_version===1&&Array.isArray(m.files)&&m.files.length<=1000&&new Set(m.files).size===m.files.length);
  // Local model baseline is not a remotely authenticated pin.
  const checkOwned=(path,bytes,listed=true)=>{
   need((!listed||m.files.includes(path))&&Object.hasOwn(b.files,path)&&sha(decoder.decode(bytes).replaceAll('\r\n','\n'))===b.files[path]);
  };
  checkOwned('project.json',manager.bytes);
  checkOwned(factory+'project-template.json',manifest.bytes,false);
  const catalog=read(root,factory+'team/catalog.yaml');checkOwned(factory+'team/catalog.yaml',catalog.bytes);
  const v=catalog.value;
  need(knownKeys(v,['version','entrypoint','delegation_depth_max','specialists','routes'])&&v.version===1&&v.entrypoint==='cto'&&v.delegation_depth_max===1&&Array.isArray(v.specialists)&&v.specialists.length>0&&v.specialists.length<=128&&object(v.routes)&&Object.keys(v.routes).length>0&&Object.keys(v.routes).length<=128);
  const roles=new Map();
  for(const r of v.specialists){
   const required=['name','kind','read_only','skill','description'],optional=['review_type','review_types','ownership'];
   need(object(r)&&required.every(k=>Object.hasOwn(r,k))&&Object.keys(r).every(k=>required.includes(k)||optional.includes(k))&&label(r.name)&&label(r.skill)&&r.skill!=='contextual-profile-needed'&&['executor','reviewer'].includes(r.kind)&&typeof r.read_only==='boolean'&&typeof r.description==='string'&&r.description.trim()&&!roles.has(r.name));
   if(Object.hasOwn(r,'review_type'))need(label(r.review_type.replaceAll('_','-'))&&r.kind==='reviewer');
   if(Object.hasOwn(r,'review_types'))need(Array.isArray(r.review_types)&&r.review_types.length>0&&r.review_types.every(x=>typeof x==='string'&&label(x.replaceAll('_','-')))&&new Set(r.review_types).size===r.review_types.length&&r.kind==='reviewer');
   if(Object.hasOwn(r,'ownership'))need(object(r.ownership)&&Object.keys(r.ownership).every(k=>['write','proposals'].includes(k))&&Object.values(r.ownership).every(v=>Array.isArray(v)&&v.every(x=>typeof x==='string'&&x.length<=256)));
   roles.set(r.name,r);
  }
  for(const [route,target] of Object.entries(v.routes))need(label(route)&&typeof target==='string'&&(target==='cto'||roles.has(target)));
  return {baseline,manifest,catalog,roles,checkOwned};
 });
 const {context,prep,checked}=step('preparation_invalid',()=>{
  const schema=read(root,factory+'team/contracts/domain-preparation.schema.json');checkOwned(factory+'team/contracts/domain-preparation.schema.json',schema.bytes);
  const context=read(control,'references/business-context.json'),prep=read(control,preparationFile);
  const checked=inspectPreparation({context:context.value,preparation:prep.value});
  return {context,prep,checked};
 });
 const {items,not_assessed,deferred}=step('canonical_recommendation_invalid',()=>{
  // Same recommendation/category/source rules as inspectCapabilityRecommendations,
  // evaluated from bounded snapshots instead of its existing disk lookups.
  const p=prep.value,assessment=p.capability_recommendations;
  need(assessment&&Array.isArray(assessment.categories)&&Array.isArray(assessment.items));
  need(assessment.categories.length===recommendationCategories.length&&new Set(assessment.categories.map(c=>c.category)).size===recommendationCategories.length&&recommendationCategories.every(c=>assessment.categories.some(x=>x.category===c)));
  const ids=new Set(),builtins=new Set(),sourceIds=new Map(p.sources.map(x=>[x.id,x]));const items=[];let not_assessed=0,deferred=0;
  const skill=name=>{
   need(label(name)&&name!=='contextual-profile-needed');
   const path=factory+'skills/'+name+'/SKILL.md',bytes=snapshot(root,path,skillLimit);checkOwned(path,bytes);
   return sha(bytes);
  };
  for(const i of assessment.items){
   need(!ids.has(i.id)&&i.source_ids.every(id=>sourceIds.has(id)));ids.add(i.id);
   if(i.decision==='defer')deferred++;
   if(i.scope==='toolkit_builtin'){
    need(['skills','agents'].includes(i.category)&&label(i.name)&&i.name!=='contextual-profile-needed'&&!builtins.has(i.category+':'+i.name));builtins.add(i.category+':'+i.name);
    if(i.category==='skills')items.push({name:i.name,category:i.category,decision:i.decision,skill_sha256:skill(i.name)});
    else {
     const role=roles.get(i.name);need(role);
     items.push({name:i.name,category:i.category,decision:i.decision,kind:role.kind,read_only:role.read_only,skill:role.skill,skill_sha256:skill(role.skill)});
    }
   }else{
    if(['recommend','evaluate'].includes(i.decision))need(i.source_ids.length>0&&(!requireReceipts||i.source_ids.every(id=>sourceIds.get(id).receipt)));
    not_assessed++;
   }
  }
  for(const c of assessment.categories){
   const members=assessment.items.filter(i=>i.category===c.category);
   need(JSON.stringify([...c.item_ids].sort())===JSON.stringify(members.map(i=>i.id).sort()));
   need(c.outcome==='none'?!members.length:members.length>0);
   if(['recommend','evaluate'].includes(c.outcome))need(members.some(i=>i.decision===c.outcome));
   if(c.outcome==='defer')need(members.every(i=>i.decision==='defer'));
  }
  return {items,not_assessed,deferred};
 });
 // Second observation detects drift, not a transaction/CAS/lease/authentication
 // or protection against an adversarial noncooperating writer.
 const assertCurrent=({skipState=false}={})=>step('snapshot_changed',()=>{
  for(const [path,first] of observed){if(skipState&&path===contained(control,'references/project-state.json'))continue;const now=readTechnicalFileSnapshot(path,first.max);need(comparable(first.identity,now.identity)&&now.bytes.equals(first.bytes));}
  for(const [path,first] of directories){assertNoLinks(path);const info=lstatSync(path);need(info.isDirectory()&&realpathSync(path)===path&&info.dev===first.dev&&info.ino===first.ino);}
 });
 assertCurrent();
 const result={schema_version:1,status:not_assessed||deferred?'needs_review':'structural_match',...flags,project_id:project,
  manager_identity_sha256:sha(manager.bytes),management_identity_sha256:sha(identity.bytes),source_binding_sha256:binding,state_sha256:sha(state.bytes),
  context_raw_sha256:sha(context.bytes),context_sha256:checked.context_sha256,preparation_sha256:sha(prep.bytes),preparation_semantic_sha256:checked.preparation_sha256,
  canonical_catalog_sha256:sha(catalog.bytes),local_baseline_sha256:sha(baseline.bytes),template_manifest_sha256:sha(manifest.bytes),
  read_set_sha256:sha(JSON.stringify([...observed.entries()].map(([path,snap])=>[relative(root,path).split(sep).join('/'),sha(snap.bytes)]).sort((a,b)=>a[0].localeCompare(b[0])))),
  items,not_assessed,deferred,next_step:'Confira os itens pendentes, a origem da preparação e as consultas reais. A correspondência estrutural local não autoriza uso, pesquisa, aprovação ou execução.'};
 assertSanitized(JSON.stringify(result));
 const receiptNeutral=value=>{const clean=structuredClone(value);for(const source of clean.sources)delete source.receipt;return JSON.stringify(clean);};
 function bindingFor(path=preparationFile,bytes=prep.bytes){
  need(preparationPath(path)&&Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=limit);const value=parseStrict(bytes);need(receiptNeutral(value)===receiptNeutral(prep.value));
  const checkedBinding=inspectPreparation({context:context.value,preparation:value});
  return {schema_version:1,kind:'current-capability-binding-v1',project_id:project,preparation_path:path,manager_identity_sha256:result.manager_identity_sha256,management_identity_sha256:result.management_identity_sha256,source_binding_sha256:binding,context_raw_sha256:result.context_raw_sha256,context_sha256:result.context_sha256,preparation_raw_sha256:sha(bytes),preparation_semantic_sha256:checkedBinding.preparation_sha256,canonical_catalog_sha256:result.canonical_catalog_sha256,items:structuredClone(items),not_assessed,deferred,binding_authenticity:'not_established',preparation_origin:'not_authenticated',approval:false,execution_authorized:false,business_authorized:false,gate_effect:'none'};
 }
 return {result,control,context:structuredClone(context.value),preparation:structuredClone(prep.value),preparationBytes:Buffer.from(prep.bytes),bindingFor,assertUnchanged:()=>assertCurrent(),assertStableInputs:()=>assertCurrent({skipState:true})};
}
export function inspectCurrentSelection(input,options){return diagnose(input,options);}
export function currentCapabilityCheck(input){
 try{return diagnose(input).result;}catch(error){return blocked(error?.message);}
}
