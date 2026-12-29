"""Single fixed public source diagnostic. No research authority or receipts."""
import sys,os,time,json,datetime
from pathlib import Path
from preflight_guard import verify,SAFE
from bounded import run_bounded,BoundedFailure
from contract import Block,require,parse,exact,canonical,check_receipt,utctime,now,stamp
from source_observe import CHILD_DIAGNOSTIC_REASONS
STAGES=('guard','reserve','observe')
CLOSED={'unqualified_proxy_or_tls_policy','repo_identity','event_scope','workflow_pin','run_scope','event_repo','one_use_push','git_tree_scope','git_tree','checkout_byte_identity','checkout_not_clean','trigger_scope','reservation_expired','trigger_canonical','parent','diff_scope','manifest_pin','manifest_canonical','manifest_bytes','head','git_failed','output_bound','deadline','process_failed','cleanup_unconfirmed','child_invalid','receipt_invalid','shape','duplicate_key','json_bound','json_invalid','nonfinite'}
def reason(e):
 return e.args[0] if isinstance(e,(Block,BoundedFailure)) and len(e.args)==1 and type(e.args[0]) is str and e.args[0] in CLOSED else 'stage_failed'
def emit(stage,outcome,why=None):
 require(stage in STAGES and outcome in ('started','passed','blocked'),'shape')
 d={'schema':'public_source_s03alt_diagnostic_event_v1','stage':stage,'outcome':outcome}
 if why is not None:
  require(outcome=='blocked' and why in CLOSED|CHILD_DIAGNOSTIC_REASONS|{'stage_failed'},'shape');d['reason']=why
 print(json.dumps(d,separators=(',',':')),flush=True)
def child_result(r):
 if r.returncode==0:
  require(not r.stderr,'child_invalid')
  value=parse(r.stdout,4096);check_receipt(value,'s03alt')
  return ('observed',value,None,None)
 require(r.returncode==2 and not r.stdout,'child_invalid')
 value=parse(r.stderr,4096);exact(value,{'schema','reason','http_status'})
 why=value['reason'];status=value['http_status']
 require(value['schema']=='public_source_child_diagnostic_v1' and type(why) is str and why in CHILD_DIAGNOSTIC_REASONS,'child_invalid')
 require((why=='http_not_200' and type(status) is int and 100<=status<=599 and status!=200) or (why!='http_not_200' and status is None),'child_invalid')
 return ('blocked',None,why,status)
def run_source():
 res=run_bounded(['/usr/bin/python3','-I','-B','relay/source_observe.py','s03alt'],timeout=25,cap=4096,env=SAFE)
 return child_result(res)
def observe_reserved(tr):
 start=now();issue,end=utctime(tr['issued_at']),utctime(tr['expires_at'])
 require(issue<=start and start+datetime.timedelta(seconds=25)<=end,'reservation_expired')
 value=run_source();finish=now()
 require(start<=finish<=end,'reservation_expired')
 return (*value,stamp(start),stamp(finish))
def run_main():
 meta=None;owned=None;phase='guard';why=None;observation=None;http_status=None;status='blocked';passed=[];elapsed=None;started=None;begin_utc=None;end_utc=None
 try:
  emit(phase,'started');tr,meta=verify(os.environ);emit(phase,'passed');passed.append(phase)
  phase='reserve';emit(phase,'started');owned=Path(os.environ['RUNNER_TEMP']).resolve(strict=True)/'public-s03-alt-source-diagnostic-once';owned.mkdir(mode=0o700,exist_ok=False);emit(phase,'passed');passed.append(phase)
  phase='observe';emit(phase,'started');started=time.monotonic();status,observation,why,http_status,begin_utc,end_utc=observe_reserved(tr);elapsed=round((time.monotonic()-started)*1000)
  if status=='observed':emit(phase,'passed');passed.append(phase)
  else:emit(phase,'blocked',why)
 except BaseException as e:
  status='blocked';observation=None;http_status=None;why=reason(e);emit(phase,'blocked',why)
  if started is not None:elapsed=round((time.monotonic()-started)*1000)
 if meta is not None and owned is not None:
  report={'schema':'public_source_s03alt_diagnostic_result_v1','scope':'single_public_alternate_diagnostic_only',**meta,'source_id':'s03alt','outcome':status,'terminal_stage':phase,'reason':why,'http_status':http_status,'elapsed_ms':elapsed,'source_started_at':begin_utc,'source_finished_at':end_utc,'passed_stages':passed,'observation':observation,'source_body_persisted':False,'authority':'none','gate_effect':'none','business_authorized':False,'retry_allowed':False}
  try:
   b=canonical(report);require(len(b)<=4096,'json_bound')
   with (owned/'report.json').open('xb') as f:f.write(b)
   print(b.decode('ascii').rstrip('\n'),flush=True)
  except BaseException:print('public_s03alt_report_blocked',file=sys.stderr,flush=True);return 2
 return 0 if status=='observed' else 2
if __name__=='__main__':sys.exit(run_main())
