"""Pre-network diagnostic only. Never calls collect, child_observation or observe."""
import os,sys,json,hashlib,re,shutil,stat
from pathlib import Path
from preflight_guard import verify,SAFE
from bounded import run_bounded,BoundedFailure
from contract import Block,require,parse,canonical
VECTOR={'count':1186048,'sha256':'25308e3b570821c3eb91bf00e0ec86795c357697ff09ca09818050148da28c8e'}
EVENT='public_source_preflight_event_v1'
STAGES=('guard','reserve','offline_tests','trim_oracle')
CLOSED={'unqualified_proxy_or_tls_policy','repo_identity','event_scope','workflow_pin','run_scope','event_repo','one_use_push','git_tree_scope','git_tree','checkout_byte_identity','checkout_not_clean','trigger_scope','reservation_expired','trigger_canonical','parent','diff_scope','manifest_pin','manifest_canonical','manifest_bytes','head','git_failed','output_bound','deadline','process_failed','cleanup_unconfirmed','tests_blocked','runner_node_scope','runner_node_version','runner_node_bound','trim_oracle'}
def reason(e):
 if isinstance(e,(Block,BoundedFailure)) and len(e.args)==1 and type(e.args[0]) is str and e.args[0] in CLOSED:return e.args[0]
 return 'stage_failed'
def emit(stage,outcome,why=None):
 require(stage in STAGES and outcome in ('started','passed','blocked'),'event_shape')
 d={'schema':EVENT,'stage':stage,'outcome':outcome}
 if why is not None:require(outcome=='blocked' and why in CLOSED|{'stage_failed'},'event_shape');d['reason']=why
 print(json.dumps(d,separators=(',',':')),flush=True)
def reserve():
 root=Path(os.environ['RUNNER_TEMP']).resolve(strict=True)
 owned=root/'public-observation-preflight-diagnostic-once';owned.mkdir(mode=0o700,exist_ok=False)
 return owned
def offline_tests():
 # Actual remote qualification runs only the original three exact prereq
 # modules; additional subprocess tests are local fixture evidence only.
 cmd="import sys,unittest;sys.path.insert(0,'relay');names=['test_source_observe','test_contract','test_transport_regressions'];suite=unittest.defaultTestLoader.loadTestsFromNames(names);r=unittest.TextTestRunner(verbosity=1).run(suite);sys.exit(0 if r.wasSuccessful() and r.testsRun==13 else 2)"
 r=run_bounded(['/usr/bin/python3','-I','-B','-c',cmd],timeout=45,cap=65536,env=SAFE)
 require(r.returncode==0,'tests_blocked')
def trim_oracle():
 node=Path(shutil.which('node') or '/nonexistent').resolve(strict=True)
 require(node in (Path('/usr/bin/node'),Path('/usr/local/bin/node')) or node.is_relative_to(Path('/opt/hostedtoolcache/node')),'runner_node_scope')
 ver=run_bounded([str(node),'--version'],timeout=5,cap=256,env=SAFE)
 version=ver.stdout.decode().strip();require(ver.returncode==0 and not ver.stderr and re.fullmatch(r'v(?:22|24)\.\d+\.\d+',version) is not None,'runner_node_version')
 a=node.stat();require(stat.S_ISREG(a.st_mode) and 0<a.st_size<=200*1024*1024,'runner_node_bound')
 with node.open('rb') as f:binary=hashlib.file_digest(f,'sha256').hexdigest();b=os.fstat(f.fileno())
 require((a.st_dev,a.st_ino,a.st_size,a.st_mtime_ns)==(b.st_dev,b.st_ino,b.st_size,b.st_mtime_ns),'runner_node_bound')
 value=verify_vectors(str(node))
 return {**value,'node_version':version,'node_binary_sha256':binary}
def verify_vectors(node):
 # No nested subprocess or new session under a supervised child.
 py=run_bounded(['/usr/bin/python3','-I','-B','relay/verify_trim_equivalence.py'],timeout=20,cap=4096,env=SAFE)
 require(py.returncode==0 and not py.stderr and parse(py.stdout,4096)==VECTOR,'trim_oracle')
 js=run_bounded([node,'relay/trim-vectors.mjs'],timeout=20,cap=4096,env=SAFE)
 require(js.returncode==0 and not js.stderr and parse(js.stdout,4096)==VECTOR,'trim_oracle')
 return VECTOR
def write_report(owned,report):
 body=canonical(report);require(len(body)<=4096,'report_bound')
 with (owned/'report.json').open('xb') as f:f.write(body)
 # Closed aggregate report in official job log; no artifact/cache storage.
 print(body.decode('ascii').rstrip('\n'),flush=True)
def run_main():
 meta=None;owned=None;terminal='guard';status='blocked';why=None;trim=None;passed=[]
 try:
  emit(terminal,'started');_,meta=verify(os.environ);emit(terminal,'passed');passed.append(terminal)
  terminal='reserve';emit(terminal,'started');owned=reserve();emit(terminal,'passed');passed.append(terminal)
  terminal='offline_tests';emit(terminal,'started');offline_tests();emit(terminal,'passed');passed.append(terminal)
  terminal='trim_oracle';emit(terminal,'started');trim=trim_oracle();emit(terminal,'passed');passed.append(terminal);status='preflight_passed'
 except BaseException as e:
  why=reason(e);emit(terminal,'blocked',why)
 if meta is not None and owned is not None:
  report={'schema':'public_source_pre_network_diagnostic_result_v1','scope':'pre_network_diagnostic_only',**meta,'outcome':status,'terminal_stage':terminal,'reason':why,'passed_stages':passed,'trim_oracle':trim,'source_collection_invoked':False,'authority':'none','gate_effect':'none','business_authorized':False,'retry_allowed':False}
  try:write_report(owned,report)
  except BaseException:print('public_source_preflight_report_blocked',file=sys.stderr,flush=True);return 2
 return 0 if status=='preflight_passed' else 2
if __name__=='__main__':sys.exit(run_main())
