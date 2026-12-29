"""One attempt per nine remaining fixed public URLs, diagnostic-only; no authority."""
import sys,os,time,json,datetime
from pathlib import Path
from preflight_guard import verify,SAFE
from bounded import run_bounded,BoundedFailure
from contract import Block,require,parse,exact,canonical,hex64,utctime,now,stamp
from source_observe import CHILD_DIAGNOSTIC_REASONS,SOURCES,PDF_ALIASES,CAP
CLOSED={'unqualified_proxy_or_tls_policy','repo_identity','event_scope','workflow_pin','run_scope','event_repo','one_use_push','git_tree_scope','git_tree','checkout_byte_identity','checkout_not_clean','trigger_scope','reservation_expired','trigger_canonical','parent','diff_scope','manifest_pin','manifest_canonical','manifest_bytes','head','git_failed','output_bound','deadline','process_failed','cleanup_unconfirmed','child_invalid','receipt_invalid','shape','duplicate_key','json_bound','json_invalid','nonfinite'}
def reason(e):
 return e.args[0] if isinstance(e,(Block,BoundedFailure)) and len(e.args)==1 and type(e.args[0]) is str and e.args[0] in CLOSED else 'stage_failed'
def child_result(r,alias):
 require(alias in SOURCES,'child_invalid')
 if r.returncode==0:
  require(not r.stderr,'child_invalid')
  value=parse(r.stdout,4096)
  exact(value,{'source_id','requested_url','final_url','content_sha256','bytes','transport','http_status','nonblank_utf8_trim','content_kind'})
  require(value['source_id']==alias and value['requested_url']==SOURCES[alias] and value['final_url']==SOURCES[alias] and hex64(value['content_sha256']) and type(value['bytes']) is int and 0<value['bytes']<=CAP and value['transport']=='https_pinned_ip_tls_hostname_identity_encoding' and type(value['http_status']) is int and value['http_status']==200,'child_invalid')
  require((alias in PDF_ALIASES and value['content_kind']=='pdf_envelope' and value['nonblank_utf8_trim'] is None) or (alias not in PDF_ALIASES and value['content_kind']=='utf8_nonblank' and value['nonblank_utf8_trim'] is True),'child_invalid')
  return ('observed',value,None,None)
 require(r.returncode==2 and not r.stdout,'child_invalid')
 value=parse(r.stderr,4096);exact(value,{'schema','reason','http_status'})
 why=value['reason'];status=value['http_status']
 require(value['schema']=='public_source_child_diagnostic_v1' and type(why) is str and why in CHILD_DIAGNOSTIC_REASONS and why!='source_child_failed','child_invalid')
 require((why=='http_not_200' and type(status) is int and 100<=status<=599 and status!=200) or (why!='http_not_200' and status is None),'child_invalid')
 return ('blocked',None,why,status)
def run_source(alias):
 require(alias in SOURCES,'child_invalid')
 res=run_bounded(['/usr/bin/python3','-I','-B','relay/source_observe.py',alias],timeout=25,cap=4096,env=SAFE)
 return child_result(res,alias)
def observe_reserved(tr,alias):
 start=now();issue,end=utctime(tr['issued_at']),utctime(tr['expires_at'])
 require(issue<=start and start+datetime.timedelta(seconds=25)<=end,'reservation_expired')
 value=run_source(alias);finish=now()
 require(start<=finish<=end,'reservation_expired')
 return (*value,stamp(start),stamp(finish))
def log(v):
 b=canonical(v);require(len(b)<=4096,'json_bound');print(b.decode('ascii').rstrip('\n'),flush=True)
def run_main():
 meta=None;owned=None;outcomes={};terminal='guard';why=None
 try:
  log({'schema':'public_remaining_9_stage_v1','stage':'guard','outcome':'started'});tr,meta=verify(os.environ);log({'schema':'public_remaining_9_stage_v1','stage':'guard','outcome':'passed'})
  terminal='reserve';owned=Path(os.environ['RUNNER_TEMP']).resolve(strict=True)/'public-remaining-9-source-diagnostic-once';owned.mkdir(mode=0o700,exist_ok=False)
  log({'schema':'public_remaining_9_stage_v1','stage':'reserve','outcome':'passed'})
  terminal='observe'
  # The alias set is frozen, no dynamic inputs, exactly one child per alias.
  for alias in SOURCES:
   log({'schema':'public_remaining_9_stage_v1','stage':'observe','source_id':alias,'outcome':'started'})
   tick=time.monotonic()
   status,obs,blocked,http_status,start,end=observe_reserved(tr,alias)
   report={'schema':'public_remaining_9_source_result_v1','scope':'remaining_9_public_source_diagnostic_only',**meta,'source_id':alias,'outcome':status,'reason':blocked,'http_status':http_status,'elapsed_ms':round((time.monotonic()-tick)*1000),'source_started_at':start,'source_finished_at':end,'observation':obs,'source_body_persisted':False,'authority':'none','gate_effect':'none','retry_allowed':False}
   log(report);outcomes[alias]=status
 except BaseException as e:
  why=reason(e);log({'schema':'public_remaining_9_stage_v1','stage':terminal,'outcome':'blocked','reason':why})
 if meta is not None and owned is not None:
  log({'schema':'public_remaining_9_diagnostic_summary_v1','scope':'remaining_9_public_source_diagnostic_only',**meta,'outcomes':outcomes,'not_observed':[a for a in SOURCES if a not in outcomes],'terminal_reason':why,'source_body_persisted':False,'authority':'none','gate_effect':'none','business_authorized':False,'retry_allowed':False})
 return 0 if len(outcomes)==len(SOURCES) and all(x=='observed' for x in outcomes.values()) and why is None else 2
if __name__=='__main__':sys.exit(run_main())
