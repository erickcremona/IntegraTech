// Prospective OFF, input-only evidence classifier. No checkout access, Git,
// subprocess, network, byte recovery/normalization or gate effect.
import {createHash} from 'node:crypto';

const MAX=16*1024*1024;
const isHexOfLength=(value,length)=>typeof value==='string'&&value.length===length&&!/[^a-f0-9]/.test(value);
const keys=['blob','worktree','expectedBlobSha256','expectedBlobOid'];
const sha=b=>createHash('sha256').update(b).digest('hex');
const report=(reason_code,raw_bytes_equal=null,blob_sha256=null,blob_oid=null,worktree_sha256=null,blob_bytes=null,worktree_bytes=null)=>Object.freeze({
 reason_code,raw_bytes_equal,blob_sha256,blob_oid,worktree_sha256,blob_bytes,worktree_bytes,
 authority:'none',filter_cause_verified:false,gate_effect:'none',execution_authorized:false,retry_authorized:false
});
const invalid=()=>report('invalid_input');
function snapshot(value){
 // Reject shared backing storage: a competing worker could otherwise change
 // byte evidence while it is being captured. No path/file/string coercion.
 if(!Buffer.isBuffer(value)||value.length>MAX||!(value.buffer instanceof ArrayBuffer))throw Error('invalid_input');
 return Buffer.from(value);
}
function expandsEveryBareLf(before,after){
 if(after.length<=before.length)return false;
 let j=0;
 for(let i=0;i<before.length;i++){
  if(before[i]===10&&(i===0||before[i-1]!==13)){if(after[j++]!==13)return false;}
  if(after[j++]!==before[i])return false;
 }
 return j===after.length;
}
function contractsEveryCrlf(before,after){
 if(after.length>=before.length)return false;
 let j=0;
 for(let i=0;i<before.length;i++){
  if(before[i]===13&&before[i+1]===10)continue;
  if(after[j++]!==before[i])return false;
 }
 return j===after.length;
}
export function diagnoseCheckoutBytes(input){
 try{
  if(!input||Object.getPrototypeOf(input)!==Object.prototype||Reflect.ownKeys(input).length!==keys.length)return invalid();
  const fields=Object.getOwnPropertyDescriptors(input);
  if(!keys.every(k=>Object.hasOwn(fields,k)&&Object.hasOwn(fields[k],'value')))return invalid();
  const expectedSha=fields.expectedBlobSha256.value,expectedOid=fields.expectedBlobOid.value;
  if(!isHexOfLength(expectedSha,64)||!(isHexOfLength(expectedOid,40)||isHexOfLength(expectedOid,64)))return invalid();
  const blob=snapshot(fields.blob.value),worktree=snapshot(fields.worktree.value);
  const h=sha(blob),w=sha(worktree),oid=createHash(expectedOid.length===40?'sha1':'sha256').update('blob '+blob.length+'\0').update(blob).digest('hex');
  const emit=(reason,equal)=>report(reason,equal,h,oid,w,blob.length,worktree.length);
  // The caller must independently bind the expected hashes to the authorized
  // Git tree. Matching them here does not authenticate their provenance.
  if(h!==expectedSha||oid!==expectedOid)return emit('blob_identity_mismatch',null);
  if(blob.equals(worktree))return emit('bytes_equal',true);
  if(expandsEveryBareLf(blob,worktree))return emit('crlf_expansion_only',false);
  if(contractsEveryCrlf(blob,worktree))return emit('crlf_contraction_only',false);
  return emit('other_byte_drift',false);
 }catch{return invalid();}
}
