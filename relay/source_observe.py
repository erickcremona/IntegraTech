"""One fixed public HTTPS observation. No credentials, body files or redirects."""
import hashlib,http.client,ipaddress,json,socket,ssl,time,sys,urllib.parse,re
SOURCES={'s02': 'https://goias.gov.br/educacao/wp-content/uploads/sites/40/2024/08/rcp004_18.pdf', 's03': 'https://www.criciuma.sc.gov.br/files/legislacao_orientacao/diretrizes/nacional/2024_Resolucao_CNE_CEB_N%C2%BA_1_2024_Diretrizes_Operacionais_para_Educacao_Infantil.pdf', 's04': 'https://udlguidelines.cast.org/static/udlg3-graphicorganizer-digital-numbers-a11y-portuguese-brazil.pdf', 's05': 'https://ies.ed.gov/ncee/wwc/PracticeGuide/2', 's06': 'https://ies.ed.gov/ncee/wwc/PracticeGuide/1', 's07': 'https://ies.ed.gov/ncee/wwc/PracticeGuide/16', 's08': 'https://ies.ed.gov/ncee/wwc/PracticeGuide/30', 's09': 'https://www2.camara.leg.br/legin/fed/lei/2018/lei-13709-14-agosto-2018-787077-normaatualizada-pl.html', 's10': 'https://bibliotecadigital.mj.gov.br/bitstream/1/10215/1/Enunciado_ANPD_2023_1.pdf'}; CAP=1_048_576; DEADLINE=20
# ECMAScript WhiteSpace + LineTerminator, not Python generic strip.
TRIM='\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680'+''.join(chr(c) for c in range(0x2000,0x200b))+'\u2028\u2029\u202f\u205f\u3000\ufeff'
DENY_V4=tuple(ipaddress.ip_network(x) for x in ('0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.88.99.0/24','192.168.0.0/16','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/4','240.0.0.0/4'))
class Block(Exception): pass
def require(ok,code):
 if not ok: raise Block(code)
def source(alias):
 require(type(alias) is str and alias in SOURCES,'source_scope')
 url=SOURCES[alias];u=urllib.parse.urlsplit(url);host=u.hostname
 require(u.scheme=='https' and u.netloc==host and u.port is None and u.username is None and u.password is None and host and re.fullmatch(r'[a-z0-9.-]+',host) and not u.query and not u.fragment and u.path.startswith('/') and u.geturl()==url,'source_scope')
 return url,host,u.path
PDF_ALIASES=frozenset(('s02','s03','s04','s10'))
def content_kind(alias,body):
 require(alias in SOURCES,'source_scope');require(type(body) is bytes and 0<len(body)<=CAP,'response_length')
 if alias in PDF_ALIASES:
  require(re.match(rb'%PDF-(?:1\.[0-9]|2\.0)(?:\r|\n)',body) is not None and re.search(rb'%%EOF[ \t\r\n]*\Z',body[-2048:]) is not None,'pdf_envelope')
  return 'pdf_envelope'
 validate_body(body);return 'utf8_nonblank'
def validate_body(body):
 require(type(body) is bytes and 0<len(body)<=CAP,'response_length')
 try:text=body.decode('utf-8','strict')
 except UnicodeDecodeError:raise Block('invalid_utf8') from None
 require(bool(text.strip(TRIM)),'blank_body');return True
def public_ip(value):
 try:
  ip=ipaddress.ip_address(value)
  return '%' not in value and (ip.version!=4 or not any(ip in n for n in DENY_V4)) and ip.is_global and not (ip.is_multicast or ip.is_reserved or ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_unspecified or (ip.version==6 and (ip.ipv4_mapped is not None or ip.sixtofour is not None or ip.teredo is not None or ip in ipaddress.ip_network('64:ff9b::/96') or ip in ipaddress.ip_network('64:ff9b:1::/48'))))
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
 def __init__(self,host,af,addr,timeout):
  super().__init__(host,443,timeout=timeout,context=ssl.create_default_context());self.af=af;self.addr=addr;self.pin_host=host
 def connect(self):
  raw=socket.socket(self.af,socket.SOCK_STREAM,socket.IPPROTO_TCP)
  try:
   raw.settimeout(self.timeout);raw.connect(self.addr)
   require(ipaddress.ip_address(raw.getpeername()[0])==ipaddress.ip_address(self.addr[0]),'peer_mismatch')
   self.sock=self._context.wrap_socket(raw,server_hostname=self.pin_host)
  except BaseException:raw.close();raise
def observe(alias,deadline):
 url,host,path=source(alias)
 af,addr=resolve_pin(socket.getaddrinfo(host,443,0,socket.SOCK_STREAM,socket.IPPROTO_TCP));remaining=deadline-time.monotonic();require(remaining>0,'timeout')
 c=PinnedHTTPS(host,af,addr,remaining)
 try:
  c.request('GET',path,headers={'Accept-Encoding':'identity','Cache-Control':'no-cache','Pragma':'no-cache','Connection':'close','User-Agent':'IntegraTech-public-source-proof/1'})
  r=c.getresponse()
  if r.status!=200:raise StatusBlock(r.status)
  enc=r.headers.get_all('Content-Encoding',[]);cl=r.headers.get_all('Content-Length',[]);te=r.headers.get_all('Transfer-Encoding',[])
  require(enc in ([],['identity']) and te in ([],['chunked']) and len(cl)<=1 and not(cl and te),'response_framing')
  if cl:require(cl[0].isascii() and cl[0].isdecimal() and 0<int(cl[0])<=CAP,'response_bound')
  dig=hashlib.sha256();body=bytearray();n=0
  while True:
   require(deadline-time.monotonic()>0,'timeout');b=r.read(min(16384,CAP+1-n));n+=len(b);require(n<=CAP,'response_bound')
   if not b:break
   dig.update(b);body.extend(b)
  require(deadline-time.monotonic()>0 and n>0 and (not cl or n==int(cl[0])),'response_length')
  kind=content_kind(alias,bytes(body))
  return {'source_id':alias,'requested_url':url,'final_url':url,'nonblank_utf8_trim':None if alias in PDF_ALIASES else True,'content_sha256':dig.hexdigest(),'bytes':n,'transport':'https_pinned_ip_tls_hostname_identity_encoding','http_status':200,'content_kind':kind}
 finally:c.close()
# Closed diagnostic channel only; never emit exception text or observed URL/body.
CHILD_DIAGNOSTIC_REASONS=frozenset(('source_scope','dns_shape','dns_unqualified','dns_addr_shape','no_qualified_ipv4','peer_mismatch','timeout','http_not_200','response_framing','response_bound','response_length','blank_body','invalid_utf8','pdf_envelope','dns_failed','tls_failed','connection_failed','source_child_failed'))
class StatusBlock(Block):
 def __init__(self,status):
  super().__init__('http_not_200');self.status=status
def diagnostic_reason(error):
 if isinstance(error,Block) and len(error.args)==1 and type(error.args[0]) is str and error.args[0] in CHILD_DIAGNOSTIC_REASONS:return error.args[0]
 if isinstance(error,socket.gaierror):return 'dns_failed'
 if isinstance(error,ssl.SSLError):return 'tls_failed'
 if isinstance(error,TimeoutError):return 'timeout'
 if isinstance(error,(OSError,http.client.HTTPException)):return 'connection_failed'
 return 'source_child_failed'
def failure_doc(error):
 reason=diagnostic_reason(error)
 status=error.status if isinstance(error,StatusBlock) and type(error.status) is int and 100<=error.status<=599 and error.status!=200 else None
 if reason=='http_not_200' and status is None:reason='source_child_failed'
 return {'schema':'public_source_child_diagnostic_v1','reason':reason,'http_status':status}
if __name__=='__main__':
 try:
  require(len(sys.argv)==2,'source_scope')
  print(json.dumps(observe(sys.argv[1],time.monotonic()+DEADLINE),sort_keys=True,separators=(',',':')))
 except BaseException as error:
  print(json.dumps(failure_doc(error),separators=(',',':')),file=sys.stderr,flush=True)
  sys.exit(2)
