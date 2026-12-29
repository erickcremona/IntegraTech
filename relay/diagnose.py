"""Closed metadata-only child, bounded and reservation checked; no SDK/VM action."""
import os,sys,hashlib,json,datetime,re
from pathlib import Path
from bounded import run_bounded,BoundedFailure,Result
class Block(Exception):pass
def need(x):
 if not x:raise Block()
def exact(v,keys):need(type(v) is dict and set(v)==set(keys))
def hex64(v):return type(v) is str and re.fullmatch('[a-f0-9]{64}',v) is not None
def sha(b):return hashlib.sha256(b).hexdigest()
def parse(b,limit=4096):
 need(type(b) is bytes and 0<len(b)<=limit)
 def strict(pairs):
  v={}
  for k,x in pairs:need(k not in v);v[k]=x
  return v
 try:return json.loads(b,object_pairs_hook=strict,parse_constant=lambda _:(_ for _ in ()).throw(Block()))
 except (UnicodeError,ValueError,TypeError):raise Block() from None
def check_reservation(g,t,budget):
 def utc(z):
  need(type(z) is str and re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z',z) is not None)
  return datetime.datetime.fromisoformat(z[:-1]+'+00:00')
 a,b=utc(g['issued_at']),utc(g['expires_at']);need(a<=t<=b and 0<(b-a).total_seconds()<=1800 and t+datetime.timedelta(seconds=budget)<=b)
def now():return datetime.datetime.now(datetime.timezone.utc)
def check_receipt(res,run):
 need(res.returncode in (0,1) and res.stderr==b'')
 r=parse(res.stdout);exact(r,{'schema','runIdHint','attemptHint','imageVersionHint','identity','observer','qualification','gateEffect','acquisition','licenseAccepted','vmStarted','ioctlExecuted','sdk','kvm','status'})
 need(r['schema']=='p1-runner-metadata-v1' and r['runIdHint']==run and type(r['attemptHint']) is int and r['attemptHint']==1 and type(r['imageVersionHint']) is str and re.fullmatch(r'\d{8}\.\d{1,5}\.\d{1,5}',r['imageVersionHint']) is not None and r['identity']=='unverified_self_report' and r['observer']=='not_established' and r['gateEffect']=='none')
 for k in ('qualification','acquisition','licenseAccepted','vmStarted','ioctlExecuted'):need(r[k] is False)
 s=r['sdk'];k=r['kvm'];need(type(s) is dict and type(k) is dict)
 if 'status' in s:
  exact(s,{'status','errorCategory'});need(s['status']=='blocked' and type(s['errorCategory']) is str and s['errorCategory'] in ('ValueError','FileNotFoundError','PermissionError','OSError','ParseError','UnicodeDecodeError','unknown'));sdk_ok=False
 else:
  exact(s,{'adb','sourceProperties','packageXml','revision','elfHeaderLinuxX64Compatible','provenance'})
  for name,lim in [('adb',100*1024*1024),('sourceProperties',1024*1024),('packageXml',1024*1024)]:
   v=s[name];exact(v,{'bytes','sha256'});need(type(v['bytes']) is int and 1<=v['bytes']<=lim and hex64(v['sha256']))
  need(type(s['revision']) is str and re.fullmatch(r'\d{1,3}\.\d{1,3}\.\d{1,3}',s['revision']) is not None and s['elfHeaderLinuxX64Compatible'] is True and s['provenance']=='not_established');sdk_ok=True
 if k.get('status')=='blocked':exact(k,{'status','ioctlExecuted'});kvm_ok=False
 elif k.get('present') is False:exact(k,{'present','ioctlExecuted'});kvm_ok=False
 else:
  exact(k,{'present','characterDevice','major','minor','accessHint','ioctlExecuted'})
  need(k['present'] is True and type(k['characterDevice']) is bool and type(k['accessHint']) is bool)
  if k['characterDevice']:need(all(type(k[z]) is int and 0<=k[z]<=2**32-1 for z in ('major','minor')))
  else:need(k['major'] is None and k['minor'] is None and k['accessHint'] is False)
  kvm_ok=k['characterDevice'] is True and k['major']==10 and k['minor']==232 and k['accessHint'] is True
 need(k['ioctlExecuted'] is False)
 passed=sdk_ok and kvm_ok
 need(r['status']==('metadata_observed_only' if passed else 'blocked') and res.returncode==(0 if passed else 1))
 return r
def read(p,n):
 with p.open('rb') as f:b=f.read(n+1)
 need(0<len(b)<=n);return b
def main():
 try:
  base=Path(os.environ['RUNNER_TEMP']).resolve(strict=True)/'p1-runner-metadata-once';need(Path(__file__).resolve().parent==base)
  g=parse(read(base/'guard.json',4096))
  exact(g,{'schema','head','run_id','attempt','nonce','issued_at','expires_at','trigger_sha256','manifest_sha256','runner_sha256','diagnose_sha256','bounded_sha256','scope','gate_effect'})
  need(g['schema']=='p1-runner-metadata-guard-v1' and g['scope']=='sdk_kvm_metadata_only' and g['gate_effect']=='none' and g['head']==os.environ['GITHUB_SHA'] and type(g['run_id']) is int and str(g['run_id'])==os.environ['GITHUB_RUN_ID'] and g['attempt']==1 and os.environ['GITHUB_RUN_ATTEMPT']=='1')
  for z in ('nonce','trigger_sha256','manifest_sha256','runner_sha256','diagnose_sha256','bounded_sha256'):need(hex64(g[z]))
  for p,k in [('runner_metadata.py','runner_sha256'),('diagnose.py','diagnose_sha256'),('bounded.py','bounded_sha256')]:need(sha(read(base/p,131072))==g[k])
  check_reservation(g,now(),45)
  env={k:os.environ[k] for k in ('GITHUB_ACTIONS','RUNNER_ENVIRONMENT','RUNNER_OS','RUNNER_ARCH','GITHUB_RUN_ATTEMPT','GITHUB_RUN_ID','ImageVersion') if k in os.environ}
  env.update(PATH='/usr/bin:/bin',LANG='C.UTF-8',TZ='UTC',PYTHONDONTWRITEBYTECODE='1')
  res=run_bounded(['/usr/bin/python3','-I','-B',str(base/'runner_metadata.py')],timeout=45,cap=4096,env=env,cwd=str(base))
  check_reservation(g,now(),0);r=check_receipt(res,str(g['run_id']))
  need(r['imageVersionHint']==env.get('ImageVersion'))
  print('p1_guard='+json.dumps(g,sort_keys=True,separators=(',',':')))
  print('p1_receipt='+json.dumps(r,sort_keys=True,separators=(',',':')))
  print('p1_receipt_sha256='+sha(res.stdout))
  return res.returncode
 except BaseException:
  print('p1_receipt_unavailable');return 2
if __name__=='__main__':sys.exit(main())
