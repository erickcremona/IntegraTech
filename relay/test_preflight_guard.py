import unittest,datetime
try: import preflight_guard as g
except ImportError:g=None
class Scope(unittest.TestCase):
 def setUp(self):
  self.assertIsNotNone(g,'new guard missing')
  self.t=datetime.datetime(2026,12,29,4,5,tzinfo=datetime.timezone.utc)
  self.head='a'*40;self.parent='b'*40
  self.env={'GITHUB_REPOSITORY':g.REPO,'GITHUB_REPOSITORY_ID':str(g.REPO_ID),'GITHUB_REPOSITORY_OWNER_ID':str(g.OWNER_ID),'GITHUB_EVENT_NAME':'push','GITHUB_REF':g.REF,'GITHUB_RUN_ATTEMPT':'1','RUNNER_ENVIRONMENT':'github-hosted','GITHUB_SHA':self.head,'GITHUB_WORKFLOW_SHA':self.head,'GITHUB_WORKFLOW_REF':g.REPO+'/'+g.WORKFLOW+'@'+g.REF,'GITHUB_RUN_ID':'456','GITHUB_JOB':'preflight'}
  self.event={'repository':{'id':g.REPO_ID,'owner':{'id':g.OWNER_ID},'full_name':g.REPO,'private':False},'created':True,'deleted':False,'before':'0'*40,'after':self.head,'ref':g.REF}
  self.trigger={'schema':g.SCHEMA,'scope':'pre_network_diagnostic_only','parent':self.parent,'manifest_sha256':'c'*64,'nonce':'d'*64,'issued_at':g.stamp(self.t-datetime.timedelta(seconds=1)),'expires_at':g.stamp(self.t+datetime.timedelta(minutes=20))}
 def test_exact_public_scope(self):
  self.assertEqual(g.verify_event(self.env,self.event)['run_id'],456)
  self.assertEqual(g.verify_trigger(self.trigger,self.t),self.trigger)
 def test_wrong_host_job_ref_and_attempt_block(self):
  for k,v in [('RUNNER_ENVIRONMENT','self-hosted'),('GITHUB_JOB','qualification'),('GITHUB_REF','refs/heads/dot/public-source-remaining-proof-once'),('GITHUB_RUN_ATTEMPT','2'),('GITHUB_RUN_ID','0')]:
   with self.subTest(k=k),self.assertRaises(g.Block):g.verify_event({**self.env,k:v},self.event)
 def test_private_not_created_and_deleted_block(self):
  for e in [{**self.event,'created':False},{**self.event,'deleted':True},{**self.event,'repository':{**self.event['repository'],'private':True}}]:
   with self.assertRaises(g.Block):g.verify_event(self.env,e)
 def test_trigger_cannot_enable_source_observation_or_add_url(self):
  for o in [{**self.trigger,'scope':'qualification'},{**self.trigger,'url':'https://example.org'},{**self.trigger,'schema':'public-source-remaining-qualification-trigger-v1'},{**self.trigger,'nonce':'D'*64},{**self.trigger,'expires_at':g.stamp(self.t-datetime.timedelta(seconds=.5))}]:
   with self.assertRaises(g.Block):g.verify_trigger(o,self.t)
 def test_tree_exact_allowlist_and_mode(self):
  entries={p:('100644','blob','a'*40) for p in g.FILES|{g.MANIFEST,g.TRIGGER}}
  self.assertEqual(set(g.check_tree(entries)),set(entries))
  for altered in [{**entries,'private.txt':('100644','blob','b'*40)},{**entries,'relay/preflight.py':('120000','blob','a'*40)}]:
   with self.assertRaises(g.Block):g.check_tree(altered)
