// Read-only projection. A graph link is an index, never a new SDD gate or a receipt.
import { lstatSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { readGraphSource, validateGraphData } from './traceability-graph.mjs';
import { traceDigest } from './traceability-sources.mjs';
import { actionPlan, receiptPath, sddDelegation, verifyReceipt } from './sdd-workflow.mjs';
import { engineeringStatus } from './engineering-loop.mjs';
import { missingTaskHistory } from './task-loop.mjs';
import { fingerprint, inventory, owns } from './candidate.mjs';
import { ignoredSourcePath, sourceFile } from './project-locations.mjs';
import { contained } from './paths.mjs';

const graphFile='references/traceability-graph.json';
const taskPointer=/^\/phases\/(0|[1-9][0-9]*)\/tasks\/(0|[1-9][0-9]*)$/;
const digest=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
const base=()=>({schema_version:1,scope:'local_records_only',delivery_valid:false,checkpoint:'not_verified',tests:[]});
const blocked=(reason_code,result=base())=>({...result,status:'blocked',reason_code,delivery_valid:false,next_action:'reconcile_records_without_repeating'});
function sourcePresence(repo,task,path){
 // Metadata only, no content read by this function. Canonical action-plan checks
 // ownership and paths; refuse operational/sensitive paths even in one-tree mode.
 if(!owns([...task.read_files,...task.write_files],path)||ignoredSourcePath(path))return 'not_checked';
 try{const stat=lstatSync(sourceFile(repo,path));return stat.isFile()&&stat.size<=16*1024*1024?'present_unverified':'unavailable';}
 catch{return 'unavailable';}
}
export function graphEvidence({repo,id}){
 let graph;
 try{
  graph=JSON.parse(readGraphSource(repo,graphFile).text);
  if(validateGraphData({repo,graph}).status!=='valid')return blocked('graph_unverified');
 }catch{return blocked('graph_unverified');}
 const node=graph.nodes.find(item=>item.id===id&&item.kind==='task');
 if(!node||!graph.sync?.nodes.some(item=>item.id===node.id))return blocked('graph_task_not_managed');
 const pointer=node.source.pointer.match(taskPointer);
 if(!pointer)return blocked('graph_task_not_sdd_v2');
 let current,task,delegation;
 try{
  current=actionPlan(repo);const {state,plan,action}=current;
  const declared=plan.phases[Number(pointer[1])]?.tasks[Number(pointer[2])];
  if(!declared||node.source.path!==state.plan_path||node.source.sha256!==action.plan_sha256||id!==`auto-task-${traceDigest(JSON.stringify([state.plan_path,`task:${declared.id}`])).slice(0,24)}`)return blocked('graph_task_binding_mismatch');
  task=action.tasks.find(item=>item.id===declared.id);if(!task)return blocked('graph_task_binding_mismatch');
  delegation=sddDelegation({repo,id:task.id});
 }catch{return blocked('approved_action_plan_unverified');}
 const {action}=current,runId=delegation.task_id;
 const result={...base(),graph_task_id:id,task_id:task.id,plan_sha256:action.plan_sha256,tests:task.test_paths.map((path,index)=>({index,source:sourcePresence(repo,task,path),evidence:'not_verified'}))};
 let receiptExists;
 try{const receipt=lstatSync(contained(repo,receiptPath(action,task.id)));if(!receipt.isFile())return blocked('checkpoint_unverified',result);receiptExists=true;}catch(error){if(error.code!=='ENOENT')return blocked('checkpoint_unverified',result);receiptExists=false;}
 if(receiptExists){
  try{
   const receipt=verifyReceipt(repo,action,task.id);if(!receipt||!digest(receipt.candidate_sha256))return blocked('checkpoint_unverified',result);
   let matches=null;try{matches=fingerprint(inventory(repo))===receipt.candidate_sha256;}catch{}
   return {...result,status:'checkpoint_verified_historical',checkpoint:'verified_historical',candidate_sha256:receipt.candidate_sha256,current_candidate_matches:matches,tests:result.tests.map(item=>({...item,evidence:'checkpoint_verified'})),next_action:matches===true?'consult_sdd_status':'reconcile_current_inventory'};
  }catch{return blocked('checkpoint_unverified',result);}
 }
 try{
  const missing=missingTaskHistory({repo,id:runId});
  if(missing)return {...result,status:'history_unavailable_or_not_started',initialization_recorded:missing.initialization_recorded,attempts:null,checkpoint:'not_recorded',next_action:'consult_original_history_and_sdd_status'};
  const observed=engineeringStatus({repo,id:runId});
  if(observed.phase!=='business'||!isDeepStrictEqual(observed.delegation,delegation)||observed.delegation_sha256!==fingerprint(delegation))return blocked('run_binding_mismatch',result);
  const record={...result,checkpoint:'not_recorded',attempts:observed.attempts,recorded_run_status:observed.status,loop_delivery_valid:observed.delivery_valid===true};
  if(observed.delivery_valid===true){
   const {engineering}=observed,requiresUi=engineering.required_reviews.includes('ux_accessibility');
   const actual=inventory(repo);
   if(!digest(engineering.candidate_sha256)||fingerprint(actual)!==engineering.candidate_sha256||!Array.isArray(engineering.files)||fingerprint(engineering.files)!==engineering.candidate_sha256)return blocked('candidate_inventory_unverified',record);
   const actualHashes=new Map(actual.map(file=>[file.path,file.sha256]));
   const tests=result.tests.map((item,i)=>({...item,evidence:item.source==='present_unverified'&&engineering.validation.test_files?.some(file=>file.path===task.test_paths[i]&&digest(file.sha256)&&file.sha256===actualHashes.get(file.path)&&(!requiresUi||Number.isSafeInteger(file.test_count)&&file.test_count>0))?'current_validation_verified':'not_verified'}));
   // Existing completion/receipt gates also require every intended test; don't
   // suggest completion merely because engineeringStatus validates the loop.
   if(tests.some(item=>item.evidence==='not_verified'))return blocked('planned_tests_unverified',{...record,tests});
   return {...record,status:'current_delivery_valid',delivery_valid:true,candidate_sha256:engineering.candidate_sha256,current_candidate_matches:true,tests,next_action:'consult_sdd_complete'};
  }
  if(observed.effective_status==='stale')return blocked('run_stale',record);
  const reviewPending=observed.status==='review_pending'&&observed.engineering?.validation?.status==='passed';
  if(reviewPending){
   const {engineering}=observed;
   const matches=observed.snapshot_matches&&digest(engineering.candidate_sha256)&&Array.isArray(engineering.files)&&fingerprint(engineering.files)===engineering.candidate_sha256&&fingerprint(inventory(repo))===engineering.candidate_sha256;
   if(!matches)return blocked('run_stale',{...record,current_candidate_matches:false});
   return {...record,status:'validation_recorded_review_pending',current_candidate_matches:true,next_action:'consult_loop_status'};
  }
  return {...record,status:'execution_recorded',next_action:'consult_loop_status'};
 }catch{return blocked('run_unverified',result);}
}
