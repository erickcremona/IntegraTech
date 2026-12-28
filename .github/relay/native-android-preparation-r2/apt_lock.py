#!/usr/bin/env python3
"""Trusted host verification of exact .deb files selected by signed snapshot apt."""
import argparse,hashlib,json,re,subprocess,tempfile,os,selectors,time,datetime,email.utils
from pathlib import Path
from extract_locked import digest, require

def command(args,timeout=30,limit=1024*1024):
    p=subprocess.Popen(args,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    sel=selectors.DefaultSelector();buf=[bytearray(),bytearray()]
    sel.register(p.stdout,selectors.EVENT_READ,0);sel.register(p.stderr,selectors.EVENT_READ,1)
    deadline=time.monotonic()+timeout
    try:
        while sel.get_map():
            left=deadline-time.monotonic();require(left>0,'command_timeout')
            for event,_ in sel.select(min(left,.2)):
                data=os.read(event.fileobj.fileno(),min(16384,limit+1))
                if not data:sel.unregister(event.fileobj);continue
                buf[event.data].extend(data)
                require(sum(map(len,buf))<=limit,'command_output_bound')
        require(p.wait(timeout=max(.1,deadline-time.monotonic()))==0,'command_failed')
        return bytes(buf[0]).decode('utf-8','strict')
    finally:
        sel.close();p.stdout.close();p.stderr.close()
        if p.poll() is None:p.kill();p.wait(timeout=5)

def stanzas(text):
    result=[]
    for stanza in text.strip().split('\n\n'):
        row={}
        for line in stanza.splitlines():
            if line[:1].isspace(): continue
            key,sep,value=line.partition(':')
            if sep:
                require(key not in row,'duplicate_apt_field')
                row[key]=value.strip()
        if row: result.append(row)
    return result

def release_index_hashes(text):
    # Only authenticated cleartext is supplied by caller. Exact SHA256
    # section lines with canonical index paths are accepted.
    section=False;result={}
    for line in text.splitlines():
        if line=='SHA256:': section=True;continue
        if section and not line.startswith(' '): section=False
        if not section: continue
        m=re.fullmatch(r' +([a-f0-9]{64}) +([0-9]+) +((?:main|universe|restricted|multiverse)/binary-amd64/Packages)',line)
        if m:
            require(m.group(3) not in result,'release_duplicate_index')
            result[m.group(3)]=(m.group(1),int(m.group(2)))
    return result

def cleartext_envelope(raw):
    require(len(raw)<=2*1024*1024 and b'\x00' not in raw,'release_size')
    lines=raw.splitlines()
    require(lines and lines[0]==b'-----BEGIN PGP SIGNED MESSAGE-----','release_envelope')
    require(lines.count(b'-----BEGIN PGP SIGNED MESSAGE-----')==1 and lines.count(b'-----BEGIN PGP SIGNATURE-----')==1 and lines.count(b'-----END PGP SIGNATURE-----')==1,'release_envelope')
    require(lines[-1]==b'-----END PGP SIGNATURE-----','release_unsigned_trailing')
    require(lines.index(b'-----BEGIN PGP SIGNATURE-----')>lines.index(b''),'release_envelope')
def authenticated_release(text,now):
    # Called only on gpgv's extracted verified cleartext. No substrings
    # in signatures or unverified prefix/suffix are consulted.
    rows=stanzas(text)
    require(len(rows)==1,'release_stanza')
    r=rows[0]
    require(r.get('Origin')=='Ubuntu' and r.get('Codename')=='noble','release_origin')
    suite=r.get('Suite')
    require(suite in ('noble','noble-updates','noble-security'),'release_suite')
    require('amd64' in r.get('Architectures','').split(),'release_arch')
    require(set(('main','universe','restricted','multiverse'))<=set(r.get('Components','').split()),'release_components')
    date=email.utils.parsedate_to_datetime(r['Date'])
    snapshot=datetime.datetime(2026,12,27,tzinfo=datetime.timezone.utc)
    require(date.tzinfo is not None and date<=snapshot and date<=now,'release_after_snapshot')
    if 'Valid-Until' in r:
        until=email.utils.parsedate_to_datetime(r['Valid-Until'])
        require(until.tzinfo is not None and until>=now and until>=date,'release_expired')
    indexes=release_index_hashes(text)
    require(set(indexes)=={x+'/binary-amd64/Packages' for x in ('main','universe','restricted','multiverse')},'release_index_set')
    return suite,indexes

def signed_packages(root, releases, wanted):
    """Decode real Packages indexes, hash uncompressed bytes against signed
    InRelease, and find exact wanted package stanzas. No apt-cache trust alone."""
    helper=Path('/usr/lib/apt/apt-helper')
    require(helper.is_file(),'apt_helper_missing')
    rows=[];matches={k:[] for k in wanted}; seen=set();total=0
    for line in (root/'indexes.tsv').read_text().splitlines():
        suite,meta,name=line.split('\t')
        require(suite in releases and re.fullmatch(r'(main|universe|restricted|multiverse)/binary-amd64/Packages',meta),'index_mapping')
        require((suite,meta) not in seen and meta in releases[suite],'index_binding');seen.add((suite,meta))
        require(re.fullmatch(r'noble(?:-updates|-security)?\.(main|universe|restricted|multiverse)\.Packages\.(lz4|gz|xz|plain)',name),'index_path')
        p=root/'indexes'/name
        require(p.is_file() and not p.is_symlink() and p.stat().st_size<=256*1024**2,'index_file')
        expect_sha,expect_size=releases[suite][meta];require(expect_size<=512*1024**2,'index_expansion')
        total+=expect_size;require(total<=1536*1024**2,'index_total_expansion')
        h=hashlib.sha256();count=0
        with tempfile.TemporaryFile() as tmp:
            proc=subprocess.Popen([str(helper),'cat-file',str(p)],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
            cap=selectors.DefaultSelector();cap.register(proc.stdout,selectors.EVENT_READ)
            deadline=time.monotonic()+90
            try:
                while True:
                    left=deadline-time.monotonic();require(left>0,'index_decode_timeout')
                    if not cap.select(min(left,.2)):continue
                    b=os.read(proc.stdout.fileno(),1024*1024)
                    if not b:break
                    count+=len(b);require(count<=expect_size,'index_expansion');h.update(b);tmp.write(b)
                require(proc.wait(timeout=10)==0 and count==expect_size and h.hexdigest()==expect_sha,'signed_index_bytes')
            finally:
                cap.close(); proc.stdout.close()
                if proc.poll() is None:proc.kill();proc.wait()
            tmp.seek(0);stanza=bytearray()
            def inspect_stanza(blob):
                if not blob:return
                text=bytes(blob).decode('utf-8','strict')
                parsed=stanzas(text)
                require(len(parsed)==1,'index_stanza')
                x=parsed[0]; key=(x.get('Package'),x.get('Version'),x.get('Architecture'))
                if key in matches:
                    matches[key].append({'suite':suite,'meta':meta,'index_sha256':expect_sha,
                                         'stanza_sha256':hashlib.sha256(blob).hexdigest(),'sha256':x.get('SHA256'),'size':x.get('Size'),'filename':x.get('Filename')})
            for raw in tmp:
                require(len(raw)<=256*1024,'index_line_limit')
                if raw in (b'\n',b'\r\n'):
                    inspect_stanza(stanza);stanza.clear()
                else:
                    stanza.extend(raw);require(len(stanza)<=1024*1024,'index_stanza_limit')
            inspect_stanza(stanza)
        rows.append({'suite':suite,'meta':meta,'compressed_sha256':digest(p),'uncompressed_sha256':expect_sha,'uncompressed_bytes':expect_size})
    require(len(seen)==12 and set(p.name for p in (root/'indexes').iterdir())=={line.split('\t')[2] for line in (root/'indexes.tsv').read_text().splitlines()},'index_inventory')
    return rows,matches

def canonical_pool_path(value):
    return isinstance(value,str) and re.fullmatch(r'pool/(?:main|universe|restricted|multiverse)/[A-Za-z0-9+._~-]+/[A-Za-z0-9+._~-]+/[A-Za-z0-9+._~%:-]+\.deb',value) is not None and all(part not in ('.','..') for part in value.split('/'))

def verify(root,keyring,output):
    require(keyring.is_file() and not keyring.is_symlink(),'base_keyring')
    require(digest(keyring)==digest(root/'ubuntu-keyring.gpg'),'keyring_changed')
    require((root/'keyring.sha256').read_text().strip()==digest(keyring),'keyring_receipt')
    require((root/'preparation-stage.txt').read_text().strip()=='apt_update_signed_and_download_only_sandbox_verified','apt_stage')
    inrelease=sorted((root/'inrelease').iterdir())
    require(len(inrelease)==3,'apt_release_count')
    release_rows=[]; signed_releases={}
    for p in inrelease:
        require(p.is_file() and not p.is_symlink() and p.name.endswith('_InRelease') and p.stat().st_size<=2*1024*1024,'apt_release_file')
        # Independently validate signatures with keyring copied directly from
        # the pinned base, not a trust mark from the download container.
        cleartext_envelope(p.read_bytes())
        with tempfile.TemporaryDirectory() as temp:
            plain=Path(temp)/'verified-release'
            command(['/usr/bin/gpgv','--keyring',str(keyring),'--output',str(plain),str(p)],limit=65536)
            require(plain.is_file() and plain.stat().st_size<=2*1024*1024,'gpgv_output')
            text=plain.read_bytes().decode('utf-8','strict')
        suite,indexes=authenticated_release(text,datetime.datetime.now(datetime.timezone.utc))
        require(suite not in signed_releases and p.name==f'snapshot.ubuntu.com_ubuntu_20261227T000000Z_dists_{suite}_InRelease','apt_suite_file_binding')
        signed_releases[suite]=indexes
        release_rows.append({'name':p.name,'suite':suite,'sha256':digest(p),'authenticated_cleartext_sha256':hashlib.sha256(text.encode()).hexdigest()})
    locked=[]
    debdir=root/'debs'; files=sorted(debdir.iterdir())
    require(0<len(files)<=256,'deb_count')
    require(sum(p.stat().st_size for p in files)<=1024**3,'deb_bytes_limit')
    seen=set()
    for f in files:
        require(f.is_file() and not f.is_symlink() and f.name.endswith('.deb') and re.fullmatch(r'[a-zA-Z0-9_+.%~-]+\.deb',f.name),'deb_path')
        fields=[command(['/usr/bin/dpkg-deb','-f',str(f),k]).strip() for k in ('Package','Version','Architecture')]
        pkg,ver,arch=fields; require(arch in ('amd64','all'),'deb_arch')
        require((pkg,arch) not in seen,'deb_duplicate');seen.add((pkg,arch))
        path=root/'stanzas'/(f.name+'.txt')
        require(path.is_file() and not path.is_symlink() and path.stat().st_size<=1024*1024,'apt_stanza')
        sha=digest(f)
        rows=[x for x in stanzas(path.read_text()) if x.get('Package')==pkg and x.get('Version')==ver and x.get('Architecture')==arch]
        require(rows and all(x.get('SHA256')==sha and x.get('Size')==str(f.stat().st_size) and canonical_pool_path(x.get('Filename')) for x in rows),'deb_index_binding')
        locked.append({'name':f.name,'package':pkg,'version':ver,'architecture':arch,
                       'sha256':sha,'bytes':f.stat().st_size,'signed_apt_stanza_sha256':digest(path)})
    indexes,matched=signed_packages(root,signed_releases,{(x['package'],x['version'],x['architecture']) for x in locked})
    for row in locked:
        found=matched[(row['package'],row['version'],row['architecture'])]
        require(found and all(x['sha256']==row['sha256'] and x['size']==str(row['bytes']) and canonical_pool_path(x['filename']) for x in found),'signed_package_digest')
        row['signed_indexes']=found
    output.mkdir(exist_ok=False)
    # Use existing verified directory as the build context via copying only
    # named locks/files. This is trusted source data, not a candidate tree.
    result={'schema':'r2-apt-lock-v1','snapshot':'20261227T000000Z','keyring_sha256':digest(keyring),
        'release':release_rows,'indexes':indexes,'packages':locked,'base_packages_sha256':digest(root/'base-packages.tsv'),
        'seeds_sha256':digest(root/'apt-seeds.txt')}
    (output/'apt-lock.json').write_text(json.dumps(result,separators=(',',':'))+'\n')
    (output/'debs.sha256').write_text(''.join(r['sha256']+'  '+r['name']+'\n' for r in locked))
    return result

if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('root',type=Path);a.add_argument('keyring',type=Path);a.add_argument('output',type=Path)
    try:
        x=a.parse_args();verify(x.root,x.keyring,x.output)
    except Exception as e: raise SystemExit('apt lock blocked: '+type(e).__name__)
