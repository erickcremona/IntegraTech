"""Prospective metadata-only runner probe. Never executes SDK/KVM or acquires anything."""
import hashlib,json,os,platform,re,stat,struct,sys,xml.etree.ElementTree as ET
SDK='/usr/local/lib/android/sdk'
MAX_XML=1024*1024
MAX_ADB=100*1024*1024
def ident(st):
 return (st.st_dev,st.st_ino,st.st_mode,st.st_size,st.st_mtime_ns,st.st_ctime_ns)
def get_dir(path):
 if not path.startswith('/') or os.path.normpath(path)!=path: raise ValueError('root_invalid')
 fd=os.open('/',os.O_RDONLY|os.O_DIRECTORY)
 try:
  for part in path.split('/')[1:]:
   nxt=os.open(part,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=fd)
   os.close(fd);fd=nxt
  return fd
 except BaseException:
  os.close(fd);raise
def bounded_file(directory,name,limit,retain):
 if '/' in name or name in ('.','..'):raise ValueError('name_invalid')
 before=os.stat(name,dir_fd=directory,follow_symlinks=False)
 if not stat.S_ISREG(before.st_mode) or not 1<=before.st_size<=limit:raise ValueError('file_shape')
 fd=os.open(name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=directory)
 try:
  if ident(os.fstat(fd))!=ident(before):raise ValueError('file_changed')
  h=hashlib.sha256();body=bytearray();total=0
  while True:
   chunk=os.read(fd,min(65536,limit-total+1))
   if not chunk:break
   total+=len(chunk)
   if total>limit:raise ValueError('file_oversize')
   h.update(chunk)
   body.extend(chunk[:max(0,retain-len(body))])
  if total!=before.st_size or ident(os.fstat(fd))!=ident(before) or ident(os.stat(name,dir_fd=directory,follow_symlinks=False))!=ident(before):raise ValueError('file_changed')
  return {'bytes':total,'sha256':h.hexdigest()},bytes(body)
 finally:os.close(fd)
def elf_x64(h):
 return (len(h)>=64 and h[:7]==b'\x7fELF\x02\x01\x01' and struct.unpack_from('<H',h,16)[0] in (2,3) and struct.unpack_from('<H',h,18)[0]==62 and struct.unpack_from('<I',h,20)[0]==1 and struct.unpack_from('<H',h,52)[0]==64)
def revision_props(raw):
 rows={}
 for l in raw.decode('utf-8','strict').splitlines():
  l=l.strip()
  if not l or l.startswith('#'):continue
  k,sep,v=l.partition('=')
  if not sep or not k.strip() or k.strip() in rows:raise ValueError('properties_invalid')
  rows[k.strip()]=v.strip()
 rev=rows.get('Pkg.Revision','')
 if not re.fullmatch(r'\d{1,3}\.\d{1,3}\.\d{1,3}',rev):raise ValueError('revision_invalid')
 return rev
def revision_xml(raw):
 s=raw.decode('utf-8','strict')
 if re.search(r'<!\s*(?:DOCTYPE|ENTITY)',s,re.I):raise ValueError('xml_forbidden')
 root=ET.fromstring(s)
 local=lambda e:e.tag.rsplit('}',1)[-1]
 packages=[e for e in root.iter() if local(e)=='localPackage']
 if len(packages)!=1 or packages[0].get('path')!='platform-tools':raise ValueError('package_invalid')
 revs=[e for e in packages[0] if local(e)=='revision']
 if len(revs)!=1:raise ValueError('revision_invalid')
 rev={}
 for e in revs[0]:
  k=local(e)
  if k not in ('major','minor','micro') or k in rev or not re.fullmatch(r'\d{1,3}',e.text or ''):raise ValueError('revision_invalid')
  rev[k]=int(e.text)
 if 'major' not in rev:raise ValueError('revision_invalid')
 return '.'.join(str(rev.get(k,0)) for k in ('major','minor','micro'))
def sdk_metadata(root=SDK):
 d=get_dir(root+'/platform-tools')
 try:
  before=ident(os.fstat(d))
  adb,h=bounded_file(d,'adb',MAX_ADB,64)
  props,p=bounded_file(d,'source.properties',MAX_XML,MAX_XML)
  xml,x=bounded_file(d,'package.xml',MAX_XML,MAX_XML)
  if not elf_x64(h):raise ValueError('elf_invalid')
  rp,rx=revision_props(p),revision_xml(x)
  if rp!=rx:raise ValueError('revision_mismatch')
  check=get_dir(root+'/platform-tools')
  try:
   if ident(os.fstat(check))!=before:raise ValueError('directory_changed')
  finally:os.close(check)
  return {'adb':adb,'sourceProperties':props,'packageXml':xml,'revision':rp,'elfHeaderLinuxX64Compatible':True,'provenance':'not_established'}
 finally:os.close(d)
def kvm_metadata():
 try:
  s=os.lstat('/dev/kvm')
 except FileNotFoundError:return {'present':False,'ioctlExecuted':False}
 char=stat.S_ISCHR(s.st_mode)
 return {'present':True,'characterDevice':char,'major':os.major(s.st_rdev) if char else None,'minor':os.minor(s.st_rdev) if char else None,'accessHint':char and os.access('/dev/kvm',os.R_OK|os.W_OK,effective_ids=True,follow_symlinks=False),'ioctlExecuted':False}
def main():
 # Only explicitly staged GitHub Actions invocation; not a general filesystem tool.
 if os.environ.get('GITHUB_ACTIONS')!='true' or os.environ.get('RUNNER_ENVIRONMENT')!='github-hosted' or os.environ.get('RUNNER_OS')!='Linux' or os.environ.get('RUNNER_ARCH')!='X64' or os.environ.get('GITHUB_RUN_ATTEMPT')!='1':return 2
 run=os.environ.get('GITHUB_RUN_ID','');image=os.environ.get('ImageVersion','')
 if not re.fullmatch(r'[1-9]\d{0,15}',run) or not re.fullmatch(r'\d{8}\.\d{1,5}\.\d{1,5}',image):return 2
 r={'schema':'p1-runner-metadata-v1','runIdHint':run,'attemptHint':1,'imageVersionHint':image,'identity':'unverified_self_report','observer':'not_established','qualification':False,'gateEffect':'none','acquisition':False,'licenseAccepted':False,'vmStarted':False,'ioctlExecuted':False}
 try:
  if platform.system()!='Linux' or platform.machine()!='x86_64':raise ValueError('host_shape')
  r['sdk']=sdk_metadata()
 except Exception as e:r['sdk']={'status':'blocked','errorCategory':type(e).__name__ if type(e).__name__ in ('ValueError','FileNotFoundError','PermissionError','OSError','ParseError','UnicodeDecodeError') else 'unknown'}
 try:r['kvm']=kvm_metadata()
 except Exception:r['kvm']={'status':'blocked','ioctlExecuted':False}
 r['status']='metadata_observed_only' if 'revision' in r['sdk'] and r['kvm'].get('major')==10 and r['kvm'].get('minor')==232 and r['kvm'].get('accessHint') is True else 'blocked'
 print(json.dumps(r,sort_keys=True,separators=(',',':')))
 return 0 if r['status']=='metadata_observed_only' else 1
if __name__=='__main__':sys.exit(main())
