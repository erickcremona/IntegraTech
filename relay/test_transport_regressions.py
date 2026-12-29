import unittest,socket,hashlib,time
from unittest.mock import patch
import source_observe as s
def row(ip,af=socket.AF_INET):
 return (af,socket.SOCK_STREAM,socket.IPPROTO_TCP,'',(ip,443) if af==socket.AF_INET else (ip,443,0,0))
class Headers:
 def __init__(self,vals):self.vals=vals
 def get_all(self,k,d):return self.vals.get(k,d)
class Response:
 def __init__(self,body=b'fictional public body',status=200,headers=None):self.body=body;self.status=status;self.headers=Headers(headers or {})
 def read(self,n):b,self.body=self.body[:n],self.body[n:];return b
class Conn:
 def __init__(self,r):self.r=r;self.requests=[];self.closed=False
 def request(self,*args,**kw):self.requests.append((args,kw))
 def getresponse(self):return self.r
 def close(self):self.closed=True
class Test(unittest.TestCase):
 def test_ip_denies_all_private_and_special(self):
  for x in ['127.0.0.1','10.0.0.1','172.16.0.1','192.168.1.1','100.64.0.1','169.254.169.254','0.0.0.0','224.0.0.1','240.0.0.1','::1','fe80::1','::ffff:8.8.8.8','2002:808:808::1','2001:0000:4136:e378:8000:63bf:3fff:fdd2','64:ff9b::808:808','64:ff9b:1::808:808','fe80::1%eth0']:
   with self.subTest(x=x):self.assertFalse(s.public_ip(x))
  self.assertTrue(s.public_ip('8.8.8.8'));self.assertTrue(s.public_ip('2606:4700:4700::1111'))
 def test_resolve_all_validate_select_one_ipv4(self):
  for bad in [[],[row('127.0.0.1')],[row('8.8.8.8'),row('10.0.0.1')],[row('2606:4700:4700::1111',socket.AF_INET6)]]:
   with self.assertRaises(s.Block):s.resolve_pin(bad)
  self.assertEqual(s.resolve_pin([row('9.9.9.9'),row('8.8.8.8'),row('2606:4700:4700::1111',socket.AF_INET6)]),(socket.AF_INET,('8.8.8.8',443)))
 def run_fixture(self,response,alias="s01"):
  c=Conn(response)
  with patch.object(s.socket,'getaddrinfo',return_value=[row('8.8.8.8')]) as dns,patch.object(s,'PinnedHTTPS',return_value=c) as connect:
   result=s.observe(alias,time.monotonic()+3)
   self.assertEqual(dns.call_count,1);self.assertEqual(connect.call_count,1);self.assertEqual(len(c.requests),1);self.assertTrue(c.closed)
   method,path=c.requests[0][0];self.assertEqual(method,'GET');self.assertEqual(path,s.source(alias)[2]);self.assertNotIn('Authorization',c.requests[0][1]['headers'])
   return result
 def test_exact_http_body_and_digest(self):
  b=b'fictional public body';v=self.run_fixture(Response(b,headers={'Content-Length':[str(len(b))]}))
  self.assertEqual(v['bytes'],len(b));self.assertEqual(v['content_sha256'],hashlib.sha256(b).hexdigest());self.assertEqual(v['requested_url'],s.SOURCES['s01']);self.assertEqual(v['final_url'],s.SOURCES['s01']);self.assertTrue(v['nonblank_utf8_trim']);w=self.run_fixture(Response(b),'s02');self.assertEqual(w['requested_url'],s.SOURCES['s02'])
 def test_bad_http_framing_no_redirect(self):
  for r in [Response(status=302,headers={'Location':['https://private.invalid/secret']}),Response(status=500),Response(b''),Response(b' \r\n'),Response('\ufeff\u2028'.encode()),Response(b'a',headers={'Content-Length':['2']}),Response(b'a',headers={'Content-Length':['1','1']}),Response(b'a',headers={'Content-Length':['1'],'Transfer-Encoding':['chunked']}),Response(b'a',headers={'Content-Encoding':['gzip']}),Response(b'a',headers={'Transfer-Encoding':['gzip']}),Response(b'x'*(s.CAP+1)),Response(b'a',headers={'Content-Length':[str(s.CAP+1)]})]:
   c=Conn(r)
   with patch.object(s.socket,'getaddrinfo',return_value=[row('8.8.8.8')]),patch.object(s,'PinnedHTTPS',return_value=c):
    with self.assertRaises(s.Block) as err:s.observe("s01",time.monotonic()+3)
    self.assertNotIn('private.invalid',str(err.exception));self.assertEqual(len(c.requests),1);self.assertTrue(c.closed)
 def test_deadline(self):
  with patch.object(s.socket,'getaddrinfo',return_value=[row('8.8.8.8')]):
   with self.assertRaises(s.Block):s.observe("s01",time.monotonic()-1)
if __name__=='__main__':unittest.main()
