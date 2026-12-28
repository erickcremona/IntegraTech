#!/usr/bin/env python3
"""Proposed preparation-only extraction. Never runs an extracted program."""
import argparse, hashlib, json, os, posixpath, re, stat, tarfile, zipfile
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, ProxyHandler

HERE=Path(__file__).resolve().parent
PARTIAL_SHA="05b3bcf2bcb5cd452a19ada7ba7d350ba7e6dcd8c160306544c93265bf738b25"
OCI="sha256:2cdbdced2e493da98397988c0b9d4da21e8d4e4294a9bda51ee17d2df95e246a"
MAX_FILES=50000
MAX_EXPANDED=12*1024**3
MAPPINGS={
 "platform-tools":("platform-tools","sdk/platform-tools"),
 "build-tools;35.0.0":("android-15","sdk/build-tools/35.0.0"),
 "platforms;android-35":("android-35","sdk/platforms/android-35"),
 "emulator":("emulator","sdk/emulator"),
 "cmdline-tools;12.0":("cmdline-tools","sdk/cmdline-tools/12.0"),
 "system-images;android-35;google_apis_playstore;x86_64":
   ("x86_64","sdk/system-images/android-35/google_apis_playstore/x86_64"),
 "jdk":("jdk-17.0.21.1+2","jdk"),
}

def require(ok,msg):
    if not ok: raise ValueError(msg)

def digest(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        while block:=f.read(1024*1024): h.update(block)
    return h.hexdigest()

def load_lock():
    p=HERE/'archive-lock.partial.json'
    require(digest(p)==PARTIAL_SHA,'partial_lock_changed')
    lock=json.loads(p.read_text())
    require(lock['oci_platform_descriptor_only']['digest']==OCI,'oci_descriptor')
    require({r['id'] for r in lock['android']}==set(MAPPINGS)-{'jdk'},'archive_selection')
    jdk=lock['jdk_publisher_metadata_only']
    return lock['android']+[{'id':'jdk','url':jdk['url'],'bytes':jdk['size'],
        'observed_sha256':jdk['vendor_sha256']}]

class Redirect(HTTPRedirectHandler):
    def __init__(self, initial): self.initial=initial
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        dst=urlsplit(newurl)
        require(dst.scheme=='https' and dst.username is None and dst.password is None and dst.port in (None,443),'archive_redirect')
        allowed={'dl.google.com'} if self.initial=='dl.google.com' else {'github.com','release-assets.githubusercontent.com'}
        require(dst.hostname in allowed,'archive_redirect_host')
        return super().redirect_request(req,fp,code,msg,headers,newurl)

def fetch(row,dest):
    url=row['url']; p=urlsplit(url)
    require(p.scheme=='https' and p.hostname in ('dl.google.com','github.com')
            and not p.username and not p.password and p.port in (None,443),'archive_origin')
    sha=hashlib.sha256(); sha1=hashlib.sha1(); count=0
    # Dedicated official runner only: no user proxy configuration/credentials.
    # If a controlled institutional proxy is required, stop and obtain
    # explicit configuration approval; do not use direct access as fallback.
    # No output of redirect URLs.
    with build_opener(ProxyHandler({}),Redirect(p.hostname)).open(url,timeout=45) as src, dest.open('xb') as out:
        require(src.status==200,'archive_http')
        while block:=src.read(1024*1024):
            count+=len(block); require(count<=row['bytes'],'archive_size')
            sha.update(block);sha1.update(block);out.write(block)
    require(count==row['bytes'] and sha.hexdigest()==row['observed_sha256'],'archive_sha256')
    if 'vendor_sha1' in row: require(sha1.hexdigest()==row['vendor_sha1'],'archive_vendor_sha1')
    return {'id':row['id'],'bytes':count,'sha256':sha.hexdigest()}

def valid_path(name,top):
    require(isinstance(name,str) and 0<len(name)<=1024 and not name.startswith('/')
            and not any(ch in name for ch in '\\\\:\0') and all(ord(ch)>=32 and ord(ch)!=127 for ch in name),'archive_path')
    parts=name.rstrip('/').split('/')
    require(parts[0]==top and all(p not in ('','.','..') for p in parts),'archive_prefix_or_traversal')
    return '/'.join(parts[1:])

def checked_link(rel,value):
    require(isinstance(value,str) and 0<len(value)<=1024 and not value.startswith('/')
            and not any(ch in value for ch in '\\\\:\0') and all(ord(ch)>=32 and ord(ch)!=127 for ch in value),'archive_link')
    target=posixpath.normpath(posixpath.join(posixpath.dirname(rel),value))
    require(target not in ('.','..') and not target.startswith('../'),'archive_link_escape')
    return target

def inventory(archive,top,kind):
    rows={}; total=0
    with (zipfile.ZipFile(archive) if kind=='zip' else tarfile.open(archive,'r:gz')) as a:
        entries=a.infolist() if kind=='zip' else a.getmembers()
        require(len(entries)<=MAX_FILES,'archive_entry_limit')
        for e in entries:
            name=e.filename if kind=='zip' else e.name
            rel=valid_path(name,top)
            mode=(e.external_attr>>16) if kind=='zip' else e.mode
            require(mode & 0o7000 == 0,'archive_special_mode')
            if kind=='zip':
                ftype=stat.S_IFMT(mode)
                if e.is_dir(): typ='dir'; require(ftype in (0,stat.S_IFDIR),'archive_dir_type')
                elif ftype in (0,stat.S_IFREG): typ='file'
                elif ftype==stat.S_IFLNK: typ='link'
                else: raise ValueError('archive_special_file')
                size=e.file_size
                if typ=='link':
                    require(size<=1024,'archive_link_length')
                    target=a.read(e).decode('utf-8','strict')
                else: target=None
            else:
                typ='dir' if e.isdir() else 'file' if e.isfile() else 'link' if e.issym() else 'invalid'
                require(typ!='invalid','archive_special_file')
                size=e.size
                target=e.linkname if typ=='link' else None
            if not rel:
                require(typ=='dir','archive_root_file')
                continue
            require(rel not in rows,'archive_duplicate')
            if typ=='link': checked_link(rel,target)
            total += size if typ=='file' else 0
            require(total<=MAX_EXPANDED,'archive_expansion')
            rows[rel]={'name':name,'kind':typ,'size':size,'mode':0o755 if mode&0o111 else 0o644,'target':target}
    # Reject a file/link as any entry's parent; allow implicit directory.
    for rel,row in rows.items():
        parts=rel.split('/')
        for i in range(1,len(parts)):
            parent='/'.join(parts[:i])
            require(parent not in rows or rows[parent]['kind']=='dir','archive_nondirectory_parent')
        if row['kind']=='link':
            target=checked_link(rel,row['target'])
            # Strict original archive rule: target must be a regular entry
            # or directory (no chained symlink or implicit ambiguous link).
            require(target in rows and rows[target]['kind'] in ('file','dir'),'archive_link_target')
    return rows,total

def extract_verified(archive,dest,top,kind,expected_sha,expected_size):
    require(archive.is_file() and not archive.is_symlink() and archive.stat().st_size==expected_size and digest(archive)==expected_sha,'archive_reverify')
    rows,total=inventory(archive,top,kind)
    dest.mkdir(parents=True,exist_ok=False)
    with (zipfile.ZipFile(archive) if kind=='zip' else tarfile.open(archive,'r:gz')) as a:
        for rel,row in sorted(rows.items()):
            p=dest/rel
            if row['kind']=='dir': p.mkdir(parents=True,exist_ok=True)
            elif row['kind']=='file':
                p.parent.mkdir(parents=True,exist_ok=True)
                stream=a.open(row['name']) if kind=='zip' else a.extractfile(row['name'])
                require(stream is not None,'archive_member_stream')
                size=0
                with stream, p.open('xb') as out:
                    while block:=stream.read(1024*1024):
                        size+=len(block);require(size<=row['size'],'archive_member_size');out.write(block)
                require(size==row['size'],'archive_member_size')
                p.chmod(row['mode'])
        # Links last, only into previously verified in-tree entries.
        for rel,row in sorted(rows.items()):
            if row['kind']=='link':
                p=dest/rel;p.parent.mkdir(parents=True,exist_ok=True)
                p.symlink_to(row['target'])
                require(p.resolve(strict=True).is_relative_to(dest.resolve()),'archive_link_recheck')
    require(digest(archive)==expected_sha,'archive_changed_during_extract')
    return total

def tree_manifest(root):
    out=[]
    for p in sorted(root.rglob('*')):
        rel=p.relative_to(root).as_posix(); st=p.lstat()
        if stat.S_ISLNK(st.st_mode):
            target=os.readlink(p)
            require(p.resolve(strict=True).is_relative_to(root.resolve()),'manifest_link_escape')
            out.append({'path':rel,'kind':'link','target':target})
        elif stat.S_ISREG(st.st_mode):
            require(st.st_nlink==1 and st.st_mode & 0o7000 == 0,'manifest_file')
            out.append({'path':rel,'kind':'file','bytes':st.st_size,'mode':stat.S_IMODE(st.st_mode),'sha256':digest(p)})
        elif stat.S_ISDIR(st.st_mode):
            out.append({'path':rel,'kind':'dir','mode':stat.S_IMODE(st.st_mode)})
        else: raise ValueError('manifest_special')
        require(len(out)<=MAX_FILES,'manifest_limit')
    return out

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--stage',type=Path,required=True)
    parser.add_argument('--authorization-sha256',required=True)
    args=parser.parse_args()
    require(not any(os.environ.get(k) for k in ('http_proxy','https_proxy','all_proxy','HTTP_PROXY','HTTPS_PROXY','ALL_PROXY')),'controlled_proxy_requires_separate_approval')
    # Guard is correlation only, not an authorization issuer. Trusted future
    # outer controller has to verify authorization and reserve this preparation.
    require(re.fullmatch(r'[a-f0-9]{64}',args.authorization_sha256) is not None,'approval_binding')
    root=args.stage.resolve()
    require(root==args.stage.absolute() and root.is_dir() and not root.is_symlink(),'stage')
    require(root.parent==Path(os.environ['RUNNER_TEMP']).resolve(),'disposable_stage')
    require(root.name.startswith('integratech-r2-prep-') and not any(root.iterdir()),'empty_stage')
    observed=[];total=0
    for row in load_lock():
        key=row['id'];top,dst=MAPPINGS[key]; cache=root/'archive.tmp'
        observed.append(fetch(row,cache))
        expanded=extract_verified(cache,root/dst,top,'tar' if key=='jdk' else 'zip',row['observed_sha256'],row['bytes'])
        total+=expanded;require(total<=MAX_EXPANDED,'total_expansion');cache.unlink()
    result={'schema':'r2-extracted-inputs-v1','approval_sha256':args.authorization_sha256,
            'partial_lock_sha256':PARTIAL_SHA,'archives':observed,
            'sdk':tree_manifest(root/'sdk'),'jdk':tree_manifest(root/'jdk')}
    (root/'extracted-inputs.json').write_text(json.dumps(result,separators=(',',':'))+'\n')
if __name__=='__main__':
    try: main()
    except Exception as e: raise SystemExit('preparation blocked: '+type(e).__name__)
