"""Raw Git exact one-use guard. No product/private tree or source request."""
import os,stat,subprocess,hashlib,datetime
from pathlib import Path
from typed_relay import *
FILES=frozenset({WF,'relay/typed_relay.py','relay/production_guard.py','relay/runner_main.py','relay/source_observe.py','relay/bounded.py','relay/verify_trim_equivalence.py','relay/trim-vectors.mjs','relay/seal.py'})
MANIFEST='relay/manifest.json';TRIGGER='relay/trigger.json'
def regular(path,limit):
 p=Path(path);a=p.lstat()
 key=lambda st:(st.st_dev,st.st_ino,st.st_mode,st.st_nlink,st.st_uid,st.st_size,st.st_mtime_ns,st.st_ctime_ns)
 need(stat.S_ISREG(a.st_mode) and a.st_nlink==1 and 0<a.st_size<=limit)
 fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
 with os.fdopen(fd,'rb') as f:
  need(key(os.fstat(f.fileno()))==key(a));b=f.read(limit+1)
  need(key(os.fstat(f.fileno()))==key(a) and key(p.lstat())==key(a))
 need(len(b)==a.st_size<=limit);return b
def git(*args):
 r=subprocess.run(['/usr/bin/git',*args],check=True,capture_output=True,timeout=10)
 need(len(r.stdout)<=131072 and len(r.stderr)<=65536);return r.stdout
def check_env(env):
 deny={'http_proxy','https_proxy','all_proxy','no_proxy','ftp_proxy','ssl_cert_file','ssl_cert_dir','openssl_conf','openssl_modules','curl_ca_bundle','requests_ca_bundle','git_ssl_cainfo','git_ssl_capath','git_ssl_no_verify','pythonhttpsverify','sslkeylogfile','node_extra_ca_certs','node_options','ld_preload','ld_library_path','pythonpath','pythonhome'}
 need(not any(k.lower() in deny and str(v).strip() for k,v in env.items()))
def identity(env,event):
 head=env.get('GITHUB_SHA');need(hexn(head,40))
 required={'GITHUB_REPOSITORY':REPO,'GITHUB_REPOSITORY_ID':str(REPO_ID),'GITHUB_REPOSITORY_OWNER_ID':str(OWNER_ID),'GITHUB_EVENT_NAME':'push','GITHUB_REF':REF,'GITHUB_RUN_ATTEMPT':'1','RUNNER_ENVIRONMENT':'github-hosted','RUNNER_OS':'Linux','RUNNER_ARCH':'X64','GITHUB_WORKFLOW_SHA':head,'GITHUB_WORKFLOW_REF':REPO+'/'+WF+'@'+REF,'GITHUB_JOB':'observe'}
 need(all(env.get(k)==v for k,v in required.items()))
 run=env.get('GITHUB_RUN_ID','');need(re.fullmatch('[1-9][0-9]{0,15}',run) is not None and int(run)<=2**53-1)
 r=event['repository'];need(type(r['id']) is int and r['id']==REPO_ID and type(r['owner']['id']) is int and r['owner']['id']==OWNER_ID and r['full_name']==REPO and r['private'] is False)
 need(event['created'] is True and event['deleted'] is False and event['before']=='0'*40 and event['after']==head and event['ref']==REF)
 return {'workflow_ref':required['GITHUB_WORKFLOW_REF'],'workflow_sha':head,'source_sha':head,'run_id':int(run),'attempt':1,'job_key':'observe'}
def trigger(raw,t):
 tr=parse(raw,8192);exact(tr,('schema','scope','parent','manifest_sha256','request'))
 need(tr['schema']=='public-s03-typed-envelope-trigger-v1' and tr['scope']=='single_public_typed_qualification_only' and hexn(tr['parent'],40) and hexn(tr['manifest_sha256'],64))
 parse_request(canonical(tr['request']),t);return tr
def verify(env,t=None):
 check_env(env);t=t or now()
 # Official event is not canonical JSON; strict duplicate-key parsing without printing raw.
 raw=regular(env['GITHUB_EVENT_PATH'],2*1024*1024)
 def pairs(xs):
  d={}
  for k,v in xs:need(k not in d);d[k]=v
  return d
 event=json.loads(raw.decode('utf-8','strict'),object_pairs_hook=pairs);ident=identity(env,event)
 need(git('rev-parse','HEAD').strip().decode()==ident['source_sha'] and git('status','--porcelain=v1','--untracked-files=all','--ignored')==b'')
 raw=regular(TRIGGER,8192);tr=trigger(raw,t);manraw=regular(MANIFEST,8192);need(sha(manraw)==tr['manifest_sha256']);man=parse(manraw,8192);exact(man,FILES);need(all(hexn(v,64) for v in man.values()))
 need(git('rev-list','--parents','-n','1','HEAD').decode().strip().split()==[ident['source_sha'],tr['parent']] and git('diff-tree','--no-commit-id','--name-status','--no-renames','-r',tr['parent'],'HEAD')==b'A\trelay/trigger.json\n')
 paths={}
 for row in git('ls-tree','-r','-z','--full-tree','HEAD').split(b'\0'):
  if not row:continue
  meta,name=row.split(b'\t',1);mode,kind,oid=meta.decode().split();name=name.decode();need(mode=='100644' and kind=='blob' and hexn(oid,40) and name not in paths);paths[name]=oid
 need(set(paths)==FILES|{MANIFEST,TRIGGER})
 for p,oid in paths.items():
  data=regular(p,131072);need(hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest()==oid)
  if p in man:need(sha(data)==man[p])
 return tr,ident,{'manifest_sha256':sha(manraw),'trigger_sha256':sha(raw)}
