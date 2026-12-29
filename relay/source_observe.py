"""One fixed public HTTPS observation. No credentials, body files or redirects."""
import hashlib,http.client,ipaddress,json,socket,ssl,time,sys
URL='https://ies.ed.gov/ncee/wwc/PracticeGuide/12'; HOST='ies.ed.gov'; PATH='/ncee/wwc/PracticeGuide/12'; CAP=1_048_576; DEADLINE=20
class Block(Exception): pass
def require(ok,code):
 if not ok: raise Block(code)
def public_ip(value):
 try:
  ip=ipaddress.ip_address(value)
  return '%' not in value and ip.is_global and not (ip.is_multicast or ip.is_reserved or ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_unspecified or (ip.version==6 and (ip.ipv4_mapped is not None or ip.sixtofour is not None or ip.teredo is not None or ip in ipaddress.ip_network('64:ff9b::/96') or ip in ipaddress.ip_network('64:ff9b:1::/48'))))
 except (ValueError,TypeError):return False
def resolve_pin(rows):
 require(0<len(rows)<=32,'dns_shape');choices=[]
 for af,kind,proto,canon,addr in rows:
  require(af in (socket.AF_INET,socket.AF_INET6) and kind==socket.SOCK_STREAM and proto==socket.IPPROTO_TCP and len(addr)>=2 and addr[1]==443 and public_ip(addr[0]),'dns_unqualified')
  require((af==socket.AF_INET and len(addr)==2 and ipaddress.ip_address(addr[0]).version==4) or (af==socket.AF_INET6 and len(addr)==4 and addr[2:]==(0,0) and ipaddress.ip_address(addr[0]).version==6),'dns_addr_shape')
  if af==socket.AF_INET: choices.append((af,addr))
 require(bool(choices),'no_qualified_ipv4')
 return sorted(set(choices),key=lambda c:ipaddress.ip_address(c[1][0]))[0]
class PinnedHTTPS(http.client.HTTPSConnection):
 def __init__(self,af,addr,timeout):
  super().__init__(HOST,443,timeout=timeout,context=ssl.create_default_context());self.af=af;self.addr=addr
 def connect(self):
  raw=socket.socket(self.af,socket.SOCK_STREAM,socket.IPPROTO_TCP)
  try:
   raw.settimeout(self.timeout);raw.connect(self.addr)
   require(ipaddress.ip_address(raw.getpeername()[0])==ipaddress.ip_address(self.addr[0]),'peer_mismatch')
   self.sock=self._context.wrap_socket(raw,server_hostname=HOST)
  except BaseException:raw.close();raise
def observe(deadline):
 af,addr=resolve_pin(socket.getaddrinfo(HOST,443,0,socket.SOCK_STREAM,socket.IPPROTO_TCP));remaining=deadline-time.monotonic();require(remaining>0,'timeout')
 c=PinnedHTTPS(af,addr,remaining)
 try:
  c.request('GET',PATH,headers={'Accept-Encoding':'identity','Cache-Control':'no-cache','Pragma':'no-cache','Connection':'close','User-Agent':'IntegraTech-public-source-proof/1'})
  r=c.getresponse();require(r.status==200,'http_not_200')
  enc=r.headers.get_all('Content-Encoding',[]);cl=r.headers.get_all('Content-Length',[]);te=r.headers.get_all('Transfer-Encoding',[])
  require(enc in ([],['identity']) and te in ([],['chunked']) and len(cl)<=1 and not(cl and te),'response_framing')
  if cl:require(cl[0].isascii() and cl[0].isdecimal() and 0<int(cl[0])<=CAP,'response_bound')
  dig=hashlib.sha256();n=0
  while True:
   require(deadline-time.monotonic()>0,'timeout');b=r.read(min(16384,CAP+1-n));n+=len(b);require(n<=CAP,'response_bound')
   if not b:break
   dig.update(b)
  require(deadline-time.monotonic()>0 and n>0 and (not cl or n==int(cl[0])),'response_length')
  return {'source_id':'public-guide','requested_url':URL,'final_url':URL,'content_sha256':dig.hexdigest(),'bytes':n,'transport':'https_pinned_ip_tls_hostname_identity_encoding','http_status':200}
 finally:c.close()
if __name__=='__main__':
 if len(sys.argv)!=1:sys.exit(2)
 try:print(json.dumps(observe(time.monotonic()+DEADLINE),sort_keys=True,separators=(',',':')))
 except BaseException:sys.exit(2)
