// Real Stage2 smoke only: exact human-approved fictional inputs, two models
// and disposable products. No provider/model calls, no product generation.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const relay=path.dirname(fileURLToPath(import.meta.url));
const input=path.join(relay,'input'),pin=JSON.parse(fs.readFileSync(path.join(relay,'pins.json')));
const [model,adopt,work,out,mode='run']=process.argv.slice(2);
const offline=mode==='offline-bind';
const h=b=>createHash('sha256').update(b).digest('hex'),jhash=v=>h(JSON.stringify(v));
const read=(root,n)=>JSON.parse(fs.readFileSync(path.join(root,n),'utf8'));
const bytes=(root,n)=>fs.readFileSync(path.join(root,n));
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const write=(root,n,b)=>{const f=path.join(root,n);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,b,{flag:'wx',mode:0o600});};
const writeJson=(root,n,v)=>write(root,n,JSON.stringify(v,null,2)+'\n');
const body=v=>{const {approval,...b}=v;return jhash(b);};
const report={schema:'supplement-real-smoke-stage2-v1',classification:'authorized_fictional_disposable_smoke_only',base:pin.base,tree:pin.tree,stage1_artifact:pin.stage1_artifact,stage1_zip_sha256:pin.stage1_zip_sha256,context_sha256:pin.context_sha256,technical_research_sha256:pin.technical_research_sha256,approval_scope:'human_authorized_exact_fictional_test_only',business_authorized:false,production_claim:false,external_actions_authorized:false,provider_invoked:false,product_build_install_or_generation:false,network_isolation:'not_asserted',result:'blocked',steps:[],observations:{}};
let phase='input_binding';
function need(v,code='contract_mismatch'){if(!v)throw Object.assign(new Error('smoke blocked'),{code});}
const allowedReason=new Set(['contract_mismatch','input_hash_mismatch','approval_binding_mismatch','source_drift','route_blocked','source_unavailable','official_command_failed','timeout','snapshot_mismatch','verify_blocked','host_blocked','unexpected_graph_status','negative_gate_failed','unexpected_changes','artifact_binding_mismatch']);
function why(s){if(/proxy|rota de pesquisa/i.test(s))return 'route_blocked';if(/mudou entre consultas|mudou; colete/i.test(s))return 'source_drift';if(/DNS|consulta HTTPS|indisponível|redirecionamento/i.test(s))return 'source_unavailable';if(/execute npm run verify|verificação do ambiente|pré-requisitos ausentes/i.test(s))return 'verify_blocked';return 'official_command_failed';}
function cliPath(root,name='IntegraTech'){return path.join(root,'tools',name+'.IA.Toolkit','scripts/toolkit.mjs');}
function call(label,root,args,{name='IntegraTech',negative=false,blockedJson=false,time=180000}={}){
 phase=label;const r=spawnSync(process.execPath,[cliPath(root,name),...args],{cwd:root,encoding:'utf8',timeout:time,maxBuffer:2*1024*1024,stdio:['ignore','pipe','pipe']});
 const row={name:label,exit:Number.isInteger(r.status)?r.status:null,status:'blocked'};report.steps.push(row);
 if(r.error){row.reason=r.error.code==='ETIMEDOUT'?'timeout':'official_command_failed';need(false,row.reason);}
 if(negative){need(r.status===2,'negative_gate_failed');row.status='expected_rejected';if(!blockedJson)return row;}
 else need(r.status===0,why(String(r.stderr??'')));
 let v;try{v=JSON.parse(r.stdout);}catch{need(false,'contract_mismatch');}
 row.status=negative?'expected_rejected':'observed';if(typeof v.status==='string'&&/^[a-z_]{1,64}$/.test(v.status))row.official_status=v.status;
 return v;
}
function inventory(root,{includeScratch=true}={}){
 const map={};let total=0;
 function walk(dir,rel=''){
  for(const name of fs.readdirSync(dir).sort()){
   const r=rel?rel+'/'+name:name;if(!includeScratch&&(r==='.scratch'||r.startsWith('.scratch/')))continue;
   need(/^[\w. @()+,-]+$/.test(name)&&name!=='.'&&name!=='..','snapshot_mismatch');
   const p=path.join(dir,name),st=fs.lstatSync(p);need(!st.isSymbolicLink(),'snapshot_mismatch');
   if(st.isDirectory()){map[r+'/']='dir';walk(p,r);}
   else{need(st.isFile()&&st.size<=32*1024*1024,'snapshot_mismatch');total+=st.size;need(total<=128*1024*1024,'snapshot_mismatch');const b=fs.readFileSync(p);need(b.length===st.size,'snapshot_mismatch');map[r]=h(b);}
   need(Object.keys(map).length<=4096,'snapshot_mismatch');
  }
 }
 if(fs.existsSync(root))walk(root);return map;
}
const mapHash=m=>jhash(m);
const changed=(a,b)=>[...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>a[k]!==b[k]&&!k.endsWith('/'));
const fsHash=(root,p)=>h(bytes(root,p));
const dry=(label,root,args,target=root)=>{const pre=inventory(target),rootPre=inventory(root),r=call(label,root,[...args,'--dry-run']);need(r.status==='planned','contract_mismatch');const post=inventory(target);need(eq(pre,post)&&eq(rootPre,inventory(root)),'snapshot_mismatch');report.observations[label]={status:'planned',before:mapHash(pre),after:mapHash(post),writes:0};return r;};
function toolImport(root,name,module){return import(pathToFileURL(path.join(root,'tools',name+'.IA.Toolkit','scripts/lib',module)).href);}
let context,domain,packet,supp,legacy,archSupp,archLegacy,approvalBytes;
const approvalRef='.scratch/stage2-test-approval.md',activeApproval='references/technology-approval.md';
const packetPath='references/technical-research/'+pin.technical_research_sha256+'.json';
function loadPinned(){
 need(eq(fs.readdirSync(input).sort(),Object.keys(pin.input_sha256).sort()),'input_hash_mismatch');
 for(const [k,v] of Object.entries(pin.input_sha256)){const st=fs.lstatSync(path.join(input,k));need(st.isFile()&&!st.isSymbolicLink()&&st.size<131072&&fsHash(input,k)===v,'input_hash_mismatch');}
 const s=read(input,'status.json');need(s.base===pin.base&&s.tree===pin.tree&&s.result==='stage1_observed_awaiting_human_exact_approval'&&s.official_check.status==='verified_record'&&s.official_check.authenticity==='local_record_not_authenticated'&&s.business_authorized===false&&s.approval_granted===false&&s.official_check.technical_research_sha256===pin.technical_research_sha256&&eq(s.model_snapshot_before,s.model_snapshot_after),'artifact_binding_mismatch');
 for(const [n,x] of Object.entries(s.artifacts))need(pin.input_sha256[n]===x.raw_sha256,'artifact_binding_mismatch');
 for(const [n,x] of Object.entries(s.fixture.generated))need(pin.input_sha256[n]===x.raw_sha256,'artifact_binding_mismatch');
 context=read(input,'context.json');domain=read(input,'domain-actual.json');packet=read(input,'technical-actual.json');
 supp=read(input,'technology-supplement-proposed.json');legacy=read(input,'technology-legacy-proposed.json');archSupp=read(input,'architecture-supplement-proposed.json');archLegacy=read(input,'architecture-legacy-proposed.json');
 need(jhash(context)===pin.context_sha256&&jhash(packet)===pin.technical_research_sha256&&body(supp)===pin.technology_sha256&&body(legacy)===pin.legacy_technology_sha256&&body(archSupp)===pin.supplement_architecture_sha256&&body(archLegacy)===pin.legacy_architecture_sha256,'approval_binding_mismatch');
 need([supp,legacy,archSupp,archLegacy].every(d=>d.approval.status==='proposed'),'approval_binding_mismatch');
 need(domain.sources.length===2&&packet.sources.length===1&&packet.verification.transport==='guarded-https-v1'&&packet.technology_sha256===pin.technology_sha256&&packet.context_sha256===pin.context_sha256,'artifact_binding_mismatch');
 approvalBytes=bytes(input,'approval.md');const lines=approvalBytes.toString('utf8').split(/\r?\n/);
 for(const [k,v] of Object.entries({technology_sha256:pin.technology_sha256,technical_research_sha256:pin.technical_research_sha256,legacy_technology_sha256:pin.legacy_technology_sha256,legacy_architecture_sha256:pin.legacy_architecture_sha256,supplement_architecture_sha256:pin.supplement_architecture_sha256}))need(lines.includes(k+': '+v),'approval_binding_mismatch');
 const {verification,...collected}=packet;need(eq(collected,read(input,'technical-collected.json')),'artifact_binding_mismatch');
 report.observations.input={approval_reference_sha256:h(approvalBytes),domain_raw_sha256:pin.input_sha256['domain-actual.json'],domain_canonical_sha256:jhash(domain),technical_packet_raw_sha256:pin.input_sha256['technical-actual.json'],technical_research_sha256:jhash(packet),fixture_verified:true,stage1_verified_record:true};
}
function approvedInputs(){
 supp.approval={status:'approved',source_reference:approvalRef,technical_research_sha256:pin.technical_research_sha256,source_reference_sha256:h(approvalBytes)};
 legacy.approval={status:'approved',source_reference:approvalRef};
 for(const [a,sha] of [[archSupp,pin.supplement_architecture_sha256],[archLegacy,pin.legacy_architecture_sha256]])a.approval={status:'approved',approved_by:'Responsável pelo teste (identidade preservada)',approved_at:pin.approved_at,decision_sha256:sha,source_reference:approvalRef,source_reference_sha256:h(approvalBytes)};
 need(body(supp)===pin.technology_sha256&&body(legacy)===pin.legacy_technology_sha256&&body(archSupp)===pin.supplement_architecture_sha256&&body(archLegacy)===pin.legacy_architecture_sha256,'approval_binding_mismatch');
 write(model,approvalRef,approvalBytes);write(adopt,approvalRef,approvalBytes);
 for(const [n,v] of Object.entries({'supp-approved.json':supp,'legacy-approved.json':legacy,'arch-supp-approved.json':archSupp,'arch-legacy-approved.json':archLegacy}))writeJson(work,n,v);
 report.observations.approved_bodies={supplement:body(supp),legacy:body(legacy),architecture_supplement:body(archSupp),architecture_legacy:body(archLegacy),exact_reference_sha256:h(approvalBytes)};
}
function techArgs(supplement=true){return ['--context-file',path.join(input,'context.json'),'--technology-file',path.join(work,supplement?'supp-approved.json':'legacy-approved.json'),'--architecture-file',path.join(work,supplement?'arch-supp-approved.json':'arch-legacy-approved.json'),'--preparation-file',path.join(input,'domain-actual.json'),...(supplement?['--technical-research-file',path.join(input,'technical-actual.json')]:[])];}
function checkApproved(root,supplement){
 const a=techArgs(supplement),tech=a[a.indexOf('--technology-file')+1],arch=a[a.indexOf('--architecture-file')+1];
 const t=call(supplement?'technology_check_supplement':'technology_check_legacy',root,['technology-check','--context-file',path.join(input,'context.json'),'--decision-file',tech,...(supplement?['--preparation-file',path.join(input,'domain-actual.json'),'--technical-research-file',path.join(input,'technical-actual.json')]:[])]);
 need(t.status==='approved'&&t.context_sha256===pin.context_sha256,'approval_binding_mismatch');
 const ar=call(supplement?'architecture_check_supplement':'architecture_check_legacy',root,['architecture-check','--context-file',path.join(input,'context.json'),'--technology-file',tech,'--decision-file',arch,...(supplement?['--preparation-file',path.join(input,'domain-actual.json'),'--technical-research-file',path.join(input,'technical-actual.json')]:[])]);
 need(ar.profile==='simple-application'&&ar.decision_sha256===(supplement?pin.supplement_architecture_sha256:pin.legacy_architecture_sha256)&&ar.validation_status==='not_run','approval_binding_mismatch');
}
function verifyModel(){
 phase='verify_model';
 const r=spawnSync(process.execPath,[path.join(model,'tools/IntegraTech.IA.Toolkit/scripts/verify-model.mjs')],{cwd:model,encoding:'utf8',timeout:600000,maxBuffer:4*1024*1024,stdio:['ignore','pipe','pipe']});
 report.steps.push({name:'verify_model',exit:Number.isInteger(r.status)?r.status:null,status:r.status===0?'observed':'blocked'});
 need(r.status===0&&!r.error,'verify_blocked');
 const v=read(model,'.scratch/toolkit-verification.json');
 need(v.status==='passed'&&digest(v.source_sha256)&&Array.isArray(v.checks)&&v.checks.length>0&&v.checks.every(x=>x.status==='passed'),'verify_blocked');
 return v;
}
function checkDependencies(root,label){
 const d=call(label,root,['dependencies','--provider','cursor']);
 need(!['installation_required','verification_required','blocked'].includes(d.status)&&d.checks.filter(x=>x.required).every(x=>x.status==='available')&&d.research_route.reason_code==='research_network_not_checked'&&eq(d.providers.map(x=>({id:x.id,status:x.status,cli_probe:x.cli_probe})),[{id:'cursor',status:'manual_confirmation',cli_probe:'not_applicable'}]),'host_blocked');
 report.observations[label]={status:d.status,required_checks:d.checks.filter(x=>x.required).map(x=>({id:x.id,status:x.status})),cursor:'metadata_only_manual_confirmation_no_cli'};
}
function graphStatus(root,name,label,shouldBlock=false){
 const r=call(label,root,['graph','validate'],{name,negative:shouldBlock,blockedJson:shouldBlock});
 need(r.scope==='declared_links_only'&&r.status===(shouldBlock?'blocked':'valid')&&Number.isInteger(r.node_count)&&Number.isInteger(r.edge_count),'unexpected_graph_status');
 const result={status:r.status,scope:r.scope,node_count:r.node_count,edge_count:r.edge_count,error_codes:(r.errors??[]).map(x=>x.code),warnings:(r.warnings??[]).length};
 if(shouldBlock)need(result.error_codes.includes('source_hash_mismatch'),'unexpected_graph_status');
 report.observations[label]=result;return result;
}
function checkJournal(root,journalPath,label){
 const rel=path.relative(root,journalPath).replaceAll('\\','/');
 need(/^\.scratch\/adoptions\/(adopt|interface)-[A-Za-z0-9]+\/journal\.json$/.test(rel),'contract_mismatch');
 const j=read(root,rel);need(j.repo===root&&j.status==='applied'&&Array.isArray(j.operations)&&j.operations.length>0,'contract_mismatch');
 for(const op of j.operations){need(typeof op.path==='string'&&!op.path.split('/').some(s=>!s||s==='.'||s==='..')&&!op.path.includes('\\'),'contract_mismatch');const f=path.join(root,op.path);need(op.after===null?!fs.existsSync(f):fs.existsSync(f)&&h(fs.readFileSync(f))===op.after,'contract_mismatch');}
 if(label==='evolution_journal')need(Array.isArray(j.inputHashes)&&Array.isArray(j.intendedOutputs)&&j.intendedOutputs.every(x=>fsHash(root,x.path)===x.sha256),'contract_mismatch');
 report.observations[label]={status:j.status,sha256:fsHash(root,rel),operations:j.operations.length,input_hashes:j.inputHashes?.length??null,intended_outputs:j.intendedOutputs?.length??null};
}
async function inspectProduct(root,name,supplement,label,{architecture=true,graph=true}={}){
 phase=label;
 const state=read(root,'references/project-state.json'),id=read(root,'project.json'),decision=read(root,'references/technology-decision.json'),arch=read(root,'references/architecture-decision.json'),profile=read(root,'references/interface-profile.json');
 need(id.name===name&&id.is_model===false&&id.provider==='cursor'&&state.scope_status==='pending'&&state.plan_gate==='pending'&&state.active_phase==='discovery'&&state.business_implementation==='blocked_until_scope_and_plan'&&state.external_actions_authorized===false&&state.plan_path===null&&state.approval_path===null,'contract_mismatch');
 need(!fs.existsSync(path.join(root,'frontend'))&&!fs.existsSync(path.join(root,'node_modules'))&&!fs.existsSync(path.join(root,'src')),'unexpected_changes');
 need(jhash(read(root,'references/business-context.json'))===pin.context_sha256&&body(decision)===(supplement?pin.technology_sha256:pin.legacy_technology_sha256)&&decision.approval.status==='approved'&&decision.approval.source_reference===activeApproval&&fsHash(root,activeApproval)===h(approvalBytes),'approval_binding_mismatch');
 if(architecture)need(body(arch)===(supplement?pin.supplement_architecture_sha256:pin.legacy_architecture_sha256)&&arch.approval.status==='approved'&&arch.approval.decision_sha256===body(arch)&&fsHash(root,'references/architecture-approval.md')===h(approvalBytes),'approval_binding_mismatch');
 if(supplement)need(state.technical_research_path===packetPath&&state.technical_research_sha256===pin.technical_research_sha256&&decision.approval.technical_research_sha256===pin.technical_research_sha256&&decision.approval.source_reference_sha256===h(approvalBytes)&&fsHash(root,packetPath)===pin.input_sha256['technical-actual.json']&&jhash(read(root,packetPath))===pin.technical_research_sha256&&profile.technical_research_sha256===pin.technical_research_sha256,'artifact_binding_mismatch');
 else need(!Object.hasOwn(state,'technical_research_path')&&!Object.hasOwn(state,'technical_research_sha256')&&!Object.hasOwn(profile,'technical_research_sha256'),'contract_mismatch');
 need(profile.context_sha256===pin.context_sha256&&profile.technology_sha256===jhash(decision)&&eq(profile.selection,decision.options.find(o=>o.id===decision.selected_option).interface),'contract_mismatch');
 for(const item of profile.files)need(fsHash(root,item.path)===item.sha256,'artifact_binding_mismatch');
 const pre=inventory(root);
 // Canonical read-only specialist function; CLI specialist-status auto-syncs
 // traceability and would not be a read-only preservation check.
 const ds=await toolImport(root,name,'domain-workflow.mjs'),meta=ds.inspectSpecialist(root);
 need(meta.context_sha256===pin.context_sha256&&meta.preparation_sha256===jhash(domain)&&fsHash(root,meta.preparation_path)===pin.input_sha256['domain-actual.json'],'artifact_binding_mismatch');
 for(const n of [meta.skill_path,...meta.adapter_paths])need(fsHash(root,n)===meta.skill_sha256,'artifact_binding_mismatch');
 const cap=call(label+'_capability',root,['capability-status'],{name});need(cap.status==='current'&&cap.integrity_matches===true,'contract_mismatch');
 const ui=call(label+'_ui',root,['ui-status'],{name});need(ui.status==='ready'&&ui.business_authorized===false&&ui.profile_sha256===profile.profile_sha256,'contract_mismatch');
 const g=graph?graphStatus(root,name,label+'_graph'):null;
 const after=inventory(root);need(eq(pre,after),'snapshot_mismatch');
 report.observations[label]={project:name,supplement,identity_sha256:fsHash(root,'project.json'),state_sha256:fsHash(root,'references/project-state.json'),technology_body_sha256:body(decision),profile_sha256:profile.profile_sha256,profile_record_sha256:fsHash(root,'references/interface-profile.json'),specialist_sha256:fsHash(root,'references/domain-specialist.json'),skill_sha256:meta.skill_sha256,domain_sha256:fsHash(root,meta.preparation_path),capability_sha256:fsHash(root,'references/capability-recommendations.md'),graph_sha256:fsHash(root,'references/traceability-graph.json'),packet_sha256:supplement?fsHash(root,packetPath):null,business_authorized:false,read_only_inventory_sha256:mapHash(pre),...(g?{graph:g}:{}),product_source_absent:true};
 return {state,decision,arch,profile,meta};
}
function negative(root,name,label,mutate){
 const dst=path.join(work,'negative-'+label);fs.cpSync(root,dst,{recursive:true,errorOnExist:true,force:false});mutate(dst);
 const pre=inventory(dst);call(label,dst,['ui-status'],{name,negative:true});need(eq(pre,inventory(dst)),'snapshot_mismatch');
 report.observations[label]={status:'expected_rejected',before:mapHash(pre),after:mapHash(inventory(dst)),writes:0};
}
try{
 loadPinned();
 need(process.version==='v24.24.0'&&!process.env.GITHUB_TOKEN&&!process.env.GH_TOKEN,'host_blocked');
 const modelBefore=inventory(model,{includeScratch:false}),adoptBefore=inventory(adopt,{includeScratch:false});
 need(eq(modelBefore,adoptBefore),'snapshot_mismatch');
 report.observations.model_source_before=mapHash(modelBefore);
 if(!offline){
  checkDependencies(model,'model_dependencies');
  const verified=verifyModel();
  const audit=await toolImport(model,'IntegraTech','toolkit-audit.mjs');
  need(audit.toolkitSourceFingerprint(model)===verified.source_sha256&&audit.toolkitSourceFingerprint(adopt)===verified.source_sha256,'verify_blocked');
  write(adopt,'.scratch/toolkit-verification.json',bytes(model,'.scratch/toolkit-verification.json'));
  report.observations.model_verification={status:'passed',source_sha256:verified.source_sha256,report_sha256:fsHash(model,'.scratch/toolkit-verification.json'),same_host_copy_sha256:fsHash(adopt,'.scratch/toolkit-verification.json'),checks:verified.checks.map(x=>({check:x.check,status:x.status})),live_model_evals:'not_executed'};
 }
 approvedInputs();checkApproved(model,true);checkApproved(model,false);
 if(offline){report.result='offline_bindings_only_not_executed';}
 else{
  const create=path.join(work,'created'),legacyRoot=path.join(work,'legacy');
  const createArgs=['create-project','--name','ResearchSmoke','--target',create,'--provider','cursor',...techArgs(true)];
  dry('create_dry',model,createArgs,create);
  const created=call('create_apply',model,createArgs);need(created.status==='created','contract_mismatch');
  await inspectProduct(create,'ResearchSmoke',true,'created');
  checkDependencies(adopt,'adopt_dependencies');
  const adoptArgs=['adopt-project','--repo',adopt,'--name','ResearchSmoke','--provider','cursor',...techArgs(true)];
  dry('adopt_dry',adopt,adoptArgs);
  const adopted=call('adopt_apply',adopt,adoptArgs);need(adopted.status==='adopted','contract_mismatch');
  checkJournal(adopt,adopted.journal,'adopt_journal');
  await inspectProduct(adopt,'ResearchSmoke',true,'adopted');
  const legacyArgs=['create-project','--name','ResearchLegacySmoke','--target',legacyRoot,'--provider','cursor',...techArgs(false)];
  dry('legacy_create_dry',model,legacyArgs,legacyRoot);
  const legacyCreated=call('legacy_create_apply',model,legacyArgs);need(legacyCreated.status==='created','contract_mismatch');
  const beforeLegacy=await inspectProduct(legacyRoot,'ResearchLegacySmoke',false,'legacy_created');
  const beforeLegacyAll=inventory(legacyRoot);
  const uiArgs=['ui-prepare','--technical-research-file',path.join(input,'technical-actual.json')];
  call('legacy_requires_explicit_mode',legacyRoot,[...uiArgs,'--dry-run'],{name:'ResearchLegacySmoke',negative:true});
  need(eq(beforeLegacyAll,inventory(legacyRoot)),'snapshot_mismatch');
  // Preserve old exact decision and approval only in private historical area.
  write(legacyRoot,'.scratch/stage2-history/legacy-technology-decision.json',bytes(legacyRoot,'references/technology-decision.json'));
  write(legacyRoot,'.scratch/stage2-history/legacy-technology-approval.md',bytes(legacyRoot,activeApproval));
  report.observations.legacy_history={decision_sha256:fsHash(legacyRoot,'.scratch/stage2-history/legacy-technology-decision.json'),approval_sha256:fsHash(legacyRoot,'.scratch/stage2-history/legacy-technology-approval.md')};
  const next=structuredClone(supp);next.approval.source_reference=activeApproval;
  need(body(next)===pin.technology_sha256&&fsHash(legacyRoot,activeApproval)===h(approvalBytes),'approval_binding_mismatch');
  fs.writeFileSync(path.join(legacyRoot,'references/technology-decision.json'),JSON.stringify(next,null,2)+'\n');
  const beforeApply=inventory(legacyRoot),beforeManaged=inventory(legacyRoot,{includeScratch:false});
  call('evolution_before_packet_blocked',legacyRoot,['ui-status'],{name:'ResearchLegacySmoke',negative:true});need(eq(beforeApply,inventory(legacyRoot)),'snapshot_mismatch');
  const pre=call('evolution_dry',legacyRoot,[...uiArgs,'--dry-run'],{name:'ResearchLegacySmoke'});
  need(pre.status==='planned'&&eq(beforeApply,inventory(legacyRoot)),'snapshot_mismatch');report.observations.evolution_dry={status:'planned',writes:0,before:mapHash(beforeApply),after:mapHash(inventory(legacyRoot))};
  const applied=call('evolution_apply',legacyRoot,uiArgs,{name:'ResearchLegacySmoke'});need(applied.status==='prepared','contract_mismatch');
  const afterManaged=inventory(legacyRoot,{includeScratch:false});
  const after=await inspectProduct(legacyRoot,'ResearchLegacySmoke',true,'evolved',{architecture:false,graph:false});
  const actualChanged=changed(beforeManaged,afterManaged);
  const allowed=new Set(['references/interface-profile.json','references/project-state.json',packetPath,...beforeLegacy.profile.files.map(x=>x.path),...after.profile.files.map(x=>x.path)]);
  need(actualChanged.every(p=>allowed.has(p))&&actualChanged.includes(packetPath)&&eq(after.state,{...beforeLegacy.state,technical_research_path:packetPath,technical_research_sha256:pin.technical_research_sha256}),'unexpected_changes');
  for(const f of [beforeLegacy.meta.preparation_path,'references/domain-specialist.json',beforeLegacy.meta.skill_path,...beforeLegacy.meta.adapter_paths,'references/capability-recommendations.md','references/traceability-graph.json','references/architecture-decision.json','references/architecture-approval.md',activeApproval])need(beforeManaged[f]===afterManaged[f],'unexpected_changes');
  need(fsHash(legacyRoot,'.scratch/stage2-history/legacy-technology-decision.json')===report.observations.legacy_history.decision_sha256&&fsHash(legacyRoot,'.scratch/stage2-history/legacy-technology-approval.md')===report.observations.legacy_history.approval_sha256,'unexpected_changes');
  checkJournal(legacyRoot,applied.journal,'evolution_journal');
  // Old graph and architecture remain historical; no sync/approval/rebinding
  // to force green. Expected linkage blocker, not a successful architecture gate.
  graphStatus(legacyRoot,'ResearchLegacySmoke','evolution_historical_graph',true);
  const preArch=inventory(legacyRoot);
  call('evolution_architecture_historical_binding',legacyRoot,['architecture-check','--context-file',path.join(legacyRoot,'references/business-context.json'),'--technology-file',path.join(legacyRoot,'references/technology-decision.json'),'--decision-file',path.join(legacyRoot,'references/architecture-decision.json')],{name:'ResearchLegacySmoke',negative:true});
  need(eq(preArch,inventory(legacyRoot)),'snapshot_mismatch');
  report.observations.evolution_changes={managed_changed_count:actualChanged.length,managed_changed_paths:actualChanged.sort(),domain_specialist_capability_graph_architecture_history_preserved:true,graph_reconciliation_pending:true,architecture_reconciliation_pending:true};
  negative(create,'ResearchSmoke','tampered_packet',r=>fs.appendFileSync(path.join(r,packetPath),'\n'));
  negative(create,'ResearchSmoke','tampered_approval',r=>fs.appendFileSync(path.join(r,activeApproval),'alterado\n'));
  negative(create,'ResearchSmoke','tampered_state',r=>{const s=read(r,'references/project-state.json');s.technical_research_sha256='0'.repeat(64);fs.writeFileSync(path.join(r,'references/project-state.json'),JSON.stringify(s,null,2)+'\n');});
  need(eq(modelBefore,inventory(model,{includeScratch:false})),'unexpected_changes');
  for(const [n,sha] of Object.entries(pin.input_sha256))need(fsHash(input,n)===sha,'input_hash_mismatch');
  report.observations.model_source_after=mapHash(inventory(model,{includeScratch:false}));
  report.result='stage2_materialization_observed_trace_reconciliation_pending_no_business';
 }
}catch(e){report.failure={phase,reason:allowedReason.has(e?.code)?e.code:'unknown'};}
finally{fs.writeFileSync(path.join(out,'stage2.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});}
process.exitCode=report.result==='stage2_materialization_observed_trace_reconciliation_pending_no_business'||report.result==='offline_bindings_only_not_executed'?0:2;
