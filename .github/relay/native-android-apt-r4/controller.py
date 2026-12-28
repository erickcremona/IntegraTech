#!/usr/bin/env python3
"""PROPOSED trustworthy host controller. Do not invoke without actual owner approval.
Local validation checks correlation, not authority. No remote write/attestation.
"""
import argparse,hashlib,json,os,re,selectors,shutil,subprocess,tempfile,time,sys
sys.dont_write_bytecode=True
from pathlib import Path
from common import digest,require,OCI,REFERENCE
from closed_diagnostic import classify

HERE=Path(__file__).resolve().parent
REPO_ID='1443091622'
MAX_OUTPUT=256*1024

REASON_CODES=frozenset(('approval_binding', 'approval_digest', 'approval_schema', 'approval_scope', 'approved_at', 'apt_container_exit', 'apt_lock_input_binding', 'architecture_transition', 'base_ca_probe', 'base_ca_probe_output', 'base_changed', 'base_identity', 'base_inventory_changed', 'base_inventory_exit', 'bundle_bytes', 'bundle_inventory', 'bundle_manifest', 'ca_independent_binding', 'checkpoint_changed', 'checkpoint_file', 'checkpoint_inventory', 'cleanup_container', 'cleanup_identity', 'cleanup_path', 'cleanup_process', 'command_failed', 'command_output_limit', 'command_timeout', 'container_id', 'context_changed_after_build', 'context_digest', 'context_inventory', 'context_manifest', 'context_recipe', 'context_root_inventory', 'context_symlink', 'controlled_proxy_requires_separate_approval', 'evidence_collision', 'evidence_path', 'exec_identity', 'expected_base_pin', 'expected_lock_binding', 'expected_lock_indexes', 'expected_lock_packages', 'expected_lock_pin', 'final_image_id', 'foreign_container', 'git_output', 'head_binding', 'image_cleanup_identity', 'image_cleanup_unknown', 'image_tag_cleanup', 'image_tag_collision', 'inventory_bound', 'inventory_duplicate', 'inventory_fields', 'inventory_row', 'inventory_size', 'json_input', 'lock_already_installed', 'lock_empty', 'lock_row', 'mount_path', 'offline_build_nonzero', 'parent_binding', 'preparation_reference', 'public_repository', 'push_kind', 'repository_name', 'reservation_blob', 'reservation_only', 'reservation_path', 'run_context', 'runner', 'runner_ca_changed', 'runner_ca_untrusted', 'runtime_final_roundtrip', 'runtime_flags', 'runtime_inventory_exit', 'runtime_inventory_mismatch', 'runtime_inventory_roundtrip', 'runtime_inventory_shape', 'runtime_lock_binding', 'runtime_lock_digest', 'runtime_lock_identity', 'runtime_lock_shape', 'runtime_run_id', 'single_parent', 'stage_cleanup', 'stdin_not_supported', 'workflow_binding', 'cleanup_inconclusive'))
def reason_code(exc):
    return str(exc) if type(exc) is ValueError and str(exc) in REASON_CODES else 'unknown'

def write_json(path,value):
    path.write_text(json.dumps(value,separators=(',',':'),sort_keys=True)+'\n')
def read_json(path,limit=16*1024*1024):
    require(path.is_file() and not path.is_symlink() and path.stat().st_size<=limit,'json_input')
    return json.loads(path.read_text())
class Host:
    def __init__(self,stage):
        self.stage=stage
        config=stage/'docker-config';config.mkdir(mode=0o700)
        home=stage/'home';home.mkdir(mode=0o700)
        self.env={'PATH':'/usr/sbin:/usr/bin:/sbin:/bin','LC_ALL':'C','HOME':str(home),
                  'DOCKER_CONFIG':str(config),'RUNNER_TEMP':os.environ['RUNNER_TEMP'],'PYTHONDONTWRITEBYTECODE':'1'}
        self.stage_marker='setup';self.containers=[];self.uncertain=False;self.runtime_tag=None;self.runtime_image=None;self.diagnostic=None;self.build_completed=False;self.inventory_observed=False;self.context_sha256=None;self.final_expected=None;self.final_sha256=None
    def cmd(self,args,timeout=45,check=True,input=None,limit=MAX_OUTPUT):
        # Pipe streams drained concurrently with time and byte caps. Do not
        # allow captured build output to grow without bound.
        require(input is None,'stdin_not_supported')
        p=subprocess.Popen(args,env=self.env,stdin=subprocess.DEVNULL,
                           stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        cap=selectors.DefaultSelector(); data=[bytearray(),bytearray()]
        cap.register(p.stdout,selectors.EVENT_READ,0);cap.register(p.stderr,selectors.EVENT_READ,1)
        deadline=time.monotonic()+timeout
        try:
            while cap.get_map():
                left=deadline-time.monotonic();require(left>0,'command_timeout')
                for event,_ in cap.select(min(left,.2)):
                    block=os.read(event.fileobj.fileno(),min(16384,limit+1))
                    if not block:cap.unregister(event.fileobj);continue
                    data[event.data].extend(block)
                    require(len(data[0])+len(data[1])<=limit,'command_output_limit')
            code=p.wait(timeout=max(.1,deadline-time.monotonic()))
        except Exception:
            # Docker build/pull may outlive its client; no cleanup claim just
            # because the CLI died. Exact containers are reconciled later.
            self.uncertain=True
            if p.poll() is None:p.kill();p.wait(timeout=5)
            raise
        finally:
            cap.close();p.stdout.close();p.stderr.close()
        if check:require(code==0,'command_failed')
        return subprocess.CompletedProcess(args,code,bytes(data[0]),bytes(data[1]))
    def out(self,args,timeout=45):
        return self.cmd(args,timeout).stdout.decode('utf-8','strict').strip()
    def docker(self,args,timeout=45):
        return self.out(['/usr/bin/docker','--host','unix:///var/run/docker.sock',*args],timeout)
    def create(self,opts):
        try:
            cid=self.docker(['create',*opts]);require(re.fullmatch(r'[0-9a-f]{64}',cid) is not None,'container_id')
        except Exception:
            # Daemon may have created an untracked container. Never prune.
            self.uncertain=True
            raise
        self.containers.append(cid);return cid
    def remove(self,cid):
        require(cid in self.containers,'foreign_container')
        # Confirm termination by exact ID. No broad prune or process-name kill.
        p=self.cmd(['/usr/bin/docker','--host','unix:///var/run/docker.sock','inspect',cid],check=False)
        require(p.returncode==0,'cleanup_identity')
        meta=json.loads(p.stdout)[0]
        if meta['State']['Running']:
            self.docker(['stop','--time','5',cid],timeout=12)
        final=json.loads(self.docker(['inspect',cid]))[0]
        require(not final['State']['Running'] and final['State']['Pid']==0,'cleanup_process')
        self.docker(['rm',cid])
        require(cid not in self.docker(['ps','-aq','--no-trunc']).splitlines(),'cleanup_container')
        self.containers.remove(cid)
    def cleanup(self):
        good=True
        for cid in self.containers[:][::-1]:
            try:self.remove(cid)
            except Exception:good=False
        return good and not self.containers
    def exec(self,cid,args,timeout=45):
        require(cid in self.containers,'exec_identity')
        return self.docker(['exec',cid,*args],timeout)

def verify_bundle(expected_sha):
    require(expected_sha==digest(HERE/'SHA256SUMS'),'bundle_manifest')
    entries=set()
    for row in (HERE/'SHA256SUMS').read_text().splitlines():
        sha,sep,rel=row.partition('  ');p=HERE/rel
        require(sep and rel not in entries and p.resolve().is_relative_to(HERE) and p.is_file() and not p.is_symlink()
                and re.fullmatch(r'[a-f0-9]{64}',sha) and digest(p)==sha,'bundle_bytes')
        entries.add(rel)
    actual={p.relative_to(HERE).as_posix() for p in HERE.rglob('*') if p.is_file() and p!=HERE/'SHA256SUMS'}
    require(entries==actual and not any(p.is_symlink() for p in HERE.rglob('*')),'bundle_inventory')

REF='refs/heads/dot/native-android-apt-r4'
RESERVATION='.github/relay/native-android-apt-r4-reservation.json'
WORKFLOW='.github/workflows/native-android-apt-r4.yml'
def guard_push(a,event,env,head,parent,diff,workflow_hashes):
    required={'schema','approved_scope','repository_id','ref','parent_sha','workflow_path','workflow_sha256','nonce','bundle_sha256','preparation_reference_sha256','runner','zero_cost','no_acl_changes','allow_runner_ca_bundle','approved_at','source_reference_sha256'}
    require(set(a)==required and a['schema']=='p1b-r2-apt-only-push-reservation-v1','approval_schema')
    require(a['preparation_reference_sha256']==REFERENCE,'preparation_reference')
    require(a['approved_scope']=='apt_only' and a['zero_cost'] is True and a['no_acl_changes'] is True and a['allow_runner_ca_bundle'] is True,'approval_scope')
    require(a['repository_id']==REPO_ID==env.get('GITHUB_REPOSITORY_ID') and event.get('repository',{}).get('private') is False and str(event['repository']['id'])==REPO_ID,'public_repository')
    require(a['ref']==REF==event.get('ref')==env.get('GITHUB_REF') and env.get('GITHUB_EVENT_NAME')=='push' and env.get('GITHUB_RUN_ATTEMPT')=='1','run_context')
    require(event.get('created') is False and event.get('deleted') is False and event.get('forced') is False,'push_kind')
    require(re.fullmatch(r'[0-9a-f]{40}',a['parent_sha']) and event.get('before')==a['parent_sha'] and parent==a['parent_sha'],'parent_binding')
    require(re.fullmatch(r'[0-9a-f]{40}',head) and head==event.get('after')==env.get('GITHUB_SHA')==env.get('GITHUB_WORKFLOW_SHA') and head!=parent,'head_binding')
    require(diff==['A\t'+RESERVATION],'reservation_only')
    repo=event['repository'].get('full_name','')
    require(re.fullmatch(r'[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+',repo) and repo==env.get('GITHUB_REPOSITORY'),'repository_name')
    require(a['workflow_path']==WORKFLOW and env.get('GITHUB_WORKFLOW_REF')==repo+'/'+WORKFLOW+'@'+REF and workflow_hashes==[a['workflow_sha256']]*2,'workflow_binding')
    require(a['runner']=='ubuntu-24.04-x64-standard' and env.get('RUNNER_OS')=='Linux' and env.get('RUNNER_ARCH')=='X64','runner')
    require(not any(env.get(k) for k in ('http_proxy','https_proxy','all_proxy','HTTP_PROXY','HTTPS_PROXY','ALL_PROXY')),'controlled_proxy_requires_separate_approval')
    require(re.fullmatch(r'[0-9a-f]{32}',a['nonce']) and all(re.fullmatch(r'[0-9a-f]{64}',a[k]) for k in ('source_reference_sha256','bundle_sha256','workflow_sha256','preparation_reference_sha256')),'approval_binding')
    require(re.fullmatch(r'20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z',a['approved_at']),'approved_at')
    run=env.get('GITHUB_RUN_ID',''); require(re.fullmatch(r'[0-9]{1,20}',run),'runtime_run_id')
    return {**a,'source_sha':head,'run_id':run,'run_attempt':1,'repository_name':repo,'workflow_ref':env['GITHUB_WORKFLOW_REF'],'workflow_sha':head}
def authorize(path,sha):
    # Independent operator must reserve the exact update BEFORE pushing B.
    # Local validation binds that reservation; it does not authenticate user approval.
    require(re.fullmatch(r'[0-9a-f]{64}',sha) and digest(path)==sha,'approval_digest')
    a=read_json(path,8192)
    checkout=Path(os.environ['GITHUB_WORKSPACE']).resolve()
    require(path.resolve()==checkout/RESERVATION,'reservation_path')
    def git(*args):
        p=subprocess.run(['/usr/bin/git','-C',str(checkout),*args],check=True,capture_output=True,timeout=10)
        require(len(p.stdout)<=1024*1024,'git_output')
        return p.stdout
    head=git('rev-parse','HEAD').decode().strip()
    parents=git('show','-s','--format=%P',head).decode().split()
    require(len(parents)==1,'single_parent')
    parent=parents[0]
    diff=git('diff','--no-renames','--name-status',parent,head).decode().splitlines()
    require(git('show',head+':'+RESERVATION)==path.read_bytes(),'reservation_blob')
    hashes=[hashlib.sha256(git('show',x+':'+WORKFLOW)).hexdigest() for x in (parent,head)]
    event=read_json(Path(os.environ['GITHUB_EVENT_PATH']),128*1024)
    bound=guard_push(a,event,os.environ,head,parent,diff,hashes)
    require(a['preparation_reference_sha256']==REFERENCE,'preparation_reference')
    verify_bundle(a['bundle_sha256'])
    return bound

def mount(src,dst):
    require(src.is_dir() and not src.is_symlink() and ',' not in str(src),'mount_path')
    return ['--mount',f'type=bind,src={src},dst={dst},readonly']

def parse_inventory(text):
    result={}
    require(len(text.encode())<=1024*1024,'inventory_bound')
    for line in text.splitlines():
        parts=line.split('\t')
        require(len(parts)==4,'inventory_fields')
        pkg,version,arch,status=parts
        require(re.fullmatch(r'[a-z0-9][a-z0-9+.-]{0,127}',pkg) and re.fullmatch(r'[0-9a-zA-Z.+:~_-]{1,128}',version) and arch in ('amd64','all') and status=='install ok installed','inventory_row')
        require((pkg,arch) not in result,'inventory_duplicate')
        result[pkg,arch]=version
    require(result and len(result)<=2048,'inventory_size')
    return result

def serial_inventory(rows):
    return [{'package':pkg,'architecture':arch,'version':version} for (pkg,arch),version in sorted(rows.items())]

def lock_inventory(lock,base):
    expected=dict(base);seen=set()
    for row in lock['packages']:
        key=(row['package'],row['architecture']);version=row['version']
        require(key not in seen and key[1] in ('amd64','all') and re.fullmatch(r'[a-z0-9][a-z0-9+.-]{0,127}',key[0]) and re.fullmatch(r'[0-9a-zA-Z.+:~_-]{1,128}',version),'lock_row')
        require(not any(p==key[0] and ar!=key[1] for p,ar in expected),'architecture_transition')
        require(expected.get(key)!=version,'lock_already_installed')
        seen.add(key);expected[key]=version
    require(seen,'lock_empty')
    return expected

def verify_context(build,lock):
    expected={r['name']:(r['sha256'],r['bytes']) for r in lock['packages']}
    actual={p.name for p in (build/'debs').iterdir()}
    require(actual==set(expected) and len(expected)==len(lock['packages']),'context_inventory')
    for p in (build/'debs').iterdir():
        sha,size=expected[p.name]
        require(p.is_file() and not p.is_symlink() and re.fullmatch(r'[a-zA-Z0-9_+.%~-]+\.deb',p.name) and p.stat().st_size==size and digest(p)==sha,'context_digest')
    require({p.name for p in build.iterdir()}=={'debs','Dockerfile','debs.sha256','apt-seeds.txt','install-locked.sh','verify-simulation.awk','prep-guards.sh'},'context_root_inventory')
    for p in build.iterdir():
        require(not p.is_symlink(),'context_symlink')
    require((build/'debs.sha256').read_text()==''.join(r['sha256']+'  '+r['name']+'\n' for r in lock['packages']),'context_manifest')
    for f in ('apt-seeds.txt','install-locked.sh','verify-simulation.awk','prep-guards.sh'):
        require(digest(build/f)==digest(HERE/f),'context_recipe')
    require(digest(build/'Dockerfile')==digest(HERE/'Dockerfile.runtime'),'context_recipe')
    # Full canonical context inventory incl. directory/file modes, paths and
    # bytes. No mutation while validating, so recheck catches mode changes.
    rows=[]
    for p in sorted(build.rglob('*'),key=lambda p:p.relative_to(build).as_posix()):
        require(not p.is_symlink() and (p.is_file() or p.is_dir()),'context_symlink')
        row={'path':p.relative_to(build).as_posix(),'mode':p.stat().st_mode&0o7777,'kind':'directory' if p.is_dir() else 'file'}
        if p.is_file():row.update(bytes=p.stat().st_size,sha256=digest(p))
        rows.append(row)
    return hashlib.sha256(json.dumps(rows,sort_keys=True,separators=(',',':')).encode()).hexdigest()

def verify_lock_bindings(lock,keyring,base_packages):
    for key,path in [('seeds_sha256',HERE/'apt-seeds.txt'),('keyring_sha256',keyring),('base_packages_sha256',base_packages)]:
        require(path.is_file() and not path.is_symlink() and lock.get(key)==digest(path),'apt_lock_input_binding')

EXPECTED_LOCK_SHA='85bd7c5c370bb1082cb910ca6f02ff2550e575da7721af2fce008b7b9ab13082'
EXPECTED_BASE_SHA='5e65a05a59225422a41f030d39ed437b8a481d8ff83e65598266323011712d70'
EXPECTED_BASE_IMAGE='sha256:6226d003cc97b3276d3822186efd8a17356b0c186e7210dd1fd8fc71d2ec1969'
def verify_expected_lock(new,base_inventory,base_id):
    historical=HERE/'expected-apt-lock.json'
    require(digest(historical)==EXPECTED_LOCK_SHA,'expected_lock_pin')
    old=read_json(historical)
    for key in ('schema','snapshot','keyring_sha256','base_packages_sha256','seeds_sha256','release'):
        require(new.get(key)==old.get(key),'expected_lock_binding')
    def index_rows(lock):
        return sorted((r['suite'],r['meta'],r['uncompressed_sha256'],r['uncompressed_bytes']) for r in lock['indexes'])
    require(index_rows(new)==index_rows(old),'expected_lock_indexes')
    # Apt-cache presentation hashes can differ but are non-authoritative.
    # Reverify all 109 exact package bytes and signed stanza/index identities.
    def package_rows(lock):
        return sorted((r['package'],r['version'],r['architecture'],r['name'],r['sha256'],r['bytes'],
                       json.dumps(sorted(r['signed_indexes'],key=lambda e:(e['suite'],e['meta'])),sort_keys=True,separators=(',',':'))) for r in lock['packages'])
    require(len(new['packages'])==109 and package_rows(new)==package_rows(old),'expected_lock_packages')
    require(base_id==EXPECTED_BASE_IMAGE and hashlib.sha256((json.dumps(serial_inventory(base_inventory),sort_keys=True,separators=(',',':'))+'\n').encode()).hexdigest()==EXPECTED_BASE_SHA,'expected_base_pin')

def write_json_atomic(path,value):
    # Exact fresh file only. No evidence on partial writes. Temp file is
    # removed even on failure, not included in an artifact.
    require(not path.exists() and not path.is_symlink(),'evidence_collision')
    tmp=path.with_name('.'+path.name+'.tmp')
    try:
        with tmp.open('x') as f:
            f.write(json.dumps(value,separators=(',',':'),sort_keys=True)+'\n')
            f.flush();os.fsync(f.fileno())
        require(not path.exists() and not path.is_symlink(),'evidence_collision')
        tmp.rename(path)
    finally:
        if tmp.exists():tmp.unlink()

def verify_runtime_result(evidence,expected,expected_sha,build_completed,inventory_observed,image_id,context_sha):
    require(build_completed is True and inventory_observed is True and isinstance(expected,dict),'runtime_flags')
    keys={'schema','source_sha','nonce','base_descriptor','base_image_id','image_id','apt_checkpoint_sha256','apt_lock_sha256','installed_inventory_sha256','build_context_sha256','qualification','gate_effect','apk','emulator'}
    require(set(expected)==keys and expected['schema']=='p1b-r2-apt-runtime-lock-v1' and expected['base_descriptor']==OCI and expected['qualification']=='not_established' and expected['gate_effect']=='none' and expected['apk']=='not_built' and expected['emulator']=='not_run','runtime_lock_shape')
    require(re.fullmatch(r'[a-f0-9]{40}',expected['source_sha']) and re.fullmatch(r'[a-f0-9]{32}',expected['nonce']) and all(re.fullmatch(r'sha256:[a-f0-9]{64}',expected[k]) for k in ('base_image_id','image_id')),'runtime_lock_identity')
    require(expected['image_id']==image_id and expected['build_context_sha256']==context_sha and all(re.fullmatch(r'[a-f0-9]{64}',expected[k]) for k in ('apt_checkpoint_sha256','apt_lock_sha256','installed_inventory_sha256','build_context_sha256')),'runtime_lock_binding')
    verify_checkpoint(evidence)
    for key,name in [('apt_checkpoint_sha256','apt-checkpoint.json'),('apt_lock_sha256','apt-lock.json'),('installed_inventory_sha256','installed-inventory.json')]:
        path=evidence/name
        require(path.is_file() and not path.is_symlink() and path.stat().st_size<=16*1024*1024 and digest(path)==expected[key],'runtime_lock_digest')
    installed=read_json(evidence/'installed-inventory.json')
    require(isinstance(installed,list) and installed and all(isinstance(r,dict) and set(r)=={'package','architecture','version'} and r['architecture'] in ('amd64','all') and re.fullmatch(r'[a-z0-9][a-z0-9+.-]{0,127}',r['package']) and re.fullmatch(r'[0-9a-zA-Z.+:~_-]{1,128}',r['version']) for r in installed),'runtime_inventory_shape')
    keys_order=[(r['package'],r['architecture']) for r in installed]
    require(keys_order==sorted(set(keys_order)),'runtime_inventory_shape')
    path=evidence/'final-lock.json'
    actual=read_json(path)
    require(actual==expected and digest(path)==expected_sha,'runtime_final_roundtrip')
    return expected_sha

def checkpoint_manifest(evidence,names):
    require(set(p.name for p in evidence.iterdir())==set(names),'checkpoint_inventory')
    # Fixed size-bound public JSON only, no arbitrary logs/bytes.
    for name in names:
        require(name in ('apt-lock.json','base-inventory.json','apt-checkpoint.json') and (evidence/name).stat().st_size<=16*1024*1024,'checkpoint_file')
    (evidence/'apt-checkpoint.sha256').write_text(''.join(digest(evidence/n)+'  '+n+'\n' for n in sorted(names)))

def verify_checkpoint(evidence):
    names=('apt-lock.json','apt-checkpoint.json','base-inventory.json')
    require((evidence/'apt-checkpoint.sha256').read_text()==''.join(digest(evidence/n)+'  '+n+'\n' for n in sorted(names)),'checkpoint_changed')

def prepare(h,approval,evidence):
    root=h.stage
    h.stage_marker='pinned_oci_base'
    base='docker.io/library/ubuntu@'+OCI
    h.docker(['pull','--platform','linux/amd64',base],timeout=240)
    base_i=json.loads(h.docker(['image','inspect',base]))[0]
    require(re.fullmatch(r'sha256:[a-f0-9]{64}',base_i['Id']) and base_i['Os']=='linux' and base_i['Architecture']=='amd64' and any(x.endswith('@'+OCI) for x in base_i['RepoDigests']),'base_identity')
    keyring=root/'base-keyring.gpg'
    basecid=h.create(['--network','none','--entrypoint','/bin/true',base])
    h.docker(['cp',basecid+':/usr/share/keyrings/ubuntu-archive-keyring.gpg',str(keyring)])
    # Measure base CA presence by a separate read-only container command;
    # absence is distinct from any Docker copy failure.
    h.remove(basecid)
    ca_probe=h.create(['--network','none','--read-only','--entrypoint','/bin/sh',base,'-c',
        'if [ -s /etc/ssl/certs/ca-certificates.crt ]; then sha256sum /etc/ssl/certs/ca-certificates.crt; else echo absent; fi'])
    h.docker(['start','-a',ca_probe]);require(json.loads(h.docker(['inspect',ca_probe]))[0]['State']['ExitCode']==0,'base_ca_probe')
    ca_stdout=h.docker(['logs',ca_probe]);h.remove(ca_probe)
    require(ca_stdout=='absent' or re.fullmatch(r'[0-9a-f]{64}  /etc/ssl/certs/ca-certificates.crt',ca_stdout),'base_ca_probe_output')
    h.stage_marker='apt_public_inputs'
    apt_inputs=root/'apt-inputs';apt_inputs.mkdir(mode=0o700)
    for f in ('apt-download.sh','apt-seeds.txt'):shutil.copyfile(HERE/f,apt_inputs/f)
    # Public runner CA bundle fallback only if scope specifically covers it;
    # never mount host /etc. Copy bytes of trusted, root-owned regular file.
    if approval['allow_runner_ca_bundle']:
        ca=Path('/etc/ssl/certs/ca-certificates.crt');st=ca.lstat()
        require(ca.is_file() and not ca.is_symlink() and st.st_uid==0 and not st.st_mode&0o022 and st.st_size<=2*1024*1024,'runner_ca_untrusted')
        copy=apt_inputs/'runner-ca.pem';shutil.copyfile(ca,copy)
        require(digest(ca)==digest(copy),'runner_ca_changed')
        (apt_inputs/'runner-ca.sha256').write_text(digest(copy)+'  runner-ca.pem\n')
    # Trusted public-source preparation only, never candidate execution.
    # Bind inputs need only read traversal inside this disposable container.
    # Expose this directory, not the runner home or stage parent.
    apt_inputs.chmod(0o755)
    for f in apt_inputs.iterdir(): f.chmod(0o644)
    expected_ca=('authorized_runner_public_bundle '+digest(apt_inputs/'runner-ca.pem') if ca_stdout=='absent' else 'base '+ca_stdout.split()[0])
    h.stage_marker='apt_acquisition'
    aptcid=h.create(['--network','bridge','--security-opt','no-new-privileges:true',
                     *mount(apt_inputs,'/inputs'),'--entrypoint','/bin/bash',base,'/inputs/apt-download.sh'])
    h.docker(['start','-a',aptcid],timeout=480)
    require(json.loads(h.docker(['inspect',aptcid]))[0]['State']['ExitCode']==0,'apt_container_exit')
    aptout=root/'apt';aptout.mkdir(mode=0o700)
    h.docker(['cp',aptcid+':/r2-out/.',str(aptout)])
    h.remove(aptcid)
    require((aptout/'ca-binding.txt').read_text().strip()==expected_ca,'ca_independent_binding')
    h.stage_marker='apt_signature_lock'
    lockdir=root/'apt-verified'
    h.cmd(['/usr/bin/python3',str(HERE/'apt_lock.py'),str(aptout),str(keyring),str(lockdir)])
    h.stage_marker='apt_base_inventory'
    libs=read_json(lockdir/'apt-lock.json')
    verify_lock_bindings(libs,keyring,aptout/'base-packages.tsv')
    # Independent exact base inventory: pinned base distinct from acquisition container.
    base_config=h.create(['--network','none','--read-only','--entrypoint','/usr/bin/dpkg-query',base,
                       '-W',r'-f=${Package}\t${Version}\t${Architecture}\t${Status}\n'])
    h.docker(['start','-a',base_config]);require(json.loads(h.docker(['inspect',base_config]))[0]['State']['ExitCode']==0,'base_inventory_exit')
    base_inventory=parse_inventory(h.docker(['logs',base_config]));h.remove(base_config)
    require(base_inventory==parse_inventory((aptout/'base-packages.tsv').read_text()),'base_inventory_changed')
    verify_expected_lock(libs,base_inventory,base_i['Id'])
    expected=lock_inventory(libs,base_inventory)
    # Publish only sanitized authenticated public metadata/checkpoint BEFORE build.
    shutil.copyfile(lockdir/'apt-lock.json',evidence/'apt-lock.json')
    write_json(evidence/'base-inventory.json',serial_inventory(base_inventory))
    checkpoint={'schema':'p1b-r2-apt-checkpoint-v1','source_sha':approval['source_sha'],'nonce':approval['nonce'],
        'base_descriptor':OCI,'base_image_id':base_i['Id'],'ca_source':expected_ca.split()[0],'ca_sha256':expected_ca.split()[1],
        'apt_lock_sha256':digest(evidence/'apt-lock.json'),'base_inventory_sha256':digest(evidence/'base-inventory.json'),
        'locked_package_count':len(libs['packages']),'historical_lock_sha256':EXPECTED_LOCK_SHA,'apt_verified':True,'runtime_image_built':False}
    write_json(evidence/'apt-checkpoint.json',checkpoint)
    checkpoint_manifest(evidence,('apt-lock.json','base-inventory.json','apt-checkpoint.json'))
    h.stage_marker='offline_runtime_context'
    build=root/'docker-context';build.mkdir(mode=0o700)
    (build/'debs').mkdir(mode=0o755)
    debsrc=aptout/'debs'
    require(debsrc.is_dir() and not debsrc.is_symlink() and {p.name for p in debsrc.iterdir()}=={r['name'] for r in libs['packages']},'context_inventory')
    for row in libs['packages']:
        f=debsrc/row['name']
        require(re.fullmatch(r'[a-zA-Z0-9_+.%~-]+\.deb',f.name) and f.is_file() and not f.is_symlink() and f.stat().st_size==row['bytes'] and digest(f)==row['sha256'],'context_digest')
        dest=build/'debs'/f.name;shutil.copyfile(f,dest);dest.chmod(0o644)
    for src,dst in [(lockdir/'debs.sha256',build/'debs.sha256'),(HERE/'apt-seeds.txt',build/'apt-seeds.txt'),(HERE/'Dockerfile.runtime',build/'Dockerfile'),(HERE/'install-locked.sh',build/'install-locked.sh'),(HERE/'verify-simulation.awk',build/'verify-simulation.awk'),(HERE/'prep-guards.sh',build/'prep-guards.sh')]:
        shutil.copyfile(src,dst)
    # Exact lock set, bytes and types, no extras.
    h.context_sha256=verify_context(build,libs)
    verify_checkpoint(evidence)
    h.stage_marker='offline_runtime_tag_precheck'
    tag='integratech-r2-apt-local:'+approval['nonce']
    require(tag not in h.docker(['image','ls','--format','{{.Repository}}:{{.Tag}}']).splitlines(),'image_tag_collision');h.runtime_tag=tag
    require(json.loads(h.docker(['image','inspect',base]))[0]['Id']==base_i['Id'],'base_changed')
    h.stage_marker='offline_runtime_build_execute'
    pc=h.cmd(['/usr/bin/docker','--host','unix:///var/run/docker.sock','build','--progress=plain','--platform','linux/amd64','--network','none','--pull=false','--no-cache','--tag',tag,str(build)],timeout=360,check=False)
    h.diagnostic=classify(pc.stdout,pc.stderr,pc.returncode)
    require(pc.returncode==0,'offline_build_nonzero');h.build_completed=True
    h.stage_marker='offline_runtime_image_inspect'
    image=json.loads(h.docker(['image','inspect',tag]))[0]['Id']
    require(re.fullmatch(r'sha256:[a-f0-9]{64}',image) is not None,'final_image_id');h.runtime_image=image
    require(verify_context(build,libs)==h.context_sha256,'context_changed_after_build')
    require(json.loads(h.docker(['image','inspect',base]))[0]['Id']==base_i['Id'],'base_changed')
    h.stage_marker='offline_runtime_inventory'
    installed=root/'installed-libs.tsv';c=h.create(['--network','none','--read-only','--entrypoint','/usr/bin/dpkg-query',image,
                       '-W',r'-f=${Package}\t${Version}\t${Architecture}\t${Status}\n'])
    h.docker(['start','-a',c]);require(json.loads(h.docker(['inspect',c]))[0]['State']['ExitCode']==0,'runtime_inventory_exit')
    actual=parse_inventory(h.docker(['logs',c]));h.remove(c)
    require(actual==expected,'runtime_inventory_mismatch');h.inventory_observed=True
    write_json_atomic(evidence/'installed-inventory.json',serial_inventory(actual))
    require(read_json(evidence/'installed-inventory.json')==serial_inventory(actual),'runtime_inventory_roundtrip')
    final={'schema':'p1b-r2-apt-runtime-lock-v1','source_sha':approval['source_sha'],'nonce':approval['nonce'],
           'base_descriptor':OCI,'base_image_id':base_i['Id'],'image_id':image,
           'apt_checkpoint_sha256':digest(evidence/'apt-checkpoint.json'),'apt_lock_sha256':digest(evidence/'apt-lock.json'),
           'installed_inventory_sha256':digest(evidence/'installed-inventory.json'),'build_context_sha256':h.context_sha256,
           'qualification':'not_established','gate_effect':'none','apk':'not_built','emulator':'not_run'}
    verify_checkpoint(evidence)
    write_json_atomic(evidence/'final-lock.json',final)
    h.final_expected=final;h.final_sha256=digest(evidence/'final-lock.json')
    verify_runtime_result(evidence,h.final_expected,h.final_sha256,h.build_completed,h.inventory_observed,h.runtime_image,h.context_sha256)
    return final

def main():
    p=argparse.ArgumentParser();p.add_argument('--approval',type=Path,required=True);p.add_argument('--approval-sha256',required=True);p.add_argument('--evidence',type=Path,required=True)
    args=p.parse_args();a=authorize(args.approval,args.approval_sha256)
    runner=Path(os.environ['RUNNER_TEMP']).resolve();evidence=args.evidence
    require(evidence==runner/'native-android-apt-r4-evidence' and not evidence.exists() and not evidence.is_symlink(),'evidence_path')
    evidence.mkdir(mode=0o700)
    root=Path(tempfile.mkdtemp(prefix='integratech-r2-apt-',dir=runner))
    h=Host(root);result={'schema':'p1b-r2-apt-only-v1','nonce':a['nonce'],'run_id':a['run_id'],
        'source_sha':a['source_sha'],'parent_sha':a['parent_sha'],'authorization_sha256':args.approval_sha256,
        'approved_scope':'apt_only','repository_id':REPO_ID,'run_attempt':1,'workflow_ref':a['workflow_ref'],
        'workflow_sha':a['workflow_sha'],'workflow_blob_sha256':a['workflow_sha256'],
        'invocation_uri':'https://github.com/'+a['repository_name']+'/actions/runs/'+a['run_id']+'/attempts/1',
        'bundle_sha256':a['bundle_sha256'],'preparation_reference_sha256':REFERENCE,
        'apt_verified':False,'runtime_image_built':False,'runtime_inventory_verified':False,
        'sdk_jdk':'not_acquired','apk':'not_built','emulator':'not_run','lab_qualification':'not_established',
        'product':'not_tested','gate_effect':'none','physical_device':'not_tested','root_host_trust':'not_established',
        'stage':'preparation','status':'blocked','cleanup':'not_confirmed',
        'cleanup_scope':'owned_containers_inputs_runtime_tag; base_and_build_cache_retire_with_disposable_runner'}
    try:
        verify_bundle(a['bundle_sha256'])
        final=prepare(h,a,evidence)
        verify_bundle(a['bundle_sha256'])
        result['status']='prepared_dependencies_only';result['stage']='apt_runtime_prepared'
        result['final_lock_sha256']=verify_runtime_result(evidence,h.final_expected,h.final_sha256,h.build_completed,h.inventory_observed,h.runtime_image,h.context_sha256)
    except Exception as exc:
        result['stage']=h.stage_marker;result['reason_code']=reason_code(exc)
        result['reason_type']=type(exc).__name__ if type(exc).__name__ in ('ValueError','TimeoutExpired','OSError','FileNotFoundError','CalledProcessError','JSONDecodeError') else 'Other'
    finally:
        if (evidence/'apt-checkpoint.sha256').is_file():
            try:
                verify_checkpoint(evidence)
                result['apt_verified']=True;result['apt_checkpoint_sha256']=digest(evidence/'apt-checkpoint.json')
            except Exception:
                result['status']='blocked';result['reason_code']='checkpoint_changed'
        if h.diagnostic is not None:result['build_diagnostic']=h.diagnostic
        result['runtime_image_built']=h.build_completed and h.runtime_image is not None
        if result['apt_verified'] and h.final_expected is not None:
            try:
                result['final_lock_sha256']=verify_runtime_result(evidence,h.final_expected,h.final_sha256,h.build_completed,h.inventory_observed,h.runtime_image,h.context_sha256)
                result['runtime_inventory_verified']=True
            except Exception:
                result['status']='blocked';result['reason_code']='runtime_final_roundtrip';result.pop('final_lock_sha256',None)
        if not result['runtime_inventory_verified']:
            result['status']='blocked';result.pop('final_lock_sha256',None)
        clean=h.cleanup() and not h.uncertain
        if clean:
            try:
                if h.runtime_tag:
                    tag=h.runtime_tag
                    if h.runtime_image is None:require(tag not in h.docker(['image','ls','--format','{{.Repository}}:{{.Tag}}']).splitlines(),'image_cleanup_unknown')
                    else:
                        require(json.loads(h.docker(['image','inspect',tag]))[0]['Id']==h.runtime_image,'image_cleanup_identity')
                        h.docker(['image','rm',tag])
                        require(tag not in h.docker(['image','ls','--format','{{.Repository}}:{{.Tag}}']).splitlines(),'image_tag_cleanup')
                require(root.parent==runner and root.name.startswith('integratech-r2-apt-') and not root.is_symlink(),'cleanup_path')
                shutil.rmtree(root);require(not root.exists(),'stage_cleanup')
            except Exception:clean=False
        result['cleanup']='confirmed' if clean else 'inconclusive'
        if not clean:result['status']='blocked';result.setdefault('reason_code','cleanup_inconclusive')
        write_json(evidence/'subject.json',result)
        (evidence/'SHA256SUMS').write_text(''.join(digest(f)+'  '+f.name+'\n' for f in sorted(evidence.iterdir()) if f.name!='SHA256SUMS'))
        print('R2 apt-only evidence status='+result['status'])
        if result['status']=='blocked':raise SystemExit(2)
if __name__=='__main__':main()
