import {readFileSync,mkdirSync,writeFileSync,unlinkSync,openSync,closeSync,fstatSync,lstatSync,constants,fsyncSync,rmdirSync,renameSync,linkSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {contained,assertNoLinks} from './paths.mjs';
import {digest,inspectPreparation} from './domain-specialist.mjs';
import {normalizeInitialContext} from './business-context.mjs';
import {verifyResearch} from './domain-research.mjs';
import {inspectCapabilityRecommendations,renderCapabilityRecommendations} from './capability-recommendations.mjs';

import {inspectBoundSelection,managedAttachmentForRepo,currentBindingPath} from './attached-capability-binding.mjs';

const conflict=()=>new Error('Atualização concorrente: insumo, relatório ou lock alterado; preserve os registros e confira a versão atual antes de tentar novamente.');
const sameIdentity=(a,b)=>a.dev===b.dev&&a.ino===b.ino;
const sameMetadata=(a,b)=>sameIdentity(a,b)&&a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ctimeMs===b.ctimeMs&&a.nlink===b.nlink;
function snapshot(path,optional=false){
 assertNoLinks(path);
 let initial;
 try{initial=lstatSync(path);}catch(error){if(optional&&error.code==='ENOENT')return null;throw error;}
 if(!initial.isFile()||initial.isSymbolicLink())throw conflict();
 const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
 try{
  const opened=fstatSync(fd);
  if(!opened.isFile()||!sameMetadata(initial,opened))throw conflict();
  const bytes=readFileSync(fd);
  assertNoLinks(path);
  if(bytes.length!==opened.size||!sameMetadata(opened,fstatSync(fd))||!sameMetadata(opened,lstatSync(path)))throw conflict();
  return {stat:opened,bytes,hash:digest(bytes)};
 }finally{closeSync(fd);}
}
const sameSnapshot=(a,b)=>a===null||b===null?a===b:a.hash===b.hash&&sameMetadata(a.stat,b.stat);
function acquireLock(path){
 // Hold the command's own exclusive lock across async research. The random
 // marker identifies this writer; never remove a replacement/foreign lock.
 const token='capability-report '+randomUUID()+'\n';
 const fd=openSync(path,'wx');let created;
 try{
  created=fstatSync(fd);
  writeFileSync(fd,token);fsyncSync(fd);
 }catch(error){
  try{const now=lstatSync(path);if(created&&now.isFile()&&!now.isSymbolicLink()&&sameIdentity(created,now))unlinkSync(path);}catch{}
  throw error;
 }finally{closeSync(fd);}
 const owned=snapshot(path);
 if(!sameIdentity(created,owned.stat)||owned.bytes.toString('utf8')!==token)throw conflict();
 return owned;
}
function stillOwned(path,owned){
 try{return sameSnapshot(owned,snapshot(path,true));}catch{return false;}
}
function releaseLock(path,owned){
 const current=snapshot(path,true);
 if(current===null)return 'absent';
 if(!sameSnapshot(owned,current))return 'foreign';
 unlinkSync(path);return 'released';
}
function createArchiveParents(path,created){
 const missing=[];let parent=dirname(path);
 while(true){
  assertNoLinks(parent);
  try{if(!lstatSync(parent).isDirectory())throw conflict();break;}
  catch(error){if(error.code!=='ENOENT')throw error;missing.push(parent);parent=dirname(parent);}
 }
 for(const dir of missing.reverse()){
  assertNoLinks(dir);mkdirSync(dir);assertNoLinks(dir);
  created.push({path:dir,stat:lstatSync(dir)});
 }
}
// Staging a command-owned file gives the actual inode identity BEFORE the
// rename/link, rather than assuming that a same-byte file observed afterward
// belongs to us. Recheck guarded inputs after fsync, immediately before publish.
function publishChecked(path,data,before,check,{record=()=>{},uncertain=()=>{},exclusive=false}={}){
 const temporary=path+'.capability-'+randomUUID()+'.tmp';
 let fd,staged,published=false,recorded=false,failed;
 const cleanTemp=()=>{
  if(!staged)return;
  let current;
  try{current=lstatSync(temporary);}catch(error){if(error.code==='ENOENT')return;throw error;}
  if(!current.isFile()||current.isSymbolicLink()||!sameIdentity(staged,current))throw conflict();
  unlinkSync(temporary);
 };
 const observePublished=()=>{
  const after=snapshot(path);
  if(!sameIdentity(staged,after.stat)||after.hash!==digest(data))throw conflict();
  record(after);recorded=true;
 };
 try{
  fd=openSync(temporary,'wx');staged=fstatSync(fd);
  writeFileSync(fd,data);fsyncSync(fd);closeSync(fd);fd=undefined;
  check();
  // Preserve the existing archive-only hard-link requirement. A normal
  // report/state replacement (including first report) uses atomic rename
  // after recheck; no new hard-link capability dependency.
  if(exclusive){linkSync(temporary,path);published=true;cleanTemp();}
  else{renameSync(temporary,path);published=true;}
  observePublished();
 }catch(error){
  failed=error;
  // A rename/link may have succeeded before observation. Never pretend that
  // an unidentified publication was absent or fully recovered.
  if(published&&!recorded){try{observePublished();}catch{}}
  if(published&&!recorded)uncertain();
  throw error;
 }finally{
  try{if(fd!==undefined)closeSync(fd);cleanTemp();}
  catch(error){uncertain();throw new Error('Falha de limpeza do arquivo temporário próprio; preserve os registros e confira o vínculo atual.',{cause:failed??error});}
 }
}
function rollbackWrites(writes,created,potentialPublication=false){
 let incomplete=potentialPublication;
 // This is conditional best effort, not an across-file atomic transaction.
 // Never overwrite or remove a path whose observed post-write identity/bytes
 // no longer match this command's own exact result.
 for(const row of [...writes].reverse()){
  // If a later write cannot be safely restored, its original archive may
  // be the only preserved copy. Keep that history and its directories.
  if(row.archive&&incomplete)continue;
  try{
   if(!stillOwned(row.path,row.after)){incomplete=true;continue;}
   if(row.before===null)unlinkSync(row.path);
   else publishChecked(row.path,row.before.bytes,row.after,()=>{if(!stillOwned(row.path,row.after))throw conflict();});
  }catch{incomplete=true;}
 }
 for(const dir of incomplete?[]:[...created].reverse()){
  try{const current=lstatSync(dir.path);if(current.isDirectory()&&!current.isSymbolicLink()&&sameIdentity(dir.stat,current))rmdirSync(dir.path);else incomplete=true;}
  catch(error){if(error.code!=='ENOENT')incomplete=true;}
 }
 return incomplete;
}

export async function refreshCapabilityRecommendations({repo,preparation,preparationFile,request}={}){
 const statePath=contained(repo,'references/project-state.json'),identityPath=contained(repo,'project.json');
 const reportPath=contained(repo,'references/capability-recommendations.md');
 const lock=contained(repo,'references/.capability-report.lock');
 const observed=new Map();
 const capture=(path,optional=false)=>{if(!observed.has(path))observed.set(path,snapshot(path,optional));return observed.get(path);};
 const initialState=capture(statePath),initialIdentity=capture(identityPath);
 const state=JSON.parse(initialState.bytes.toString('utf8')),identity=JSON.parse(initialIdentity.bytes.toString('utf8'));
 if(identity.is_model!==false)throw new Error('Relatório de capacidades só pode ser atualizado em projeto adotado.');
 const attachment=managedAttachmentForRepo(repo,{identity,state});let selected,canonicalBinding;
 if(attachment){
  if(typeof preparationFile!=='string'||!/^references\/current-[a-zA-Z0-9][a-zA-Z0-9_-]{0,90}\.json$/.test(preparationFile))throw Error('Informe a preparação atual vinculada por research-collect --project ID.');
  selected=inspectBoundSelection({...attachment,preparationFile});
  if(resolve(selected.control)!==resolve(repo)||selected.result.state_sha256!==initialState.hash||selected.result.management_identity_sha256!==initialIdentity.hash||preparation!==undefined&&JSON.stringify(preparation)!==JSON.stringify(selected.preparation))throw conflict();
  selected.assertUnchanged();
 }
 const contextPath=contained(repo,state.context_path??'references/business-context.json');
 const context=normalizeInitialContext(JSON.parse(capture(contextPath).bytes.toString('utf8')));
 if(selected&&capture(contextPath).hash!==selected.result.context_raw_sha256)throw conflict();
 const previous=capture(reportPath,true);
 // The explicit preparation is a request snapshot (already parsed by the
 // CLI). Also guard the canonical stored preparation, if present; it need
 // not equal this request because a refresh can legitimately bring research
 // updated for a new context.
 capture(contained(repo,'references/domain-preparation.json'),true);
 if(selected)capture(contained(repo,currentBindingPath('references/domain-preparation.json')),true);
 const requestPreparation=preparation??selected?.preparation;const preparationText=JSON.stringify(requestPreparation);
 const input=JSON.parse(preparationText);
 inspectPreparation({context,preparation:input});
 // Capture only builtin metadata actually consulted by the existing
 // capability inspector. No aliasing, new catalog semantics or scope.
 if(selected){canonicalBinding=digest(Buffer.from(JSON.stringify(selected.bindingFor('references/domain-preparation.json',Buffer.from(JSON.stringify(input,null,2)+'\n')),null,2)+'\n'));}else{
 for(const item of (input.capability_recommendations?.items??[]).filter(i=>i.scope==='toolkit_builtin')){
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.name))throw new Error('Identificador interno inválido.');
  const factory='tools/'+identity.name+'.IA.Toolkit/fabrica';
  capture(contained(repo,factory+'/team/catalog.yaml'),true);
  if(item.category==='skills')capture(contained(repo,factory+'/skills/'+item.name+'/SKILL.md'),true);
 }
 inspectCapabilityRecommendations({repo,preparation:input});
 }
 const report=renderCapabilityRecommendations({name:identity.name,context,preparation:input});
 const changed=previous?.bytes.toString('utf8')!==report;
 let archivePath,existingArchive;
 if(changed&&previous){
  archivePath=contained(repo,'references/history/capability-recommendations/'+previous.hash+'.md');
  existingArchive=capture(archivePath,true);
  if(existingArchive&&existingArchive.hash!==previous.hash)throw new Error('Histórico de recomendações conflitante; preservar ambos os arquivos.');
 }
 // No source request is sent while another refresh already owns the lock.
 const owned=acquireLock(lock);
 const writes=[],created=[];let potentialPublication=false,operationError;
 const check=()=>{
  if(!stillOwned(lock,owned))throw conflict();
  try{if(JSON.stringify(requestPreparation)!==preparationText||JSON.stringify(input)!==preparationText)throw conflict();}catch{throw conflict();}
  try{for(const [path,before] of observed){if(!sameSnapshot(before,snapshot(path,true)))throw conflict();}selected?.assertStableInputs();}catch{throw conflict();}
 };
 const commit=(path,data,{archive=false}={})=>{
  check();
  const before=observed.get(path);
  publishChecked(path,data,before,check,{exclusive:archive,uncertain:()=>{potentialPublication=true;},record:after=>{
   writes.push({path,before,after,archive});observed.set(path,after);
  }});
 };
 try{
  check();
  await verifyResearch({context,preparation:input,...(request?{request}:{})});
  // Reject all stale inputs before constructing or publishing any write,
  // and revalidate using the same, unmodified request snapshot.
  check();
  if(!selected)inspectCapabilityRecommendations({repo,preparation:input});
  check();
  let historyPreserved=false;
  if(changed&&previous){
   if(!existingArchive){
    check();createArchiveParents(archivePath,created);
    commit(archivePath,previous.bytes,{archive:true});
   }
   historyPreserved=true;
  }
  if(changed)commit(reportPath,report);
  check();
  // The exact state bytes are still the observed snapshot. Preserve its
  // other fields; avoid rewriting it if the binding is already current.
  const current=JSON.parse(observed.get(statePath).bytes.toString('utf8'));
  if(current.capability_recommendations_sha256!==digest(report)||selected&&current.capability_recommendations_current_binding_sha256!==canonicalBinding){
   commit(statePath,JSON.stringify({...current,capability_recommendations_sha256:digest(report),...(selected?{capability_recommendations_current_binding_sha256:canonicalBinding}:{})},null,2)+'\n');
  }
  check();
  return {status:changed?'refreshed':'unchanged',path:'references/capability-recommendations.md',context_sha256:input.context_sha256,...(changed?{history_preserved:historyPreserved}:{})};
 }catch(error){
  operationError=rollbackWrites(writes,created,potentialPublication)
   ?new Error('Atualização interrompida por conflito ou falha de recuperação; preserve os arquivos atuais e o histórico, e confira o vínculo entre relatório e estado.',{cause:error}):error;
  throw operationError;
 }finally{
  try{const released=releaseLock(lock,owned);if(released==='foreign'&&!operationError)throw conflict();}
  catch(error){throw new Error('Falha de limpeza ou mudança do lock próprio; preserve os locks e arquivos atuais, confira o vínculo entre relatório e estado antes de tentar novamente.',{cause:operationError??error});}
 }
}
