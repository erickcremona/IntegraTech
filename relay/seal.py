"""After attestation, bind exact subject and emit closed bounded chunk logs only."""
import os,sys,base64
from pathlib import Path
from typed_relay import *
from production_guard import verify,regular
from runner_main import VECTOR,NODE_SHA,NODE_VERSION
CHUNK=1536
MAX_LINE=4096
LIMITS={'request':4096,'envelope':8192,'bundle':65536}
def validate_witness(witness,w,raw,data):
 exact(w,('manifest_sha256','trigger_sha256'))
 need(all(hexn(v,64) for v in w.values()))
 exact(witness,('manifest_sha256','trigger_sha256','profile','envelope_sha256','request_sha256','authority','gate_effect'))
 p=witness['profile'];exact(p,('count','sha256','node_version','node_binary_sha256'))
 need(type(p['count']) is int and p['count']==VECTOR['count'] and p['sha256']==VECTOR['sha256'] and p['node_version']==NODE_VERSION and p['node_binary_sha256']==NODE_SHA)
 need(witness['authority']=='none' and witness['gate_effect']=='none' and witness['envelope_sha256']==sha(data) and witness['request_sha256']==sha(raw) and all(witness[k]==v for k,v in w.items()))
 # Closed projection, even after successful validation; never spread caller fields.
 return {'manifest_sha256':w['manifest_sha256'],'trigger_sha256':w['trigger_sha256'],'profile':{'count':VECTOR['count'],'sha256':VECTOR['sha256'],'node_version':NODE_VERSION,'node_binary_sha256':NODE_SHA},'envelope_sha256':sha(data),'request_sha256':sha(raw),'authority':'none','gate_effect':'none'}
def records(kind,data):
 need(kind in LIMITS and type(data) is bytes and 0<len(data)<=LIMITS[kind])
 count=(len(data)+CHUNK-1)//CHUNK
 digest=sha(data)
 return [{'schema':'public_s03_typed_sealed_chunk_v1','kind':kind,'index':i,'count':count,'total_bytes':len(data),'sha256':digest,'data_base64':base64.b64encode(data[i*CHUNK:(i+1)*CHUNK]).decode('ascii')} for i in range(count)]
def sealed_lines(raw,data,bundle,witness):
 # Build/validate all output before public emission. Transport itself can still
 # truncate/drop rows; independent reassembly must prove completeness or block.
 rows=records('request',raw)+records('envelope',data)+records('bundle',bundle)
 rows.append({'schema':'public_s03_typed_seal_complete_v1','witness':witness,'bundle_sha256':sha(bundle),'bundle_bytes':len(bundle),'chunk_count':len(rows)})
 lines=[canonical(r).decode('ascii').rstrip('\n') for r in rows]
 need(all(0<len(line.encode('ascii'))<=MAX_LINE for line in lines))
 return lines
def run():
 tr,identity,w=verify(os.environ)
 root=Path(os.environ['RUNNER_TEMP']).resolve(strict=True);owned=root/'public-s03-typed-envelope-once';need(owned.is_dir() and not owned.is_symlink())
 raw=regular(owned/'request.json',4096);need(raw==canonical(tr['request']))
 data=regular(owned/'envelope.json',8192);e=parse(data,8192)
 # Historical observation time used for structural check only; live expiry above.
 need(canonical(envelope(raw,identity,e['observation'],utc(e['observation']['finished_at'])))==data)
 witness=validate_witness(parse(regular(owned/'witness.json',4096),4096),w,raw,data)
 b=Path(os.environ['ATTEST_BUNDLE']);need(b.is_absolute() and not b.is_symlink() and b.resolve(strict=True).is_relative_to(root))
 bundle=regular(b,65536)
 for line in sealed_lines(raw,data,bundle,witness):print(line,flush=True)
if __name__=='__main__':
 try:run()
 except BaseException:print('public_s03_typed_seal_blocked',file=sys.stderr);sys.exit(2)
