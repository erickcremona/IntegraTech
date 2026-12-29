import unittest
from source_observe import *
class SourceContract(unittest.TestCase):
 def test_exact_two_sources(self):
  self.assertEqual(SOURCES,{'s01':'https://ies.ed.gov/ncee/wwc/PracticeGuide/12','s02':'https://ies.ed.gov/ncee/wwc/PracticeGuide/3'})
  self.assertEqual(source('s01'),('https://ies.ed.gov/ncee/wwc/PracticeGuide/12','ies.ed.gov','/ncee/wwc/PracticeGuide/12'))
  self.assertEqual(source('s02'),('https://ies.ed.gov/ncee/wwc/PracticeGuide/3','ies.ed.gov','/ncee/wwc/PracticeGuide/3'))
  for k in ('s03','https://example.org','s01?','s02/',''):
   with self.assertRaises(Block):source(k)
 def test_ecmascript_trim_predicate(self):
  for v in (b'',b' \r\t\n','\u00a0\ufeff\u2028\u2029\u1680\u2000\u200a\u202f\u205f\u3000'.encode()):self.assertFalse(nonblank(v))
  for v in (b' x ',b'\xff',b'\xed\xa0\x80','\u0085'.encode(),'\u200b'.encode(),b'\x00'):self.assertTrue(nonblank(v))
 def test_dns_strict(self):
  import socket
  a=(socket.AF_INET,socket.SOCK_STREAM,socket.IPPROTO_TCP,'',('8.8.8.8',443))
  self.assertEqual(resolve_pin([a]),(socket.AF_INET,('8.8.8.8',443)))
  for host in ('127.0.0.1','10.0.0.1','169.254.1.1','100.64.0.1','224.0.0.1','0.0.0.0'):
   with self.assertRaises(Block):resolve_pin([a,(socket.AF_INET,socket.SOCK_STREAM,socket.IPPROTO_TCP,'',(host,443))])
 def test_explicit_ip_policy_stricter_than_runtime_special_classification(self):
  for v in ('192.0.0.8','192.0.0.9','192.0.0.10','192.0.0.66','192.0.2.1','192.88.99.1','198.51.100.1','203.0.113.1','198.18.0.1','198.19.255.255','100.127.255.255','240.1.2.3'):
   with self.subTest(v=v):self.assertFalse(public_ip(v))
