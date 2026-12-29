"""One guarded source child; no retries or raw body persistence."""
import os,sys,shutil,datetime,json
from pathlib import Path
from typed_relay import *
from production_guard import verify,regular
from bounded import run_bounded
from source_observe import CHILD_DIAGNOSTIC_REASONS
VECTOR={'count':1186048,'sha256':'25308e3b570821c3eb91bf00e0ec86795c357697ff09ca09818050148da28c8e'}
NODE_SHA='2f822d544601dfff107f57d945b649d15c5bf6302595735a6bd9cdc7ee9669bd'
NODE_VERSION='v22.23.5'
def stage(s,status):print(json.dumps({'schema':'public_s03_typed_event_v1','stage':s,'outcome':status},separators=(',',':')),flush=True)
def runtime():
 n=Path(shutil.which('node') or '/nonexistent').resolve(strict=True)
 need(n in (Path('/usr/bin/node'),Path('/usr/local/bin/node')) or n.is_relative_to(Path('/opt/hostedtoolcache/node')))
 need(n.stat().st_size<=200*1024*1024)
 with n.open('rb') as f:need(hashlib.file_digest(f,'sha256').hexdigest()==NODE_SHA)
 q=run_bounded([str(n),'--version'],timeout=5,cap=4096,env=SAFE);need(q.returncode==0 and not q.stderr and q.stdout.decode().strip()==NODE_VERSION)
 q=run_bounded(['/usr/bin/python3','-B','relay/verify_trim_equivalence.py',str(n)],timeout=40,cap=4096,env=SAFE)
 need(q.returncode==0 and not q.stderr and json.loads(q.stdout)==VECTOR)
 return {**VECTOR,'node_version':NODE_VERSION,'node_binary_sha256':NODE_SHA}
def convert_child(q,start,finish):
 if q.returncode!=0:
  if q.returncode==2 and not q.stdout:
   try:
    v=json.loads(q.stderr.decode('utf-8','strict'));exact(v,('schema','reason','http_status'))
    need(v['schema']=='public_source_child_diagnostic_v1' and v['reason'] in CHILD_DIAGNOSTIC_REASONS)
    print(json.dumps({'schema':'public_s03_typed_child_block_v1','reason':v['reason']},separators=(',',':')),flush=True)
   except BaseException:pass
  raise Block('source_failed')
 need(not q.stderr and len(q.stdout)<=4096)
 r=parse(q.stdout,4096);exact(r,('source_id','requested_url','final_url','content_sha256','bytes','transport','http_status','nonblank_utf8_trim'))
 alias=r.pop('source_id');return {'alias':alias,**r,'started_at':stamp(start),'finished_at':stamp(finish)}
def run():
 phase='guard'
 try:
  stage(phase,'started');tr,identity,witness=verify(os.environ);stage(phase,'passed')
  phase='reserve';stage(phase,'started')
  owned=Path(os.environ['RUNNER_TEMP']).resolve(strict=True)/'public-s03-typed-envelope-once';owned.mkdir(mode=0o700,exist_ok=False)
  raw=canonical(tr['request'])
  with (owned/'request.json').open('xb') as f:f.write(raw)
  stage(phase,'passed')
  phase='runtime';stage(phase,'started');prof=runtime();stage(phase,'passed')
  phase='observe';stage(phase,'started');start=now();r=parse_request(raw,start);need(start+datetime.timedelta(seconds=25)<=utc(r['expires_at']))
  q=run_bounded(['/usr/bin/python3','-I','-B','relay/source_observe.py','s03'],timeout=25,cap=4096,env=SAFE);finish=now()
  o=convert_child(q,start,finish);data=canonical(envelope(raw,identity,o,finish));need(len(data)<=8192)
  with (owned/'envelope.json').open('xb') as f:f.write(data)
  with (owned/'witness.json').open('xb') as f:f.write(canonical({**witness,'profile':prof,'envelope_sha256':sha(data),'request_sha256':sha(raw),'authority':'none','gate_effect':'none'}))
  stage(phase,'passed')
 except BaseException:
  stage(phase,'blocked');raise
