import {existsSync,readFileSync,lstatSync,mkdirSync,unlinkSync,readdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {inspectInterface} from './interface-profile.mjs';
import {contained,assertSanitized} from './paths.mjs';
import {atomicFileWrite} from './adoption-recovery.mjs';
import {linkedProject} from './project-locations.mjs';
import {uiHash} from './interface-selection.mjs';
export const designPath='references/interface-design.json';
export const qualityCriteria=['task_clarity','visual_hierarchy','visual_identity','interaction_states','responsive_behavior','accessibility','performance'];
export function designDraft(meta,context){return {schema_version:1,status:'draft',context_sha256:meta.context_sha256,technology_sha256:meta.technology_sha256,profile_sha256:meta.profile_sha256,audience:context.stakeholders.join('; '),primary_tasks:context.scope,experience_goals:[],design_reference:null,references:[],visual_direction:{principles:[],typography:[],layout:[],color:[],spacing:[],components:[],motion:[]},journeys:[],responsive_rules:[],content_guidelines:[],validation_plan:[],prototypes:[],approval_reference:null};}
export function designDigest(design){const {status,approval_reference,...content}=design;return uiHash(content);}
export function designHash(repo,proposal){return {design_sha256:designDigest(JSON.parse(bytes(repo,proposal!==undefined?proposalPath(proposal):designPath,256*1024)))};}
export function initializeDesign({repo,proposal}){
 if(proposal!==undefined)return initializeProposal(repo,proposal);
 const meta=inspectInterface(repo);if(!meta)return {status:'not_required'};
 const path=contained(repo,designPath);if(existsSync(path))return {status:'exists',path:designPath};
 const state=JSON.parse(readFileSync(contained(repo,'references/project-state.json')));const context=JSON.parse(readFileSync(contained(repo,state.context_path)));
 mkdirSync(dirname(path),{recursive:true});atomicFileWrite(path,JSON.stringify(designDraft(meta,context),null,2)+'\n',{exclusive:true});return {status:'draft',path:designPath};
}
function meaningful(value){return typeof value==='string'&&value.trim().length>2&&!/^(?:todo|tbd|pendente|a definir|preencher|\.\.\.)[.!]?$/i.test(value.trim());}
function list(value){return Array.isArray(value)&&value.length>0&&value.every(meaningful);}
function bytes(repo,path,limit){const full=contained(repo,path);const stat=lstatSync(full);if(!stat.isFile()||stat.size>limit)throw new Error('evidência de UX inválida ou acima do limite');return readFileSync(full);}
export function inspectDesign(repo,proposal){
 const meta=inspectInterface(repo);if(!meta)return null;
 const path=proposal===undefined?designPath:proposalPath(proposal);
 const draft=JSON.parse(bytes(repo,path,256*1024));assertSanitized(JSON.stringify(draft));
 if(draft.schema_version!==1||draft.status!==(proposal===undefined?'approved':'draft')||['context_sha256','technology_sha256','profile_sha256'].some(key=>draft[key]!==meta[key]))throw new Error('design UX pendente ou divergente do contexto/stack/perfil');
 const reference=validateDesignContent(repo,draft);
 if(proposal!==undefined){
  if(draft.approval_reference!==null||reference.proposal_id!==proposal)throw Error('proposta visual divergente');
  const base=proposalBase(repo,proposal).base_design_sha256,baseMatches=base===uiHash(bytes(repo,designPath,256*1024));
  return {status:baseMatches?'awaiting_approval':'stale_base',path,design_sha256:designDigest(draft),base_design_sha256:base,base_matches:baseMatches,design_reference:reference,quality_observed:false};
 }
 if(!meaningful(draft.approval_reference))throw new Error('design UX exige referência humana de aceite');
 verifyApproval(repo,draft,draft.approval_reference);
 verifyPromotionArchive(repo,draft);
 return {status:'approved',path:designPath,design_sha256:uiHash(draft),quality_criteria:qualityCriteria,design_reference:reference,quality_observed:false};
}
function validateDesignContent(repo,draft){
 if(!meaningful(draft.audience)||!['primary_tasks','experience_goals','responsive_rules','content_guidelines','validation_plan'].every(key=>list(draft[key])))throw new Error('briefing de design UX incompleto');
 if(!['principles','typography','layout','color','spacing','components','motion'].every(key=>list(draft.visual_direction?.[key])))throw new Error('direção visual de UX incompleta');
 const reference=draft.design_reference;
 if(!reference||!meaningful(reference.proposal_id)||!['toolkit','user'].includes(reference.origin)||typeof reference.revision!=='string'||!/^[-a-zA-Z0-9_.]{1,64}$/.test(reference.revision)||!list(reference.usage_rules)||!draft.prototypes?.some(item=>item.path===reference.prototype_path))throw new Error('referência padrão de UX exige proposta escolhida, origem, revisão, protótipo e regras de aplicação');
 if(!Array.isArray(draft.references)||!draft.references.length||draft.references.some(item=>{
  let validSource=false;
  if(item.url){try{const url=new URL(item.url);validSource=url.protocol==='https:'&&!url.username&&!url.password;}catch{}}
  else if(item.origin==='user'&&typeof item.path==='string'&&/\.(?:png|jpg|jpeg|webp|svg|html|pdf)$/i.test(item.path)){try{validSource=uiHash(bytes(repo,item.path,4*1024*1024))===item.sha256;}catch{}}
  return !validSource||!meaningful(item.analysis)||!meaningful(item.application)||!/^\d{4}-\d{2}-\d{2}$/.test(item.accessed_at)||!Number.isFinite(Date.parse(item.accessed_at))||new Date(item.accessed_at).toISOString().slice(0,10)!==item.accessed_at||item.accessed_at>new Date().toISOString().slice(0,10);
 }))throw new Error('referências de UX exigem consulta, análise e aplicação ao contexto');
 if(!Array.isArray(draft.journeys)||!draft.journeys.length||draft.journeys.some(item=>!meaningful(item.task)||!list(item.steps)||!list(item.states)||!list(item.acceptance)))throw new Error('jornadas de UX incompletas');
 if(!Array.isArray(draft.prototypes)||!draft.prototypes.length)throw new Error('protótipo de UX ausente');
 for(const item of draft.prototypes){
  if(!meaningful(item.description)||typeof item.path!=='string'||!/^[-a-zA-Z0-9_/ .]+\.(?:png|jpg|jpeg|webp|svg|html|pdf)$/i.test(item.path)||uiHash(bytes(repo,item.path,4*1024*1024))!==item.sha256)throw new Error('protótipo/evidência de UX ausente ou alterado');
 }
 return reference;
}
function historicalDesign(repo,original){
 const draft=JSON.parse(original);assertSanitized(JSON.stringify(draft));
 if(draft.schema_version!==1||draft.status!=='approved'||['context_sha256','technology_sha256','profile_sha256'].some(key=>!(/^[a-f0-9]{64}$/.test(draft[key]))))throw Error('design histórico inválido');
 validateDesignContent(repo,draft);verifyApproval(repo,draft,draft.approval_reference);verifyPromotionArchive(repo,draft);return draft;
}
function verifyApproval(repo,draft,approvalPath){
 const approval=JSON.parse(bytes(repo,approvalPath,128*1024));assertSanitized(JSON.stringify(approval));
 if(approval.schema_version!==1||approval.kind!=='ux_design'||approval.decision!=='approved'||approval.design_sha256!==designDigest(draft)||!meaningful(approval.approved_by)||!/^\d{4}-\d{2}-\d{2}T.*Z$/.test(approval.approved_at)||!Number.isFinite(Date.parse(approval.approved_at))||Date.parse(approval.approved_at)>Date.now())throw new Error('aceite UX ausente ou divergente da revisão de design/protótipo');
 const source=bytes(repo,approval.source_reference,128*1024).toString('utf8');assertSanitized(source);if(!meaningful(source))throw new Error('referência humana de UX vazia');
 return approval;
}

const proposalDirectory='references/interface-design-proposals';
function proposalPath(id){
 if(typeof id!=='string'||!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id))throw Error('identificador de proposta inválido');
 return proposalDirectory+'/'+id+'/design.json';
}
function proposalBase(repo,id){
 const base=JSON.parse(bytes(repo,dirname(proposalPath(id))+'/base.json',4096));
 if(base.schema_version!==1||base.proposal_id!==id||!(/^[a-f0-9]{64}$/.test(base.base_design_sha256)))throw Error('base da proposta inválida');
 return base;
}
// Reserve the same exclusive writer path used by SDD. It deliberately blocks
// SDD readers/claimants while planning metadata are being changed.
function withPlanningWriter(repo,fn){
 if(linkedProject(repo))throw Error('proposta visual em projeto vinculado requer controlador próprio');
 const writer=contained(repo,'.integratech/sdd-writer.json');
 mkdirSync(dirname(writer),{recursive:true});
 try{atomicFileWrite(writer,JSON.stringify({kind:'ui_design_proposal',pid:process.pid})+'\n',{exclusive:true});}
 catch{throw Error('escritor SDD ativo ou preparação visual interrompida; preserve o estado');}
 try{
  if(pendingPromotion(repo))throw Error('promoção visual pendente; reconcilie');
  return fn();
 }finally{
  // A promotion that started its journal cannot release the writer until the
  // completion record is durable. Preserve the lease on any ambiguous state.
  if(!pendingPromotion(repo))unlinkSync(writer);
 }
}
function pendingPromotion(repo){
 const directory=contained(repo,proposalDirectory);
 if(!existsSync(directory))return false;
 return readdirSync(directory).some(name=>{
  const dir=dirname(proposalPath(name));
  return existsSync(contained(repo,dir+'/promotion.json'))&&!existsSync(contained(repo,dir+'/promotion-complete.json'));
 });
}
function initializeProposal(repo,id){
 return withPlanningWriter(repo,()=>{
  const current=inspectInterface(repo);if(!current)throw Error('perfil de interface atual obrigatório');
  const path=proposalPath(id),dir=dirname(path);
  if(existsSync(contained(repo,dir)))throw Error('proposta já existe; preserve o histórico');
  const original=bytes(repo,designPath,256*1024),previous=historicalDesign(repo,original);
  const changed=['context_sha256','technology_sha256','profile_sha256'].some(key=>previous[key]!==current[key]);
  const state=JSON.parse(bytes(repo,'references/project-state.json',256*1024));
  const draft=changed?designDraft(current,JSON.parse(bytes(repo,state.context_path,256*1024))):previous;
  const meta={schema_version:1,proposal_id:id,base_design_sha256:uiHash(original)};
  draft.status='draft';draft.approval_reference=null;if(!changed)draft.design_reference={...draft.design_reference,proposal_id:id,revision:id};
  mkdirSync(contained(repo,proposalDirectory),{recursive:true});mkdirSync(contained(repo,dir));
  atomicFileWrite(contained(repo,dir+'/base.json'),JSON.stringify(meta,null,2)+'\n',{exclusive:true});
  atomicFileWrite(contained(repo,path),JSON.stringify(draft,null,2)+'\n',{exclusive:true});
  return {status:'draft',path,base_design_sha256:meta.base_design_sha256};
 });
}
export function promoteDesign({repo,proposal,approvalPath}){
 return withPlanningWriter(repo,()=>{
  const dir=dirname(proposalPath(proposal)),journal=contained(repo,dir+'/promotion.json');
  if(existsSync(journal))throw Error('proposta já promovida ou promoção interrompida; reconcilie');
  const checked=inspectDesign(repo,proposal),original=bytes(repo,designPath,256*1024);
  historicalDesign(repo,original);
  if(uiHash(original)!==checked.base_design_sha256)throw Error('base ativa alterada; prepare nova proposta');
  const draft=JSON.parse(bytes(repo,proposalPath(proposal),256*1024));
  const approvalBytes=bytes(repo,approvalPath,128*1024),approval=verifyApproval(repo,draft,approvalPath);
  if(!bytes(repo,approvalPath,128*1024).equals(approvalBytes))throw Error('aceite alterado durante verificação');
  if(approval.proposal_id!==proposal||approval.base_design_sha256!==checked.base_design_sha256||approval.design_sha256!==checked.design_sha256)throw Error('aceite não vinculado à proposta e base');
  const archivedApproval=dir+'/accepted-approval.json';
  draft.status='approved';draft.approval_reference=archivedApproval;
  const output=JSON.stringify(draft,null,2)+'\n';
  const previous=JSON.parse(original),previousApproval=bytes(repo,previous.approval_reference,128*1024);
  const source=bytes(repo,approval.source_reference,128*1024);assertSanitized(source.toString('utf8'));
  const normalizedApproval=JSON.stringify({...approval,source_reference:dir+'/accepted-source.txt'},null,2)+'\n';
  // Journal and previous bytes survive interruption. No automatic replay.
  atomicFileWrite(journal,JSON.stringify({schema_version:1,proposal_id:proposal,base_design_sha256:checked.base_design_sha256,design_sha256:checked.design_sha256,active_sha256:uiHash(Buffer.from(output)),approval_sha256:uiHash(approvalBytes),previous_approval_sha256:uiHash(previousApproval),approval_source_sha256:uiHash(source),accepted_approval_sha256:uiHash(Buffer.from(normalizedApproval))},null,2)+'\n',{exclusive:true});
  atomicFileWrite(contained(repo,dir+'/previous-design.json'),original,{exclusive:true});
  atomicFileWrite(contained(repo,dir+'/previous-approval.json'),previousApproval,{exclusive:true});
  atomicFileWrite(contained(repo,dir+'/accepted-source.txt'),source,{exclusive:true});
  atomicFileWrite(contained(repo,dir+'/original-approval.json'),approvalBytes,{exclusive:true});
  atomicFileWrite(contained(repo,archivedApproval),normalizedApproval,{exclusive:true});
  verifyApproval(repo,draft,archivedApproval);
  if(!bytes(repo,approval.source_reference,128*1024).equals(source))throw Error('referência humana alterada durante promoção');
  if(uiHash(bytes(repo,designPath,256*1024))!==checked.base_design_sha256)throw Error('base ativa alterada durante promoção');
  atomicFileWrite(contained(repo,designPath),output);
  atomicFileWrite(contained(repo,dir+'/promotion-complete.json'),JSON.stringify({schema_version:1,proposal_id:proposal,active_sha256:uiHash(Buffer.from(output))})+'\n',{exclusive:true});
  return inspectDesign(repo);
 });
}

function verifyPromotionArchive(repo,draft){
 const ref=draft.approval_reference;
 if(typeof ref!=='string'||!ref.startsWith(proposalDirectory+'/'))return;
 const dir=dirname(ref),id=draft.design_reference?.proposal_id;
 if(ref!==dirname(proposalPath(id))+'/accepted-approval.json')throw Error('referência de promoção inválida');
 const journal=JSON.parse(bytes(repo,dir+'/promotion.json',128*1024)),complete=JSON.parse(bytes(repo,dir+'/promotion-complete.json',4096));
 if(journal.proposal_id!==id||complete.proposal_id!==id||journal.design_sha256!==designDigest(draft)||journal.active_sha256!==complete.active_sha256||journal.active_sha256!==uiHash(Buffer.from(JSON.stringify(draft,null,2)+'\n'))||
  ![['accepted-approval.json','accepted_approval_sha256'],['original-approval.json','approval_sha256'],['accepted-source.txt','approval_source_sha256'],['previous-design.json','base_design_sha256'],['previous-approval.json','previous_approval_sha256']].every(([path,key])=>uiHash(bytes(repo,dir+'/'+path,256*1024))===journal[key]))throw Error('evidência histórica da promoção/aceite divergente');
}
