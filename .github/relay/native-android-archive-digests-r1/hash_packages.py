"""One read-only streaming digest pass. No archives written or installed."""
import hashlib,json,pathlib,re,sys,time,urllib.request,urllib.parse
MAX_BYTES=2_500_000_000
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args,**kwargs):
  raise RuntimeError('redirect_not_allowed')
def validate(rows):
 expected={'platform-tools','build-tools;35.0.0','platforms;android-35','emulator','cmdline-tools;12.0','system-images;android-35;google_apis_playstore;x86_64'}
 assert len(rows)==6 and {x['id'] for x in rows}==expected
 assert sum(x['bytes'] for x in rows)<=MAX_BYTES
 for row in rows:
  url=urllib.parse.urlsplit(row['url'])
  assert url.scheme=='https' and url.netloc=='dl.google.com' and not url.query and not url.fragment and url.path.startswith('/android/repository/')
  assert row['vendor_algorithm']=='sha1' and re.fullmatch('[0-9a-f]{40}',row['vendor_checksum'])
  assert isinstance(row['bytes'],int) and row['bytes']>0
def digest_stream(stream,size,deadline):
 sha1=hashlib.sha1(usedforsecurity=False);sha256=hashlib.sha256();n=0
 while True:
  if time.monotonic()>deadline:raise RuntimeError('deadline')
  b=stream.read(1024*1024)
  if not b:break
  n+=len(b)
  if n>size:raise RuntimeError('size_exceeded')
  sha1.update(b);sha256.update(b)
 if n!=size:raise RuntimeError('size_mismatch')
 return n,sha1.hexdigest(),sha256.hexdigest()
def main():
 selected=pathlib.Path(sys.argv[1]);out=pathlib.Path(sys.argv[2]);rows=json.loads(selected.read_text())['android_packages'];validate(rows)
 deadline=time.monotonic()+15*60
 opener=urllib.request.build_opener(NoRedirect)
 report={'schema':'android-lab-public-archive-digests-v1','selection_sha256':hashlib.sha256(selected.read_bytes()).hexdigest(),'status':'inconclusive','no_archives_written':True,'no_install':True,'no_emulator':True,'gate_effect':'none','packages':[]}
 try:
  for row in rows:
   if time.monotonic()>deadline:raise RuntimeError('deadline')
   req=urllib.request.Request(row['url'],headers={'Accept-Encoding':'identity','User-Agent':'IntegraTech-public-dependency-integrity'})
   with opener.open(req,timeout=60) as response:
    if response.status!=200 or response.geturl()!=row['url']:raise RuntimeError('unexpected_http_source')
    length=response.headers.get('Content-Length')
    if length is not None and int(length)!=row['bytes']:raise RuntimeError('length_mismatch')
    if response.headers.get('Content-Encoding','identity')!='identity':raise RuntimeError('encoding_mismatch')
    n,vendor,actual=digest_stream(response,row['bytes'],deadline)
   if vendor!=row['vendor_checksum']:raise RuntimeError('vendor_checksum_mismatch')
   report['packages'].append({'id':row['id'],'revision':row['revision'],'url':row['url'],'bytes':n,'vendor_sha1':vendor,'observed_sha256':actual})
  report['status']='all_six_archive_digests_observed'
 finally:
  out.write_text(json.dumps(report,indent=2)+'\n')
if __name__=='__main__':main()
