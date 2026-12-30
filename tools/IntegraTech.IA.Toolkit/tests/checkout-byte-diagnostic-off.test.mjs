import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {diagnoseCheckoutBytes} from '../scripts/lib/checkout-byte-diagnostic-off.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
const oid=(b,algorithm='sha1')=>createHash(algorithm).update('blob '+b.length+'\0').update(b).digest('hex');
const args=(blob,worktree,algorithm='sha1')=>({blob,worktree,expectedBlobSha256:sha(blob),expectedBlobOid:oid(blob,algorithm)});
const observe=(b,w,algorithm)=>diagnoseCheckoutBytes(args(Buffer.from(b),Buffer.from(w),algorithm));
const closed=r=>{assert.equal(r.authority,'none');assert.equal(r.gate_effect,'none');assert.equal(r.execution_authorized,false);assert.equal(r.retry_authorized,false);assert.equal(r.filter_cause_verified,false);assert.equal(Object.isFrozen(r),true);assert.equal(Object.hasOwn(r,'content'),false);assert.equal(Object.hasOwn(r,'path'),false);};

test('exact bytes and both Git object hash formats are distinguished from authorization',()=>{
 for(const alg of ['sha1','sha256']){const r=observe('hello\n','hello\n',alg);closed(r);assert.equal(r.reason_code,'bytes_equal');assert.equal(r.raw_bytes_equal,true);assert.equal(r.blob_sha256,sha(Buffer.from('hello\n')));assert.equal(r.blob_oid,oid(Buffer.from('hello\n'),alg));}
});
test('line-ending-only expansion/contraction observed, original bytes unequal',()=>{
 for(const [a,b,c] of [['a\nb\n','a\r\nb\r\n','crlf_expansion_only'],['a\r\nb\r\n','a\nb\n','crlf_contraction_only'],['a\r\nb\n','a\r\nb\r\n','crlf_expansion_only'],['a\r\nb\n','a\nb\n','crlf_contraction_only']]){
  const before=Buffer.from(a),after=Buffer.from(b),r=diagnoseCheckoutBytes(args(before,after));closed(r);assert.equal(r.reason_code,c);assert.equal(r.raw_bytes_equal,false);assert.equal(r.blob_sha256,sha(before));assert.equal(r.worktree_sha256,sha(after));assert.deepEqual(before,Buffer.from(a));assert.deepEqual(after,Buffer.from(b));
 }
});
test('mixed direction, partial CRLF, BOM, bare CR, content and binary differences are not conflated',()=>{
 for(const [a,b] of [['a\r\nb\n','a\nb\r\n'],['a\nb\n','a\r\nb\n'],['a\n','\ufeffa\n'],['a\r','a\n'],['a\n','b\r\n'],[Buffer.from([0,10]),Buffer.from([0,20])]]){
  const r=observe(a,b);closed(r);assert.equal(r.reason_code,'other_byte_drift');assert.equal(r.raw_bytes_equal,false);
 }
 const r=observe(Buffer.from([0,10]),Buffer.from([0,13,10]));assert.equal(r.reason_code,'crlf_expansion_only');assert.equal(r.filter_cause_verified,false);
});
test('exact declared source mismatch cannot become line-ending diagnosis or equality',()=>{
 const input=args(Buffer.from('a\n'),Buffer.from('a\r\n'));
 for(const delta of [{expectedBlobSha256:'0'.repeat(64)},{expectedBlobOid:'0'.repeat(40)},{expectedBlobOid:'0'.repeat(64)}]){const r=diagnoseCheckoutBytes({...input,...delta});closed(r);assert.equal(r.reason_code,'blob_identity_mismatch');assert.equal(r.raw_bytes_equal,null);}
});
test('closed inputs reject paths, accessors, unexpected properties, invalid digest formats, types, oversized buffers, and shared backing storage',()=>{
 const valid=args(Buffer.from('a'),Buffer.from('a'));let invoked=false;
 const getter={...valid,get blob(){invoked=true;throw Error('unexpected access')}};
 for(const input of [null,[],getter,{...valid,path:'unused'},{...valid,expectedBlobOid:'0'.repeat(39)},{...valid,expectedBlobSha256:'A'.repeat(64)},{...valid,blob:'a'},{...valid,blob:Buffer.alloc(16*1024*1024+1)},{...valid,worktree:Buffer.from(new SharedArrayBuffer(1))}]){
  const r=diagnoseCheckoutBytes(input);closed(r);assert.equal(r.reason_code,'invalid_input');assert.equal(r.raw_bytes_equal,null);assert.equal(r.blob_sha256,null);
 }assert.equal(invoked,false);
});
test('empty bytes are valid, output contains only closed hashes/counts/status',()=>{
 const r=observe('','');closed(r);assert.equal(r.reason_code,'bytes_equal');assert.equal(r.blob_bytes,0);assert.equal(r.worktree_bytes,0);
 assert.deepEqual(Object.keys(r).sort(),['authority','blob_bytes','blob_oid','blob_sha256','execution_authorized','filter_cause_verified','gate_effect','raw_bytes_equal','reason_code','retry_authorized','worktree_bytes','worktree_sha256'].sort());
});
test('exact independently observed fictional Git blob and checkout witnesses retain unequal raw hashes',()=>{
 const blob=Buffer.from('fixture-a\nfixture-b\n'),worktree=Buffer.from('fixture-a\r\nfixture-b\r\n');
 const input={blob,worktree,expectedBlobSha256:'2d86bd3903dc08ed283bab30e5dd66bef9487120e89344de565daca107e5f857',expectedBlobOid:'542ecafd81fc4e35bd2568b5f18625c1bafa1e13'};
 const r=diagnoseCheckoutBytes(input);closed(r);assert.equal(r.reason_code,'crlf_expansion_only');assert.equal(r.raw_bytes_equal,false);assert.equal(r.worktree_sha256,'8061013823de3dad0b22c73c554890f87eba1d464125e001b7de6c5043dd5d62');
 const preserved=diagnoseCheckoutBytes({...input,worktree:Buffer.from(blob)});closed(preserved);assert.equal(preserved.reason_code,'bytes_equal');assert.equal(preserved.raw_bytes_equal,true);
});

test('digest fields with any terminal line separator are invalid, not a source identity mismatch',()=>{
 for(const alg of ['sha1','sha256']){
  const valid=args(Buffer.from('a'),Buffer.from('b'),alg);
  for(const suffix of ['\n','\r','\r\n','\u2028','\u2029',' ','\0']){
   for(const field of ['expectedBlobSha256','expectedBlobOid']){
    const r=diagnoseCheckoutBytes({...valid,[field]:valid[field]+suffix});
    closed(r);assert.equal(r.reason_code,'invalid_input',alg+' '+field+' '+JSON.stringify(suffix));assert.equal(r.blob_sha256,null);assert.equal(r.blob_oid,null);
   }
  }
 }
});
