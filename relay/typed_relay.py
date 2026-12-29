"""Fixed one-source qualification only. Public observation envelope, no manager/receipt authority."""
import hashlib,json,re,datetime,os,sys,subprocess
from pathlib import Path
from source_observe import SOURCES,CAP,Block,require,public_ip,nonblank as body_nonblank
REPO='erickcremona/IntegraTech';REPO_ID=1443091622;OWNER_ID=59920435
WF='.github/workflows/public-s03-typed-envelope-once.yml';REF='refs/heads/dot/public-s03-typed-envelope-once'
PROFILE='public-source-s03-typed-qualification-v1'
URL=SOURCES['s03'];PURPOSE='collect';UTC=datetime.timezone.utc
SAFE={'PATH':'/usr/local/bin:/usr/bin:/bin','LANG':'C.UTF-8','PYTHONNOUSERSITE':'1','PYTHONDONTWRITEBYTECODE':'1','TZ':'UTC'}
def canonical(o):return (json.dumps(o,sort_keys=True,separators=(',',':'),ensure_ascii=True,allow_nan=False)+'\n').encode('utf-8')
def sha(b):return hashlib.sha256(b).hexdigest()
def need(b):require(b,'contract_invalid')
def hexn(s,n):return type(s) is str and len(s)==n and re.fullmatch('[0-9a-f]+',s) is not None
def exact(x,fields):need(type(x) is dict and set(x)==set(fields))
def parse(raw,limit):
 need(type(raw) is bytes and 0<len(raw)<=limit)
 def pairs(rows):
  d={}
  for k,v in rows:need(k not in d);d[k]=v
  return d
 try:
  o=json.loads(raw.decode('utf-8','strict'),object_pairs_hook=pairs,parse_constant=lambda x:(_ for _ in ()).throw(Block('json_invalid')))
  need(canonical(o)==raw);return o
 except (UnicodeError,ValueError,TypeError,RecursionError):raise Block('json_invalid') from None
def utc(s):
 need(type(s) is str and re.fullmatch(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z',s) is not None)
 try:return datetime.datetime.fromisoformat(s[:-1]+'+00:00')
 except ValueError:raise Block('time_invalid') from None
def stamp(t):return t.astimezone(UTC).isoformat(timespec='microseconds').replace('+00:00','Z')
def now():return datetime.datetime.now(UTC)
def parse_request(raw,t):
 r=parse(raw,4096);exact(r,('schema','request_id','nonce','purpose','issued_at','expires_at','source'))
 need(r['schema']=='public-source-observation-request-v1' and hexn(r['request_id'],32) and hexn(r['nonce'],64) and r['purpose']==PURPOSE)
 a,b=utc(r['issued_at']),utc(r['expires_at']);need(a<=t<=b and 0<(b-a).total_seconds()<=1800)
 s=r['source'];exact(s,('alias','requested_url','allowed_final_urls','max_bytes'))
 need(s['alias']=='s03' and s['requested_url']==URL and s['allowed_final_urls']==[URL] and type(s['max_bytes']) is int and s['max_bytes']==CAP)
 return r
def observation_check(o,r,t):
 exact(o,('alias','requested_url','final_url','content_sha256','bytes','started_at','finished_at','http_status','transport','nonblank_utf8_trim'))
 need(o['alias']=='s03' and o['requested_url']==URL and o['final_url']==URL and hexn(o['content_sha256'],64) and type(o['bytes']) is int and 0<o['bytes']<=CAP and type(o['http_status']) is int and o['http_status']==200 and o['transport']=='https_pinned_ip_tls_hostname_identity_encoding' and o['nonblank_utf8_trim'] is True)
 a,b=utc(o['started_at']),utc(o['finished_at'])
 need(utc(r['issued_at'])<=a<=b<=min(utc(r['expires_at']),t) and 0<=(b-a).total_seconds()<=25)
 return o
def envelope(raw,identity,o,t):
 r=parse_request(raw,t);exact(identity,('workflow_ref','workflow_sha','source_sha','run_id','attempt','job_key'))
 need(identity['workflow_ref']==REPO+'/'+WF+'@'+REF and hexn(identity['workflow_sha'],40) and identity['source_sha']==identity['workflow_sha'] and type(identity['run_id']) is int and 0<identity['run_id']<=2**53-1 and type(identity['attempt']) is int and identity['attempt']==1 and identity['job_key']=='observe')
 observation_check(o,r,t)
 return {'schema':'public-source-observation-envelope-v1','scope':'public_only_no_project_binding','request_sha256':sha(raw),'purpose':PURPOSE,'nonce':r['nonce'],'transport_profile_version':PROFILE,'repository_id':REPO_ID,'owner_id':OWNER_ID,**identity,'observation':o,'authority':'none','gate_effect':'none'}
def nonblank(b,node=None):
 # Python exact equivalence separately proved against Node; test helper optional Node control.
 answer=body_nonblank(b)
 if node:
  x=subprocess.run([node,'-e',"let a=[];process.stdin.on('data',b=>a.push(b));process.stdin.on('end',()=>process.stdout.write(Buffer.concat(a).toString('utf8').trim().length?'1':'0'))"],input=b,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=5,check=True,env=SAFE)
  need(x.stdout in (b'0',b'1') and answer==(x.stdout==b'1'))
 return answer
def observe(*args):
 # Entry point intentionally denied; actual network is only a guarded child in runner_main.
 raise Block('unguarded_observe')
def main(argv):
 if argv or os.environ.get('GITHUB_ACTIONS')!='true':return 2
 from runner_main import run
 try:run();return 0
 except BaseException:print('public_typed_relay_blocked',file=sys.stderr);return 2
if __name__=='__main__':sys.exit(main(sys.argv[1:]))
