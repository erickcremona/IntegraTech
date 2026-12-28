import {existsSync,lstatSync,realpathSync} from 'node:fs';
import {resolve,isAbsolute,relative,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {contained,assertNoLinks,assertSanitized} from './paths.mjs';
import {readTechnicalFileSnapshot} from './technical-research.mjs';
import {inspectPreparation} from './domain-specialist.mjs';

// Diagnostic only. Never dispatch, import source code, consult a URL, or write
// a capability, approval, report, specialist pointer, or project state.
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const label=value=>typeof value==='string'&&value.length<=80&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const projectName=value=>typeof value==='string'&&/^[A-Z][A-Za-z0-9]{0,49}$/.test(value);
const need=condition=>{if(!condition)throw new Error('invalid');};
const inside=(a,b)=>{const p=relative(a,b);return !p||(!isAbsolute(p)&&p!=='..'&&!p.startsWith('..'+sep));};
const comparable=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.nlink===b.nlink&&a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ctimeMs===b.ctimeMs;
const metadataLimit=128*1024,skillLimit=256*1024,totalLimit=4*1024*1024;
const decoder=new TextDecoder('utf-8',{fatal:true});

// JSON.parse accepts duplicate keys. Reject them in these identity/catalog
// declarations, including equivalent escaped keys, and bound nesting.
function parseStrict(bytes){
 const text=decoder.decode(bytes),value=JSON.parse(text);let pos=0;
 const space=()=>{while(/\s/.test(text[pos]??'')&&pos<text.length)pos++;};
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

function diagnose({repo,project,preparationFile}){
 need(typeof repo==='string'&&repo.length>0&&typeof project==='string'&&/^[a-z0-9][a-z0-9-]{0,59}$/.test(project));
 need(typeof preparationFile==='string'&&/^references\/historical-[a-zA-Z0-9][a-zA-Z0-9_-]{0,90}\.json$/.test(preparationFile));
 const root=resolve(repo);assertNoLinks(root);need(lstatSync(root).isDirectory()&&realpathSync(root)===root);
 const control=contained(root,'.integratech/projects/'+project);need(lstatSync(control).isDirectory());
 const observed=new Map(),missing=new Set();let total=0;
 const snapshot=(base,path,max=metadataLimit,optional=false)=>{
  const file=contained(base,path);
  if(observed.has(file))return observed.get(file).bytes;
  if(!existsSync(file)&&optional){missing.add(file);return null;}
  const snap=readTechnicalFileSnapshot(file,max);total+=snap.bytes.length;need(total<=totalLimit);
  observed.set(file,{...snap,max});return snap.bytes;
 };
 const read=(base,path)=>{const bytes=snapshot(base,path);return {bytes,value:parseStrict(bytes)};};
 const model=read(root,'project.json').value;need(model.is_model===true&&model.schema_version===1&&projectName(model.name)&&model.slug===model.name.toLowerCase());
 const management=read(control,'project.json').value,link=read(control,'project-link.json'),state=read(control,'references/project-state.json').value;
 const l=link.value;
 need(management.schema_version===1&&management.mode==='attached'&&management.is_model===false&&management.id===project&&projectName(management.name));
 need(l.schema_version===1&&l.mode==='attached'&&l.id===project&&typeof l.binding_id==='string'&&/^[a-f0-9]{32}$/.test(l.binding_id)&&typeof l.source_root==='string'&&isAbsolute(l.source_root));
 const binding=sha(link.bytes);need(state.project_mode==='attached'&&state.source_binding_sha256===binding&&state.context_path==='references/business-context.json');
 const source=resolve(l.source_root);assertNoLinks(source);need(source===l.source_root&&lstatSync(source).isDirectory()&&realpathSync(source)===source&&!inside(root,source)&&!inside(source,root));
 const historic=read(source,'project.json').value;
 need(historic.schema_version===1&&historic.is_model===false&&projectName(historic.name)&&historic.name===management.name&&historic.slug===historic.name.toLowerCase()&&historic.adoption?.status==='adopted');
 const context=read(control,'references/business-context.json'),prep=read(control,preparationFile);
 const bindingContext=inspectPreparation({context:context.value,preparation:prep.value});
 const p=prep.value,assessment=p.capability_recommendations;
 need(assessment&&Array.isArray(assessment.items)&&assessment.items.length<=80&&Array.isArray(assessment.categories)&&assessment.categories.length===4);
 const categories=['plugins','skills','agents','tools'];need(new Set(assessment.categories.map(x=>x.category)).size===4&&categories.every(c=>assessment.categories.some(x=>x.category===c)));
 const ids=new Set(),builtinNames=new Set(),sourceIds=new Set(p.sources.map(x=>x.id));
 const allowedContext=new Set(['problem','current_situation','stakeholders','desired_outcomes','success_criteria','scope','out_of_scope','known_rules','data','constraints','integrations']);
 for(const i of assessment.items){
  need(!ids.has(i.id)&&i.context_refs.length&&i.context_refs.every(x=>allowedContext.has(x))&&i.source_ids.every(x=>sourceIds.has(x)));ids.add(i.id);
  if(i.scope==='toolkit_builtin'){need(['skills','agents'].includes(i.category)&&label(i.name)&&!builtinNames.has(i.category+':'+i.name));builtinNames.add(i.category+':'+i.name);}
 }
 for(const c of assessment.categories){
  const members=assessment.items.filter(i=>i.category===c.category),actual=members.map(i=>i.id).sort();
  need(JSON.stringify([...c.item_ids].sort())===JSON.stringify(actual));
  need(c.outcome==='none'?!members.length:members.length>0);
  if(c.outcome==='recommend'||c.outcome==='evaluate')need(members.some(x=>x.decision===c.outcome));
  if(c.outcome==='defer')need(members.every(x=>x.decision==='defer'));
 }
 const factory=name=>'tools/'+name+'.IA.Toolkit/fabrica/';
 function catalog(base,identity){
  const d=read(base,factory(identity.name)+'team/catalog.yaml');
  need(d.value.version===1&&d.value.entrypoint==='cto'&&Array.isArray(d.value.specialists)&&d.value.specialists.length>0&&d.value.specialists.length<=128&&d.value.routes&&typeof d.value.routes==='object'&&!Array.isArray(d.value.routes)&&Object.keys(d.value.routes).length>0&&Object.keys(d.value.routes).length<=128);
  const roles=new Map();
  for(const r of d.value.specialists){
   need(label(r.name)&&label(r.skill)&&r.skill.startsWith(identity.slug+'-')&&['executor','reviewer'].includes(r.kind)&&typeof r.read_only==='boolean'&&!roles.has(r.name));
   roles.set(r.name,{name:r.name,kind:r.kind,read_only:r.read_only,skill:r.skill});
  }
  for(const [route,target] of Object.entries(d.value.routes))need(label(route)&&typeof target==='string'&&(target==='cto'||roles.has(target)));
  return {roles,sha256:sha(d.bytes)};
 }
 const canonical=catalog(root,model),historical=catalog(source,historic);
 const match=(a,b)=>a&&b&&a.kind===b.kind&&a.read_only===b.read_only;
 const skill=(base,identity,name)=>{
  need(label(name)&&name.startsWith(identity.slug+'-'));
  const bytes=snapshot(base,factory(identity.name)+'skills/'+name+'/SKILL.md',skillLimit,true);
  return bytes===null?null:sha(bytes);
 };
 const items=[];
 let unevaluated=0;
 for(const item of assessment.items){
  if(item.scope!=='toolkit_builtin'){unevaluated++;continue;}
  const row={name:item.name,category:item.category,classification:'unresolved',execution_authorized:false};
  if(item.category==='agents'){
   const h=historical.roles.get(item.name),c=canonical.roles.get(item.name);
   if(match(h,c))row.classification='stable_role_id_metadata';
   else row.classification='unresolved_role_metadata';
  }else if(item.name.startsWith(historic.slug+'-')){
   const h=skill(source,historic,item.name);
   if(!h)row.classification='unresolved_missing_skill';
   else{
    row.historical_skill_sha256=h;
    const roles=[...historical.roles.values()].filter(x=>x.skill===item.name);
    const candidates=[...new Set(roles.filter(x=>match(x,canonical.roles.get(x.name))).map(x=>canonical.roles.get(x.name).skill))].sort();
    if(roles.length&&roles.every(x=>match(x,canonical.roles.get(x.name)))&&candidates.length===1){
     const candidate=skill(root,model,candidates[0]);
     if(candidate){row.classification='historical_role_backed_label';row.role_ids=roles.map(x=>x.name).sort();row.canonical_label_candidates=candidates;row.canonical_skill_sha256=candidate;row.byte_identical=h===candidate;}
     else row.classification='unresolved_canonical_skill';
    }else row.classification=roles.length?'unresolved_role_metadata':'unresolved_project_skill';
   }
  }else if(item.name.startsWith(model.slug+'-')){
   const c=skill(root,model,item.name);
   if(c){row.classification='canonical_label_metadata';row.canonical_skill_sha256=c;}
   else row.classification='unresolved_canonical_skill';
  }else row.classification='unresolved_namespace';
  items.push(row);
 }
 // Refuse an inconsistent snapshot rather than presenting mixed identities.
 for(const [path,first] of observed){const now=readTechnicalFileSnapshot(path,first.max);need(comparable(first.identity,now.identity)&&now.bytes.equals(first.bytes));}
 for(const path of missing){assertNoLinks(path);need(!existsSync(path));}
 need(realpathSync(source)===source&&realpathSync(root)===root);
 const result={schema_version:1,status:'diagnosed',scope:'historical_declarations_only',catalog_provenance:'selected_model_metadata_only',binding_authenticity:'not_established',project_id:project,source_binding_sha256:binding,context_sha256:bindingContext.context_sha256,preparation_sha256:sha(prep.bytes),preparation_semantic_sha256:bindingContext.preparation_sha256,canonical_catalog_sha256:canonical.sha256,historical_catalog_sha256:historical.sha256,network:'not_checked',execution_authorized:false,business_authorized:false,current_capability_validated:false,approval:false,gate_effect:'none',items,other_recommendations_not_assessed:unevaluated,next_step:'Confira as declarações históricas. A procedência, a compatibilidade e o aceite atual precisam ser verificados separadamente; não use este diagnóstico para preparar ou executar capacidades.'};
 assertSanitized(JSON.stringify(result));return result;
}
export function historicalCatalogDiagnostic(input){
 try{return diagnose(input);}catch{throw new Error('Diagnóstico histórico indisponível: confira o projeto anexado, o vínculo, contexto, preparação e arquivos de catálogo permitidos. Nenhuma capacidade foi autorizada.');}
}
