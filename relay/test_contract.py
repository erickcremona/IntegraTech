import unittest,datetime,copy,json
from contract import *
from guard import verify_event
from qualify import collect
T=datetime.datetime(2026,1,1,tzinfo=UTC)
A='a'*40;B='b'*40
def tr():return {'schema':'public-source-transport-test-trigger-v1','reservation':'public-source-transport-proof-once','parent':A,'manifest_sha256':'a'*64,'source':{'id':'public-guide','url':URL,'allowed_final_urls':[URL],'max_bytes':CAP},'collect_nonce':'1'*64,'revalidation_nonce':'2'*64,'issued_at':stamp(T),'expires_at':stamp(T+datetime.timedelta(minutes=10))}
def e():return {'GITHUB_REPOSITORY':REPO,'GITHUB_REPOSITORY_ID':str(REPO_ID),'GITHUB_REPOSITORY_OWNER_ID':str(OWNER_ID),'GITHUB_EVENT_NAME':'push','GITHUB_REF':REF,'GITHUB_RUN_ATTEMPT':'1','RUNNER_ENVIRONMENT':'github-hosted','GITHUB_SHA':B,'GITHUB_WORKFLOW_SHA':B,'GITHUB_WORKFLOW_REF':REPO+'/'+WORKFLOW+'@'+REF,'GITHUB_RUN_ID':'123','GITHUB_JOB':'qualification'}
def event():return {'repository':{'id':REPO_ID,'owner':{'id':OWNER_ID},'full_name':REPO,'private':False},'created':True,'deleted':False,'before':'0'*40,'after':B,'ref':REF}
def receipt():return {'source_id':'public-guide','requested_url':URL,'final_url':URL,'content_sha256':'a'*64,'bytes':100,'transport':'https_pinned_ip_tls_hostname_identity_encoding','http_status':200}
class Test(unittest.TestCase):
 def test_closed_json_duplicate(self):
  for b in [b'{"x":1,"x":2}',b'{"x":NaN}',b'',b'\xff']:
   with self.assertRaises(Block):parse(b)
 def test_trigger_identity_expiry(self):
  self.assertEqual(trigger(tr(),T),tr())
  for k,v in [('reservation','other'),('source',{'id':'private'}),('collect_nonce','2'*64),('manifest_sha256','bad'),('expires_at',stamp(T-datetime.timedelta(seconds=1))),('extra','not allowed')]:
   v1=tr();v1[k]=v
   with self.subTest(k=k),self.assertRaises(Block):trigger(v1,T)
 def test_event_no_other_repo_ref_rerun(self):
  self.assertEqual(verify_event(e(),event())['head_sha'],B)
  for k,v in [('GITHUB_REPOSITORY_ID','1'),('GITHUB_REPOSITORY_OWNER_ID','1'),('GITHUB_REF','refs/heads/main'),('GITHUB_RUN_ATTEMPT','2'),('GITHUB_WORKFLOW_SHA',A),('GITHUB_JOB','other'),('RUNNER_ENVIRONMENT','self-hosted')]:
   x=e();x[k]=v
   with self.subTest(k=k),self.assertRaises(Block):verify_event(x,event())
  for k,v in [('created',False),('before',A),('ref','other'),('after',A),('repository',{'id':REPO_ID,'owner':{'id':OWNER_ID},'full_name':REPO,'private':True})]:
   x=event();x[k]=v
   with self.subTest(k=k),self.assertRaises(Block):verify_event(e(),x)
 def test_proxy_inherited_denied(self):
  for k in ['HTTPS_PROXY','No_Proxy','SSL_CERT_FILE','REQUESTS_CA_BUNDLE','LD_PRELOAD','PYTHONPATH','SSLKEYLOGFILE']:
   with self.subTest(k=k),self.assertRaises(Block):check_proxy_env({k:'configured'})
  check_proxy_env({'PATH':'/usr/bin','HTTPS_PROXY':''})
 def test_two_distinct_observations_no_private_content(self):
  times=iter(T+datetime.timedelta(seconds=i) for i in range(1,5));calls=[]
  def obs():calls.append(1);return receipt()
  meta=verify_event(e(),event());o=collect(tr(),meta,obs,lambda:next(times))
  self.assertEqual(len(calls),2);self.assertEqual([x['purpose'] for x in o['observations']],['collect','revalidate']);self.assertEqual([x['nonce'] for x in o['observations']],['1'*64,'2'*64]);self.assertEqual(o['observation_sha256'],[sha(canonical(x)) for x in o['observations']]);self.assertFalse(o['approval']);self.assertFalse(o['execution_authorized']);self.assertEqual(o['gate_effect'],'none')
 def test_changed_response_stops(self):
  for key,value in [('content_sha256','b'*64),('bytes',101),('requested_url','https://unknown.invalid'),('extra','private data')]:
   a,b=receipt(),receipt();b[key]=value;items=iter([a,b]);times=iter(T+datetime.timedelta(seconds=i) for i in range(1,5))
   with self.subTest(key=key),self.assertRaises(Block):collect(tr(),verify_event(e(),event()),lambda:next(items),lambda:next(times))
 def test_first_observation_failure_no_second(self):
  calls=[]
  def broken():calls.append(1);raise Block('blocked')
  with self.assertRaises(Block):collect(tr(),verify_event(e(),event()),broken,lambda:T)
  self.assertEqual(len(calls),1)
 def test_nonce_and_order(self):
  a=make_observation(receipt(),'collect','1'*64,T,T+datetime.timedelta(seconds=1))
  b=make_observation(receipt(),'revalidate','2'*64,T+datetime.timedelta(seconds=2),T+datetime.timedelta(seconds=3))
  check_pair(a,b,tr())
  for k,v in [('nonce','1'*64),('started_at',stamp(T)),('finished_at',stamp(T-datetime.timedelta(seconds=1))),('private','x')]:
   x=copy.deepcopy(b);x[k]=v
   with self.subTest(k=k),self.assertRaises(Block):check_pair(a,x,tr())
if __name__=='__main__':unittest.main()
