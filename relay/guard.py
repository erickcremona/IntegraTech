"""One-use public repository and byte-exact checkout guard. No source GET."""
import os,subprocess,stat,json
from pathlib import Path
from contract import *
def regular(path,limit):
 p=Path(path);a=p.lstat()
 def key(st):return (st.st_dev,st.st_ino,st.st_mode,st.st_nlink,st.st_uid,st.st_size,st.st_mtime_ns,st.st_ctime_ns)
 require(stat.S_ISREG(a.st_mode) and a.st_nlink==1 and 0<a.st_size<=limit,'file_invalid')
 fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
 with os.fdopen(fd,'rb') as f:
  require(key(os.fstat(f.fileno()))==key(a),'file_identity')
  b=f.read(limit+1)
  require(key(os.fstat(f.fileno()))==key(a) and key(p.lstat())==key(a),'file_identity')
 require(len(b)==a.st_size<=limit,'file_bound');return b
def git(*args):
 r=subprocess.run(['/usr/bin/git',*args],check=True,capture_output=True,timeout=10)
 require(len(r.stdout)<=65536 and len(r.stderr)<=65536,'git_bound');return r.stdout
def verify_event(env,event):
 require(env.get('GITHUB_REPOSITORY')==REPO and env.get('GITHUB_REPOSITORY_ID')==str(REPO_ID) and env.get('GITHUB_REPOSITORY_OWNER_ID')==str(OWNER_ID),'repo_identity')
 require(env.get('GITHUB_EVENT_NAME')=='push' and env.get('GITHUB_REF')==REF and env.get('GITHUB_RUN_ATTEMPT')=='1' and env.get('RUNNER_ENVIRONMENT')=='github-hosted','event_scope')
 head=env.get('GITHUB_SHA');require(sha1(head) and env.get('GITHUB_WORKFLOW_SHA')==head and env.get('GITHUB_WORKFLOW_REF')==REPO+'/'+WORKFLOW+'@'+REF,'workflow_pin')
 require(isinstance(env.get('GITHUB_RUN_ID'),str) and env['GITHUB_RUN_ID'].isdigit() and 0<int(env['GITHUB_RUN_ID']) and env.get('GITHUB_JOB')=='qualification','run_scope')
 repo=event.get('repository',{});owner=repo.get('owner',{})
 require(type(repo.get('id')) is int and repo['id']==REPO_ID and type(owner.get('id')) is int and owner['id']==OWNER_ID and repo.get('full_name')==REPO and repo.get('private') is False,'event_repo')
 require(event.get('created') is True and event.get('deleted') is False and event.get('before')=='0'*40 and event.get('after')==head and event.get('ref')==REF,'one_use_push')
 return {'repository':REPO,'repository_id':REPO_ID,'owner_id':OWNER_ID,'ref':REF,'head_sha':head,'workflow_ref':env['GITHUB_WORKFLOW_REF'],'workflow_sha':head,'run_id':int(env['GITHUB_RUN_ID']),'attempt':1,'job_key':'qualification','hosted_runner':True}
def verify(env):
 check_proxy_env(env)
 event=parse(regular(env['GITHUB_EVENT_PATH'],2*1024*1024),2*1024*1024)
 meta=verify_event(env,event)
 require(git('rev-parse','HEAD').strip().decode()==meta['head_sha'],'head')
 raw_trigger=regular(TRIGGER,4096);tr=trigger(parse(raw_trigger,4096),now());require(canonical(tr)==raw_trigger,'trigger_canonical')
 parents=git('rev-list','--parents','-n','1','HEAD').decode().strip().split()
 require(parents==[meta['head_sha'],tr['parent']],'parent')
 require(git('diff-tree','--no-commit-id','--name-status','--no-renames','-r',tr['parent'],'HEAD')==b'A\trelay/trigger.json\n','diff_scope')
 raw_manifest=regular(MANIFEST,8192);require(sha(raw_manifest)==tr['manifest_sha256'],'manifest_pin')
 manifest=parse(raw_manifest,8192);exact(manifest,FILES);require(canonical(manifest)==raw_manifest,'manifest_canonical')
 require(all(hex64(h) for h in manifest.values()),'manifest_shape')
 entries=git('ls-tree','-r','-z','--full-tree','HEAD').split(b'\0')
 paths={}
 for line in entries:
  if not line:continue
  info,name=line.split(b'\t',1);mode,kind,oid=info.decode().split()
  name=name.decode();require(mode=='100644' and kind=='blob' and name not in paths and sha1(oid),'git_tree')
  paths[name]=oid
 require(set(paths)==FILES|{TRIGGER,MANIFEST},'git_tree_scope')
 for name in paths:
  b=regular(name,131072);git_expected=hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
  require(git_expected==paths[name],'checkout_byte_identity')
  if name in manifest:require(sha(b)==manifest[name],'manifest_bytes')
 return tr,{'trigger_sha256':sha(raw_trigger),'relay_manifest_sha256':sha(raw_manifest),**meta}
