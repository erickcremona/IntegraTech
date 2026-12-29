"""Two real observations; output only exact closed envelope after both agree."""
import sys,os,subprocess,time,tempfile
from pathlib import Path
from contract import *
from guard import verify
def child_observation():
 # No inherited credentials/token/config. Absolute Python from hosted runner only.
 proc=subprocess.run(['/usr/bin/python3','-I',str(Path('relay/source_observe.py').resolve())],env={'PATH':'/usr/bin:/bin','LANG':'C.UTF-8','PYTHONNOUSERSITE':'1'},stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=25,check=True)
 return check_receipt(parse(proc.stdout,4096))
def collect(tr,meta,observe=child_observation,clock=now):
 first_start=clock();require(first_start<=utctime(tr['expires_at']),'reservation_expired')
 first=make_observation(observe(),'collect',tr['collect_nonce'],first_start,clock())
 first_hash=sha(canonical(first))
 second_start=clock();require(second_start<=utctime(tr['expires_at']),'reservation_expired')
 second=make_observation(observe(),'revalidate',tr['revalidation_nonce'],second_start,clock())
 check_pair(first,second,tr)
 return {'schema':'public-source-transport-test-v1','scope':'public_only_mechanism_not_project','status':'observed_pending_independent_verification',**meta,'observations':[first,second],'observation_sha256':[first_hash,sha(canonical(second))],'authority':'none','approval':False,'execution_authorized':False,'business_authorized':False,'gate_effect':'none','retry_allowed':False}
def main():
 if len(sys.argv)!=1:raise Block('args')
 tr,meta=verify(os.environ)
 # Re-run the frozen synthetic suite after checkout guard, before any source request.
 suite=subprocess.run(['/usr/bin/python3','-B','-m','unittest','discover','-s','relay','-p','test_*.py'],env={'PATH':'/usr/bin:/bin','LANG':'C.UTF-8','PYTHONNOUSERSITE':'1','PYTHONDONTWRITEBYTECODE':'1'},stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=30)
 require(suite.returncode==0 and len(suite.stdout)<=65536 and len(suite.stderr)<=65536,'tests_blocked')
 root=Path(os.environ['RUNNER_TEMP']).resolve(strict=True);owned=root/'public-source-transport-proof-once'
 owned.mkdir(mode=0o700,exist_ok=False)
 env=collect(tr,meta)
 data=canonical(env);require(len(data)<=8192,'envelope_bound')
 with (owned/'envelope.json').open('xb') as f:f.write(data)
 with (owned/'envelope.sha256').open('x') as f:f.write(sha(data)+'\n')
if __name__=='__main__':
 try:main()
 except BaseException:
  print('public_source_qualification_blocked',file=sys.stderr);sys.exit(2)
