import copy,unittest,datetime
from contract import *
from qualify import collect,VECTOR
class Contract(unittest.TestCase):
 def setUp(self):
  self.t=datetime.datetime(2026,12,29,1,40,tzinfo=UTC)
  self.tr={'schema':'public-source-allowlist-qualification-trigger-v1','reservation':'public-source-allowlist-proof-once','parent':'a'*40,'manifest_sha256':'b'*64,'sources':[{'alias':a,'url':u,'allowed_final_urls':[u],'max_bytes':CAP,'nonce':str(j+1)*64} for j,(a,u) in enumerate(SOURCES.items())],'issued_at':stamp(self.t),'expires_at':stamp(self.t+datetime.timedelta(minutes=20))}
 def receipt(self,a):return {'source_id':a,'requested_url':SOURCES[a],'final_url':SOURCES[a],'content_sha256':'c'*64,'bytes':42,'transport':'https_pinned_ip_tls_hostname_identity_encoding','http_status':200,'nonblank_utf8_trim':True}
 def test_trigger_and_nonce_scope(self):
  trigger(self.tr,self.t)
  for edit in (lambda x:x['sources'].reverse(),lambda x:x['sources'][1].update(nonce='1'*64),lambda x:x['sources'][0].update(url='https://example.org'),lambda x:x['sources'][0].update(allowed_final_urls=['https://example.org']),lambda x:x['sources'].append(x['sources'][0]),lambda x:x.update(secret='fictional'),lambda x:x.update(expires_at=stamp(self.t+datetime.timedelta(minutes=31)))):
   c=copy.deepcopy(self.tr);edit(c)
   with self.assertRaises(Block):trigger(c,self.t)
 def test_receipt_invalid(self):
  for k,v in [('nonblank_utf8_trim',False),('nonblank_utf8_trim',1),('final_url',SOURCES['s02']),('http_status',302),('bytes',CAP+1),('source_id','s02'),('transport','proxy')]:
   r=self.receipt('s01');r[k]=v
   with self.assertRaises(Block):check_receipt(r,'s01')
 def test_collect_two_distinct_observations(self):
  seen=[]
  def obs(a):seen.append(a);return self.receipt(a)
  t=self.t;steps=iter([t,t+datetime.timedelta(seconds=1),t+datetime.timedelta(seconds=2),t+datetime.timedelta(seconds=3)])
  v=collect(self.tr,{},VECTOR,obs,lambda:next(steps));self.assertEqual(seen,['s01','s02']);self.assertEqual(v['authority'],'none');self.assertFalse(v['business_authorized']);self.assertEqual(len(v['observations']),2)
  for edit in (lambda x:x[1].update(nonce=x[0]['nonce']),lambda x:x[1].update(started_at=x[0]['started_at']),lambda x:x[0].update(final_url=SOURCES['s02'])):
   bad=copy.deepcopy(v['observations']);edit(bad)
   with self.assertRaises(Block):check_observations(bad,self.tr)
 def test_proxy_and_duplicate(self):
  for env in ({'HTTPS_PROXY':'x'},{'NODE_OPTIONS':'x'},{'SSL_CERT_FILE':'x'}):
   with self.assertRaises(Block):check_proxy_env(env)
  with self.assertRaises(Block):parse(b'{"a":1,"a":2}')
