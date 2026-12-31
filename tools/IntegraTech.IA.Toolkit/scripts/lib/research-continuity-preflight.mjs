// Consultative, manual, read-only helper. Human host review and a privately
// retained observation are prerequisites, not authenticated claims.
import {lstatSync,realpathSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {assertNoLinks,contained} from './paths.mjs';
import {readTechnicalFileSnapshot} from './technical-research.mjs';
import {inspectCurrentSelection,parseStrict} from './current-capability-check.mjs';
import {currentBindingPath,inspectBoundSelection} from './attached-capability-binding.mjs';
const root=resolve(fileURLToPath(new URL('../../../../',import.meta.url)));
const sha=b=>createHash('sha256').update(b).digest('hex');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const flags=Object.freeze({approval:false,business_authorized:false,execution_authorized:false,research_authorized:false,restoration_authorized:false,current_capability_validated:false,gate_effect:'none',network:'not_checked',binding_authenticity:'not_established',host_review:'operator_report_only',source_content:'not_checked',snapshot_authenticity:'not_established'});
const fields=['manager_identity_sha256','management_identity_sha256','source_binding_sha256','state_sha256','context_raw_sha256','context_sha256','preparation_sha256','preparation_semantic_sha256','canonical_catalog_sha256','local_baseline_sha256','template_manifest_sha256','read_set_sha256','manager_location_sha256','management_location_sha256','source_location_sha256','selection_sha256','collection_binding_sha256'];
const actions={
 consultative_only:'Use apenas fontes públicas para estudo prospectivo; não transfira gestão, contexto privado, dados ou recibos. Coleta e consulta oficiais ficam na gestão persistente autorizada.',
 continuity_unverified:'Preserve os registros; confira o host privado persistente, custódia, caminhos, permissões, exclusividade e a observação anterior. Não refaça vínculo nem copie recibos; revise a seleção no fluxo oficial.',
 recovery_requires_review:'Há notícia de snapshot original; confirme a custódia e revise a recuperação separadamente. Não restaure, reanexe nem sobrescreva registros com este diagnóstico.',
 same_management_ready:'A observação local anterior confere com a seleção atual; revise pendências e siga somente o fluxo oficial de coleta, revalidação, autorização e consulta do especialista.'
};
const result=(status,reason_code,extra={})=>({status,reason_code,...flags,...extra,next_step:actions[status]});
const reviewHost=h=>h?.kind==='persistent'&&h.custody==='private_reviewed'&&h.access==='reviewed'&&h.exclusivity==='reviewed'&&h.continuity==='reviewed'&&['public_only','private_local_reviewed'].includes(h.data_scope);
const disposable=h=>h?.kind==='disposable'&&h.data_scope==='public_only';
const present=p=>{try{assertNoLinks(p);lstatSync(p);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}};
function directoryWitness(path){
 assertNoLinks(path);const info=lstatSync(path,{bigint:true});
 if(!info.isDirectory()||info.ino<=0n||realpathSync(path)!==path)throw Error('directory_not_confirmed');
 return sha(JSON.stringify([path,String(info.dev),String(info.ino)]));
}
function valid(o){return o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===fields.length&&fields.every(k=>Object.hasOwn(o,k)&&(hex(o[k])||(k==='collection_binding_sha256'&&o[k]===null)));}
const matches=(a,b)=>valid(a)&&valid(b)&&fields.every(k=>a[k]===b[k]);
function witness(input){
 const {repo,project,preparationFile,stage}=input;
 if(!['prepared','collected'].includes(stage))throw Error('stage_unknown');
 const selected=stage==='collected'?inspectBoundSelection({repo,project,preparationFile}):inspectCurrentSelection({repo,project,preparationFile},{requireReceipts:false});
 // A draft cannot be a backdoor around a missing/malformed collection companion.
 if(stage==='prepared'&&(selected.preparation.sources.some(s=>Object.hasOwn(s,'receipt'))||present(contained(selected.control,currentBindingPath(preparationFile)))))throw Error('unexpected_collection_binding');
 selected.assertUnchanged();
 const link=readTechnicalFileSnapshot(contained(selected.control,'project-link.json'),128*1024);
 if(sha(link.bytes)!==selected.result.source_binding_sha256)throw Error('link_changed');
 const {source_root:source}=parseStrict(link.bytes);
 const locations=()=>({manager_location_sha256:directoryWitness(root),management_location_sha256:directoryWitness(selected.control),source_location_sha256:directoryWitness(source)});
 const first=locations(),r=selected.result,data=Object.fromEntries(fields.slice(0,12).map(k=>[k,r[k]]));
 Object.assign(data,first,{selection_sha256:sha(JSON.stringify([project,preparationFile,stage,input.host.data_scope])),collection_binding_sha256:stage==='collected'?sha(selected.companionBytes):null});
 selected.assertUnchanged();
 if(JSON.stringify(first)!==JSON.stringify(locations())||!valid(data))throw Error('observation_changed');
 return data;
}
function observe(input,compare){
 if(disposable(input?.host))return result('consultative_only','public_disposable_host');
 if(!reviewHost(input?.host))return result('continuity_unverified','host_review_unconfirmed');
 let current;
 try{current=witness(input);}catch{
  return input.originalSnapshot==='reported'?result('recovery_requires_review','selection_unavailable_snapshot_reported'):result('continuity_unverified','selection_unavailable_or_changed');
 }
 if(!compare)return result('continuity_unverified','observation_captured',{observation:current});
 if(!matches(current,input.previous))return result('continuity_unverified','previous_observation_missing_or_different');
 return result('same_management_ready','same_observed_management',{evidence:'local_structural_match_only'});
}
// Capture stays only with the private custodian; no file written, no receipt.
export function captureResearchContinuity(input={}){return observe(input,false);}
export function researchContinuityPreflight(input={}){return observe(input,true);}
