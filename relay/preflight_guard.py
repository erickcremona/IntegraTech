"""Distinct public no-source-GET preflight; no receipts or product authority."""
import os,hashlib,re
from pathlib import Path
from contract import REPO,REPO_ID,OWNER_ID,Block,require,sha,sha1,hex64,parse,exact,utctime,stamp,now,canonical,check_proxy_env
from guard import regular
from bounded import run_bounded
BRANCH='dot/public-observation-preflight-diagnostic-once'
REF='refs/heads/'+BRANCH;WORKFLOW='.github/workflows/public-observation-preflight-diagnostic-once.yml'
SCHEMA='public-source-pre-network-diagnostic-trigger-v1'
MANIFEST='relay/manifest.json';TRIGGER='relay/trigger.json'
FILES=frozenset({WORKFLOW,'relay/contract.py','relay/guard.py','relay/source_observe.py','relay/qualify.py','relay/test_source_observe.py','relay/test_contract.py','relay/test_transport_regressions.py','relay/trim-vectors.mjs','relay/verify_trim_equivalence.py','relay/bounded.py','relay/test_bounded_preflight.py','relay/preflight_guard.py','relay/test_preflight_guard.py','relay/preflight.py','relay/test_no_source_preflight.py'})
SAFE={'PATH':'/usr/local/bin:/usr/bin:/bin','LANG':'C.UTF-8','PYTHONNOUSERSITE':'1','PYTHONDONTWRITEBYTECODE':'1','TZ':'UTC'}
def git(*a):
 result=run_bounded(['/usr/bin/git',*a],timeout=10,cap=65536,env=SAFE)
 require(result.returncode==0 and result.stderr==b'','git_failed')
 return result.stdout
def verify_event(env,event):
 require(env.get('GITHUB_REPOSITORY')==REPO and env.get('GITHUB_REPOSITORY_ID')==str(REPO_ID) and env.get('GITHUB_REPOSITORY_OWNER_ID')==str(OWNER_ID),'repo_identity')
 require(env.get('GITHUB_EVENT_NAME')=='push' and env.get('GITHUB_REF')==REF and env.get('GITHUB_RUN_ATTEMPT')=='1' and env.get('RUNNER_ENVIRONMENT')=='github-hosted','event_scope')
 head=env.get('GITHUB_SHA');require(sha1(head) and env.get('GITHUB_WORKFLOW_SHA')==head and env.get('GITHUB_WORKFLOW_REF')==REPO+'/'+WORKFLOW+'@'+REF,'workflow_pin')
 run=env.get('GITHUB_RUN_ID');require(isinstance(run,str) and re.fullmatch(r'[1-9][0-9]{0,19}',run) and env.get('GITHUB_JOB')=='preflight','run_scope')
 repo=event.get('repository',{});owner=repo.get('owner',{})
 require(type(repo.get('id')) is int and repo['id']==REPO_ID and type(owner.get('id')) is int and owner['id']==OWNER_ID and repo.get('full_name')==REPO and repo.get('private') is False,'event_repo')
 require(event.get('created') is True and event.get('deleted') is False and event.get('before')=='0'*40 and event.get('after')==head and event.get('ref')==REF,'one_use_push')
 return {'repository':REPO,'repository_id':REPO_ID,'owner_id':OWNER_ID,'ref':REF,'head_sha':head,'workflow_ref':env['GITHUB_WORKFLOW_REF'],'workflow_sha':head,'run_id':int(run),'attempt':1,'job_key':'preflight'}
def verify_trigger(o,t):
 exact(o,{'schema','scope','parent','manifest_sha256','nonce','issued_at','expires_at'})
 require(o['schema']==SCHEMA and o['scope']=='pre_network_diagnostic_only' and sha1(o['parent']) and hex64(o['manifest_sha256']) and hex64(o['nonce']),'trigger_scope')
 a,b=utctime(o['issued_at']),utctime(o['expires_at']);require(a<=t<=b and 0<(b-a).total_seconds()<=1800,'reservation_expired')
 return o
def check_tree(entries):
 require(set(entries)==FILES|{MANIFEST,TRIGGER},'git_tree_scope')
 for p,(mode,kind,oid) in entries.items():require(mode=='100644' and kind=='blob' and sha1(oid),'git_tree')
 return {p:v[2] for p,v in entries.items()}
def verify(env):
 check_proxy_env(env)
 event=parse(regular(env['GITHUB_EVENT_PATH'],2*1024*1024),2*1024*1024)
 meta=verify_event(env,event);require(git('rev-parse','HEAD').strip().decode()==meta['head_sha'],'head')
 require(git('status','--porcelain=v1','-z','--untracked-files=all','--ignored')==b'','checkout_not_clean')
 entries={}
 for raw in git('ls-tree','-r','-z','--full-tree','HEAD').split(b'\0'):
  if not raw:continue
  info,name=raw.split(b'\t',1);p=name.decode();require(p not in entries,'git_tree');entries[p]=tuple(info.decode().split())
 paths=check_tree(entries)
 # Working bytes must be exact Git blobs, before execution of any prereq suite.
 for p,oid in paths.items():
  b=regular(p,65536);require(hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()==oid,'checkout_byte_identity')
 raw=regular(TRIGGER,4096);tr=verify_trigger(parse(raw,4096),now());require(canonical(tr)==raw,'trigger_canonical')
 require(git('rev-list','--parents','-n','1','HEAD').decode().strip().split()==[meta['head_sha'],tr['parent']],'parent')
 require(git('diff-tree','--no-commit-id','--name-status','--no-renames','-r',tr['parent'],'HEAD')==b'A\trelay/trigger.json\n','diff_scope')
 mraw=regular(MANIFEST,8192);require(sha(mraw)==tr['manifest_sha256'],'manifest_pin')
 manifest=parse(mraw,8192);exact(manifest,FILES);require(canonical(manifest)==mraw,'manifest_canonical')
 require(all(hex64(v) and sha(regular(p,65536))==v for p,v in manifest.items()),'manifest_bytes')
 return tr,{**meta,'trigger_sha256':sha(raw),'manifest_sha256':sha(mraw),'nonce':tr['nonce']}
