"""Public metadata inventory only; no software installation or execution."""
import json, pathlib, re, sys, xml.etree.ElementTree as ET, hashlib
from urllib.parse import urljoin, urlparse
out=pathlib.Path(sys.argv[1])
def child(e,name):
 return next((x for x in e if x.tag.rsplit('}',1)[-1]==name),None)
def children(e,name):
 return [x for x in e if x.tag.rsplit('}',1)[-1]==name]
def val(e,name):
 a=child(e,name);return a.text.strip() if a is not None and a.text else None
def package_map(path,base,ids):
 tree=ET.parse(path)
 found={}
 for p in tree.getroot():
  if p.tag.rsplit('}',1)[-1]!='remotePackage' or p.get('path') not in ids:continue
  pid=p.get('path');ref=child(p,'channelRef')
  if ref is not None and ref.get('ref')!='channel-0':continue
  rev=child(p,'revision'); rev_fields=[val(rev,n) for n in ['major','minor','micro','preview']] if rev is not None else []
  if len(rev_fields)!=4 or rev_fields[3] not in (None,'0'):continue
  version='.'.join(x or '0' for x in rev_fields[:3])
  arcs=child(p,'archives')
  if arcs is None:continue
  for arc in children(arcs,'archive'):
   if val(arc,'host-os') not in (None,'linux'):continue
   if val(arc,'host-arch') not in (None,'x64','x86_64'):continue
   if val(arc,'host-bits') not in (None,'64'):continue
   complete=child(arc,'complete')
   if complete is None:continue
   link=urljoin(base,val(complete,'url') or '')
   u=urlparse(link)
   checksum=child(complete,'checksum'); size=val(complete,'size')
   if u.scheme!='https' or u.hostname!='dl.google.com' or checksum is None or not checksum.text or not size or not size.isdigit():continue
   h=checksum.text.strip().lower(); alg=checksum.get('type') or ({40:'sha1',64:'sha256'}.get(len(h),'unknown'))
   if not re.fullmatch('[a-f0-9]{40}|[a-f0-9]{64}',h):continue
   row={'id':pid,'revision':version,'url':link,'bytes':int(size),'vendor_checksum':h,'vendor_algorithm':alg,'host_os':val(arc,'host-os') or 'any','host_arch':val(arc,'host-arch') or 'any'}
   found.setdefault(pid,[]).append(row)
 # Reject ambiguity; keep metadata of complete archives only, never choose fallback silently.
 return found
ids=['platform-tools','build-tools;35.0.0','platforms;android-35','emulator','cmdline-tools;12.0']
a=package_map(out/'repository.xml','https://dl.google.com/android/repository/',ids)
sid='system-images;android-35;google_apis_playstore;x86_64'
a.update(package_map(out/'system-image.xml','https://dl.google.com/android/repository/sys-img/google_apis_playstore/',[sid]))
oci=json.load(open(out/'oci-index.json'));matches=[x for x in oci.get('manifests',[]) if x.get('platform',{}).get('os')=='linux' and x.get('platform',{}).get('architecture')=='amd64']; assert len(matches)==1
jdks=json.load(open(out/'jdk-metadata.json'));assert len(jdks)==1
j=jdks[0];pkg=j['binary']['package']
assert re.fullmatch('[a-fA-F0-9]{64}',pkg['checksum'])
assert urlparse(pkg['link']).hostname=='github.com'
rows={k:a.get(k,[]) for k in ids+[sid]}
missing=[k for k,v in rows.items() if len(v)!=1]
report={'schema':'android-lab-lock-metadata-v1','status':'metadata_observed' if not missing else 'metadata_incomplete','not_a_dependency_lock':True,'no_software_downloaded':True,'no_emulator_executed':True,'no_gate_effect':True,'android_packages':rows,'missing_or_ambiguous':missing,'oci':{'tag':'docker.io/library/ubuntu:24.04','index_bytes_sha256':hashlib.sha256((out/'oci-index.json').read_bytes()).hexdigest(),'linux_amd64_descriptor':matches[0]},'jdk':{'release':j['release_name'],'url':pkg['link'],'vendor_sha256':pkg['checksum'],'size':pkg['size']}}
(out/'metadata-report.json').write_text(json.dumps(report,indent=2)+'\n')
