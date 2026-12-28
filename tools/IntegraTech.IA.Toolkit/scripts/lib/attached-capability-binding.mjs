import {lstatSync,openSync,fstatSync,closeSync,writeFileSync,fsyncSync,unlinkSync,mkdirSync,rmdirSync} from 'node:fs';
import {resolve,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {contained,assertNoLinks,assertSanitized} from './paths.mjs';
import {readTechnicalFileSnapshot} from './technical-research.mjs';
import {inspectCurrentSelection,currentPreparationPath,parseStrict} from './current-capability-check.mjs';
import {inspectReceipts,collectResearch,diagnoseResearch,verifyResearch} from './domain-research.mjs';
import {digest,meaningful} from './domain-specialist.mjs';
import {validateContract} from './contracts.mjs';
import {inspectSpecialist} from './domain-workflow.mjs';
const installedRoot=resolve(fileURLToPath(new URL('../../../../',import.meta.url)));
const bytesFor=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');
export const currentBindingPath=preparationFile=>{if(!currentPreparationPath(preparationFile))throw Error('Informe a preparação atual na pasta references da gestão anexada.');return preparationFile+'.capability-binding.json';};
const fail=(reason_code,message='Seleção atual da gestão anexada inválida. Preserve os registros históricos e execute research-collect --project ID com uma nova preparação e saída em references/current-*.json.')=>Object.assign(new Error(message),{reason_code});
const sameIdentity=(a,b)=>a.dev===b.dev&&a.ino===b.ino;
const sameSnapshot=(a,b)=>sameIdentity(a.identity,b.identity)&&a.identity.size===b.identity.size&&a.identity.mtimeMs===b.identity.mtimeMs&&a.identity.ctimeMs===b.identity.ctimeMs&&a.identity.nlink===b.identity.nlink&&a.bytes.equals(b.bytes);
function absent(path){assertNoLinks(path);try{lstatSync(path);}catch(e){if(e.code==='ENOENT')return;throw e;}throw fail('current_binding_collision','Saída ou vínculo já existe. Preserve os registros e escolha um novo nome em references/current-*.json.');}
function readStrict(path,max=128*1024){return parseStrict(readTechnicalFileSnapshot(path,max).bytes);}
export function managedAttachmentForRepo(repo,known={}){
 const control=resolve(repo);assertNoLinks(control);
 const rel=relative(installedRoot,control).split(sep).join('/');const match=/^\.integratech\/projects\/([a-z0-9][a-z0-9-]{0,59})$/.exec(rel);
 if(match)return {repo:installedRoot,project:match[1]};
 const optional=path=>{const full=contained(control,path);try{lstatSync(full);}catch(e){if(e.code==='ENOENT')return undefined;throw e;}return readStrict(full);};
 // Known identity/state values are local reads from internal consumers, not trust roots.
 const identity=Object.hasOwn(known,'identity')?known.identity:optional('project.json'),state=Object.hasOwn(known,'state')?known.state:optional('references/project-state.json');
 let link=false;try{lstatSync(contained(control,'project-link.json'));link=true;}catch(e){if(e.code!=='ENOENT')throw e;}
 if(link||identity?.mode==='attached'||state?.project_mode==='attached')throw fail('current_binding_wrong_manager','Gestão anexada não pertence ao toolkit em execução. Abra a instalação correta e escolha o projeto registrado.');return null;
}
export function inspectBoundSelection(input){
 try {
  const selected=inspectCurrentSelection(input);inspectReceipts(selected.preparation);
  const sidecar=contained(selected.control,currentBindingPath(input.preparationFile));const first=readTechnicalFileSnapshot(sidecar);
  const collectionId=parseStrict(first.bytes)?.collection_id;
  if(typeof collectionId!=='string'||!(/^[a-f0-9]{32}$/.test(collectionId)))throw fail('current_binding_mismatch');
  // Local collection identity separates explicit recollections; it is not authentication.
  const bindingFor=(path,bytes)=>({...selected.bindingFor(path,bytes),collection_id:collectionId});
  const expected=bytesFor(bindingFor());
  if(!first.bytes.equals(expected))throw fail('current_binding_mismatch');
  const assertSidecar=()=>{const now=readTechnicalFileSnapshot(sidecar);if(!sameSnapshot(first,now))throw fail('current_binding_mismatch');};
  const assertUnchanged=()=>{selected.assertUnchanged();assertSidecar();};const assertStableInputs=()=>{selected.assertStableInputs();assertSidecar();};
  assertUnchanged();return {...selected,bindingFor,companionBytes:Buffer.from(first.bytes),assertUnchanged,assertStableInputs};
 }catch(error){if(error.reason_code)throw error;throw fail('current_binding_missing_or_invalid');}
}
// Private pair writer; caller enforces controlled paths and current selection.
function publishNewPair(control,entries,check){
 const files=entries.map(([path,bytes])=>({path:contained(control,path),bytes:Buffer.from(bytes)}));if(files.length!==2||files[0].path===files[1].path)throw fail('current_binding_collision');
 const acquired=[];let uncertain=false;
 const verifyOwn=own=>{const r=readTechnicalFileSnapshot(own.path);if(!sameIdentity(own.stat,r.identity)||!own.bytes.equals(r.bytes))throw fail('current_binding_conflict');return r;};
 const guard=()=>{check();for(const own of acquired)verifyOwn(own);for(const f of files)if(!acquired.some(x=>x.path===f.path))absent(f.path);};
 try{guard();for(const f of files){guard();let fd;try{fd=openSync(f.path,'wx',0o600);uncertain=true;const stat=fstatSync(fd);acquired.push({...f,stat});uncertain=false;writeFileSync(fd,f.bytes);fsyncSync(fd);}finally{if(fd!==undefined)closeSync(fd);}verifyOwn(acquired.at(-1));}guard();}
 catch(error){let incomplete=uncertain;try{for(const own of acquired)verifyOwn(own);}catch{incomplete=true;}
  if(!incomplete){for(const own of [...acquired].reverse())try{const now=verifyOwn(own);assertNoLinks(own.path);const st=lstatSync(own.path);if(!sameIdentity(now.identity,st))throw Error();unlinkSync(own.path);}catch{incomplete=true;break;}}
  if(incomplete)throw fail('current_binding_recovery_required','Gravação do novo par interrompida; preserve os arquivos e confira a preparação/vínculo antes de usar um novo nome.');throw error;
 }
}
function inputSelection(input,requireReceipts=false){
 try{return inspectCurrentSelection({repo:input.repo,project:input.project,preparationFile:input.preparationFile},{requireReceipts});}catch{throw fail('current_selection_invalid');}
}
export async function collectAttachedResearch(input){
 if(typeof input.preparationFile!=='string'||!/^references\/current-[a-zA-Z0-9][a-zA-Z0-9_-]{0,90}\.json$/.test(input.preparationFile))throw fail('current_selection_invalid');
 const selected=inputSelection(input,false);
 const output=input.output;
 if(typeof output!=='string'||!/^references\/current-[a-zA-Z0-9][a-zA-Z0-9_-]{0,90}\.json$/.test(output)||output===input.preparationFile)throw fail('current_binding_collision','Informe uma saída nova references/current-*.json, diferente da entrada.');
 const outputPath=contained(selected.control,output),sidecarPath=contained(selected.control,currentBindingPath(output));
 const check=()=>selected.assertUnchanged();check();absent(outputPath);absent(sidecarPath);
 const preparation=await collectResearch({context:selected.context,preparation:selected.preparation,...(input.request?{request:input.request}:{})});
 check();inspectReceipts(preparation);const outputBytes=bytesFor(preparation),companionBytes=bytesFor({...selected.bindingFor(output,outputBytes),collection_id:randomBytes(16).toString('hex')});
 publishNewPair(selected.control,[[output,outputBytes],[currentBindingPath(output),companionBytes]],check);
 const bound=inspectBoundSelection({repo:input.repo,project:input.project,preparationFile:output});bound.assertUnchanged();
 return {status:'collected',output,companion:currentBindingPath(output),project_id:input.project,current_binding:'structural_match_only',approval:false,business_authorized:false,execution_authorized:false,gate_effect:'none',next_step:'Revise os achados e execute specialist-check para revalidar os comprovantes; preserve os registros anteriores.'};
}
export async function diagnoseAttachedResearch(input){
 const selected=inputSelection(input,false);selected.assertUnchanged();const result=await diagnoseResearch({context:selected.context,preparation:selected.preparation,offline:input.offline,...(input.request?{request:input.request}:{})});selected.assertUnchanged();return {...result,project_id:input.project,current_binding:'diagnostic_only'};
}
export async function checkAttachedSpecialist(input){
 const selected=inspectBoundSelection({repo:input.repo,project:input.project,preparationFile:input.preparationFile});selected.assertUnchanged();
 await verifyResearch({context:selected.context,preparation:selected.preparation,...(input.request?{request:input.request}:{})});selected.assertUnchanged();
 return {status:'ready',context_sha256:selected.result.context_sha256,preparation_sha256:selected.result.preparation_semantic_sha256,capability_recommendations:'complete',current_binding:'structural_match_only',project_id:input.project,not_assessed:selected.result.not_assessed,deferred:selected.result.deferred,approval:false,business_authorized:false,execution_authorized:false,gate_effect:'none'};
}
function consultationSelection(repo,record){
 const attachment=managedAttachmentForRepo(repo);if(!attachment)throw fail('consultation_current_binding_invalid');
 const bytes=bytesFor(record),value=parseStrict(bytes);validateContract('domain-consultation',value);meaningful(value);assertSanitized(JSON.stringify(value));
 if(!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(value.feature_id))throw fail('consultation_id_invalid','Identificador de funcionalidade inválido.');
 const selected=inspectBoundSelection({...attachment,preparationFile:'references/domain-preparation.json'});
 const meta=inspectSpecialist(repo);for(const field of ['context_sha256','preparation_sha256','skill_sha256'])if(value[field]!==meta[field])throw fail('consultation_binding_mismatch','Consulta diverge do especialista/contexto atual.');
 const path='references/domain-consultations/'+value.feature_id+'.json',companion=path+'.capability-binding.json';
 const bindingBytes=bytesFor({schema_version:1,kind:'current-consultation-binding-v1',project_id:attachment.project,source_binding_sha256:selected.result.source_binding_sha256,feature_id:value.feature_id,record_path:path,record_raw_sha256:digest(bytes),record_semantic_sha256:digest(JSON.stringify(value)),specialist_binding_sha256:digest(selected.companionBytes),binding_authenticity:'not_established',approval:false,business_authorized:false,execution_authorized:false,gate_effect:'none'});
 const check=()=>{selected.assertUnchanged();if(JSON.stringify(record)!==JSON.stringify(value)||JSON.stringify(inspectSpecialist(repo))!==JSON.stringify(meta))throw fail('consultation_current_binding_invalid');};check();return {selected,value,path,companion,bytes,bindingBytes,check};
}
export function inspectAttachedConsultation(repo,record){
 try{const s=consultationSelection(repo,record);const first=readTechnicalFileSnapshot(contained(repo,s.path)),side=readTechnicalFileSnapshot(contained(repo,s.companion));if(!first.bytes.equals(s.bytes)||!side.bytes.equals(s.bindingBytes))throw fail('consultation_current_binding_invalid');s.check();if(!sameSnapshot(first,readTechnicalFileSnapshot(contained(repo,s.path)))||!sameSnapshot(side,readTechnicalFileSnapshot(contained(repo,s.companion))))throw fail('consultation_current_binding_invalid');return {status:'ready',feature_id:s.value.feature_id,current_binding:'structural_match_only'};}
 catch(e){if(e.reason_code)throw e;throw fail('consultation_current_binding_invalid','Consulta anexada sem vínculo atual. Preserve a anterior e registre nova versão do identificador após preparar o especialista.');}
}
export function recordAttachedConsultation(repo,record){
 const s=consultationSelection(repo,record);const dir=contained(repo,'references/domain-consultations');let created;
 try{try{const st=lstatSync(dir);if(!st.isDirectory()||st.isSymbolicLink())throw fail('consultation_current_binding_invalid');}catch(e){if(e.code!=='ENOENT')throw e;mkdirSync(dir);created=lstatSync(dir);}
  s.check();absent(contained(repo,s.path));absent(contained(repo,s.companion));publishNewPair(s.selected.control,[[s.path,s.bytes],[s.companion,s.bindingBytes]],s.check);
 }catch(e){if(created){try{const now=lstatSync(dir);if(now.isDirectory()&&sameIdentity(now,created))rmdirSync(dir);}catch{/* preserve orphan/foreign content */}}throw e;}
 return {...inspectAttachedConsultation(repo,record),path:s.path};
}
