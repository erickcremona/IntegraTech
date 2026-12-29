"""Distinct one-use public allowlist qualification. No project or receipt authority."""
import os,sys,subprocess,shutil
from pathlib import Path
from contract import *
from guard import verify
SAFE={'PATH':'/usr/local/bin:/usr/bin:/bin','LANG':'C.UTF-8','PYTHONNOUSERSITE':'1','PYTHONDONTWRITEBYTECODE':'1','TZ':'UTC'}
VECTOR={'count':1186048,'sha256':'25308e3b570821c3eb91bf00e0ec86795c357697ff09ca09818050148da28c8e'}
def child_observation(alias):
 require(alias in SOURCES,'source_scope')
 proc=subprocess.run(['/usr/bin/python3','-I',str(Path('relay/source_observe.py').resolve()),alias],env=SAFE,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=25,check=True)
 return check_receipt(parse(proc.stdout,4096),alias)
def collect(tr,meta,trim,observe=child_observation,clock=now):
 obs=[]
 for item in tr['sources']:
  start=clock();require(start<=utctime(tr['expires_at']),'reservation_expired')
  obs.append(make_observation(observe(item['alias']),item,start,clock()))
 check_observations(obs,tr)
 return {'schema':'public-source-remaining-qualification-v1','scope':'public_only_mechanism_not_project','status':'observed_pending_independent_verification',**meta,'trim_oracle':trim,'observations':obs,'observation_sha256':[sha(canonical(o)) for o in obs],'authority':'none','approval':False,'execution_authorized':False,'business_authorized':False,'gate_effect':'none','retry_allowed':False}
def check_trim():
 # Existing hosted runner Node only, no install/download. Environment reset.
 node=Path(shutil.which('node') or '/nonexistent').resolve(strict=True)
 require(node in (Path('/usr/bin/node'),Path('/usr/local/bin/node')) or node.is_relative_to(Path('/opt/hostedtoolcache/node')),'runner_node_scope')
 ver=subprocess.run([str(node),'--version'],env=SAFE,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=5,check=True)
 version=ver.stdout.decode().strip();require(re.fullmatch(r'v(?:22|24)\.\d+\.\d+',version) is not None,'runner_node_version')
 st=node.stat();require(0<st.st_size<=200*1024*1024,'runner_node_bound')
 with node.open('rb') as f:binary=hashlib.file_digest(f,'sha256').hexdigest()
 v=subprocess.run(['/usr/bin/python3','-B','relay/verify_trim_equivalence.py',str(node)],env=SAFE,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=30,check=True)
 require(parse(v.stdout,4096)==VECTOR,'trim_oracle')
 return {**VECTOR,'node_version':version,'node_binary_sha256':binary}
def main():
 if len(sys.argv)!=1:raise Block('args')
 tr,meta=verify(os.environ)
 suite=subprocess.run(['/usr/bin/python3','-B','-m','unittest','discover','-s','relay','-p','test_*.py'],env=SAFE,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=30)
 require(suite.returncode==0 and len(suite.stdout)<=65536 and len(suite.stderr)<=65536,'tests_blocked')
 trim=check_trim()
 root=Path(os.environ['RUNNER_TEMP']).resolve(strict=True);owned=root/'public-source-remaining-proof-once';owned.mkdir(mode=0o700,exist_ok=False)
 data=canonical(collect(tr,meta,trim));require(len(data)<=32768,'envelope_bound')
 with (owned/'envelope.json').open('xb') as f:f.write(data)
 with (owned/'envelope.sha256').open('x') as f:f.write(sha(data)+'\n')
if __name__=='__main__':
 try:main()
 except BaseException:print('public_source_allowlist_qualification_blocked',file=sys.stderr);sys.exit(2)
