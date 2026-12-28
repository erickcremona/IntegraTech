#!/usr/bin/env python3
"""PROPOSED trustworthy host controller. Do not invoke without actual owner approval.
Local validation checks correlation, not authority. No remote write/attestation.
"""
import argparse,hashlib,ipaddress,json,os,re,selectors,shutil,socket,subprocess,tempfile,threading,time,sys
sys.dont_write_bytecode=True
from pathlib import Path
from xml.etree import ElementTree as ET
from extract_locked import digest,require,tree_manifest,OCI,PARTIAL_SHA

HERE=Path(__file__).resolve().parent
REPO_ID='1443091622'; TARGET='org.integratech.qa.counter.r2'; OBSERVER='org.integratech.qa.observer.r2'
MAX_OUTPUT=256*1024

REASON_CODES=frozenset(('cleanup_inconclusive','apk_manifest', 'apk_manifest_coverage', 'apk_output_set', 'approval_binding', 'approval_digest', 'approval_schema', 'approval_scope', 'approved_at', 'apt_container_exit', 'apt_installed_version', 'base_ca_probe', 'base_ca_probe_output', 'base_changed', 'base_identity', 'bundle_bytes', 'bundle_inventory', 'bundle_manifest', 'ca_independent_binding', 'cleanup_container', 'cleanup_identity', 'cleanup_path', 'cleanup_process', 'command_failed', 'command_output_limit', 'command_timeout', 'container_controls', 'container_id', 'container_identity', 'container_user_or_apparmor', 'controlled_proxy_requires_separate_approval', 'devices', 'elf_path', 'evidence_path', 'exec_identity', 'final_image_id', 'fixture_manifest', 'foreign_container', 'git_output', 'head_binding', 'image_cleanup_identity', 'image_cleanup_unknown', 'image_tag_cleanup', 'image_tag_collision', 'input_tree_changed', 'json_input', 'mount_path', 'mounts', 'namespace', 'parent_binding', 'partial_lock', 'public_repository', 'push_kind', 'repository_name', 'reservation_blob', 'reservation_only', 'reservation_path', 'run_context', 'runner', 'runner_ca_changed', 'runner_ca_untrusted', 'runner_uid', 'runtime_run_id', 'security_opt', 'signer_distinct', 'single_parent', 'stage_cleanup', 'stdin_not_supported', 'workflow_binding'))
def reason_code(exc):
    return str(exc) if type(exc) is ValueError and str(exc) in REASON_CODES else 'unknown'

def write_json(path,value):
    path.write_text(json.dumps(value,separators=(',',':'),sort_keys=True)+'\n')
def read_json(path,limit=16*1024*1024):
    require(path.is_file() and not path.is_symlink() and path.stat().st_size<=limit,'json_input')
    return json.loads(path.read_text())
def tree_sha(root):
    return hashlib.sha256(json.dumps(tree_manifest(root),separators=(',',':'),sort_keys=True).encode()).hexdigest()

class Host:
    def __init__(self,stage):
        self.stage=stage
        config=stage/'docker-config';config.mkdir(mode=0o700)
        home=stage/'home';home.mkdir(mode=0o700)
        self.env={'PATH':'/usr/sbin:/usr/bin:/sbin:/bin','LC_ALL':'C','HOME':str(home),
                  'DOCKER_CONFIG':str(config),'RUNNER_TEMP':os.environ['RUNNER_TEMP'],'PYTHONDONTWRITEBYTECODE':'1'}
        self.stage_marker='setup';self.containers=[];self.owned_inputstages=[];self.uncertain=False;self.runtime_tag=None;self.runtime_image=None
    def cmd(self,args,timeout=45,check=True,input=None,limit=MAX_OUTPUT):
        # Pipe streams drained concurrently with time and byte caps. Do not
        # allow captured emulator output to grow without bound.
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
        cid=self.docker(['create',*opts]);require(re.fullmatch(r'[0-9a-f]{64}',cid) is not None,'container_id')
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

REF='refs/heads/dot/native-android-preparation-r2'
RESERVATION='.github/relay/native-android-preparation-r2-reservation.json'
WORKFLOW='.github/workflows/native-android-preparation-r2.yml'
def guard_push(a,event,env,head,parent,diff,workflow_hashes):
    required={'schema','approved_scope','repository_id','ref','parent_sha','workflow_path','workflow_sha256','nonce','bundle_sha256','archive_lock_sha256','fixture_manifest_sha256','runner','zero_cost','no_acl_changes','allow_runner_ca_bundle','approved_at','source_reference_sha256'}
    require(set(a)==required and a['schema']=='p1b-r2-prep-push-reservation-v1','approval_schema')
    require(a['approved_scope']=='prepare_only' and a['zero_cost'] is True and a['no_acl_changes'] is True and a['allow_runner_ca_bundle'] is True,'approval_scope')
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
    require(re.fullmatch(r'[0-9a-f]{32}',a['nonce']) and all(re.fullmatch(r'[0-9a-f]{64}',a[k]) for k in ('source_reference_sha256','bundle_sha256','workflow_sha256','archive_lock_sha256','fixture_manifest_sha256')),'approval_binding')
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
    require(a['archive_lock_sha256']==PARTIAL_SHA and digest(HERE/'archive-lock.partial.json')==PARTIAL_SHA,'partial_lock')
    require(a['fixture_manifest_sha256']==digest(HERE/'fixture/SHA256SUMS'),'fixture_manifest')
    verify_bundle(a['bundle_sha256'])
    return bound

def mount(src,dst):
    require(src.is_dir() and not src.is_symlink() and ',' not in str(src),'mount_path')
    return ['--mount',f'type=bind,src={src},dst={dst},readonly']

def hermetic_options(h,image,inputs,fixture):
    uid=os.getuid();gid=os.getgid();require(uid>0,'runner_uid')
    opts=['--network','none','--read-only','--user',f'{uid}:{gid}','--cap-drop','ALL',
          '--security-opt','no-new-privileges:true','--memory','4g',
          '--memory-swap','4g','--cpus','3','--pids-limit','768',
          '--shm-size','256m','--ulimit','nofile=4096:4096','--log-opt','max-size=1m','--log-opt','max-file=1',
          '--tmpfs','/tmp:rw,nosuid,nodev,noexec,size=256m,mode=1777',
          '--tmpfs',f'/work:rw,nosuid,nodev,noexec,size=1g,uid={uid},gid={gid},mode=0700',
          '--env','HOME=/work/home','--env','ANDROID_USER_HOME=/work/android-home',
                    '--env','ANDROID_HOME=/opt/sdk','--env','ANDROID_SDK_ROOT=/opt/sdk',
          '--env','PATH=/opt/sdk/platform-tools:/opt/jdk/bin:/usr/bin:/bin']
    opts+=mount(inputs/'sdk','/opt/sdk')+mount(inputs/'jdk','/opt/jdk')+mount(HERE,'/scripts')
    opts+=mount(fixture,'/fixture')
    return opts+['--entrypoint','/bin/sleep',image,'900']

def check_container(h,cid,image):
    i=json.loads(h.docker(['inspect',cid]))[0];c=i['HostConfig']
    require(i['Id']==cid and i['Image']==image and i['State']['Running'],'container_identity')
    require(c['NetworkMode']=='none' and c['ReadonlyRootfs'] and not c['Privileged'] and c['CapDrop']==['ALL']
            and not c['CapAdd'] and 'no-new-privileges:true' in c['SecurityOpt'] and not c['PortBindings']
            and c['PidsLimit']==768 and c['NanoCpus']==3000000000
            and c['Memory']==4*1024**3 and c['MemorySwap']==c['Memory'],'container_controls')
    require(i['Config']['User'].split(':')[0]==str(os.getuid()) and i.get('AppArmorProfile') not in (None,'','unconfined'),'container_user_or_apparmor')
    require(c['SecurityOpt']==['no-new-privileges:true'],'security_opt')
    require(c['PidMode']!='host' and c['IpcMode']!='host' and c['UTSMode']!='host'
            and c['UsernsMode']!='host' and not c['Binds'],'namespace')
    devices=c.get('Devices') or []
    require(devices==[],'devices')
    expected={'/opt/sdk','/opt/jdk','/scripts'}|{'/fixture'}
    actual={m['Destination'] for m in i['Mounts'] if m['Type']=='bind' and not m['RW']}
    require(actual==expected and all(m['Type']=='tmpfs' or (m['Type']=='bind' and not m['RW']) for m in i['Mounts']),'mounts')
    return True

def prepare(h,approval,approval_sha):
    root=h.stage; inputstage=Path(tempfile.mkdtemp(prefix='integratech-r2-prep-',dir=os.environ['RUNNER_TEMP']));h.owned_inputstages.append(inputstage)
    # Documented official public archive downloads only, exact hashes before extraction.
    h.stage_marker='archive_download_extract'
    h.cmd(['/usr/bin/python3',str(HERE/'extract_locked.py'),'--stage',str(inputstage),'--authorization-sha256',approval_sha],timeout=600)
    input_manifest=read_json(inputstage/'extracted-inputs.json')
    for name in ('sdk','jdk'):require(input_manifest[name]==tree_manifest(inputstage/name),'input_tree_changed')
    h.stage_marker='pinned_oci_base'
    base='docker.io/library/ubuntu@'+OCI
    h.docker(['pull','--platform','linux/amd64',base],timeout=240)
    base_i=json.loads(h.docker(['image','inspect',base]))[0]
    require(base_i['Os']=='linux' and base_i['Architecture']=='amd64' and any(x.endswith('@'+OCI) for x in base_i['RepoDigests']),'base_identity')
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
    h.stage_marker='offline_runtime_build'
    build=root/'docker-context';build.mkdir(mode=0o700)
    shutil.copytree(aptout/'debs',build/'debs',symlinks=False)
    for src,dst in [(lockdir/'debs.sha256',build/'debs.sha256'),(HERE/'apt-seeds.txt',build/'apt-seeds.txt'),(HERE/'Dockerfile.runtime',build/'Dockerfile')]:
        shutil.copyfile(src,dst)
    tag='integratech-r2-local:'+approval['nonce']
    require(tag not in h.docker(['image','ls','--format','{{.Repository}}:{{.Tag}}']).splitlines(),'image_tag_collision');h.runtime_tag=tag
    h.docker(['build','--platform','linux/amd64','--network','none','--pull=false','--no-cache','--tag',tag,str(build)],timeout=360)
    image=json.loads(h.docker(['image','inspect',tag]))[0]['Id']
    require(re.fullmatch(r'sha256:[a-f0-9]{64}',image) is not None,'final_image_id');h.runtime_image=image
    require(json.loads(h.docker(['image','inspect',base]))[0]['Id']==base_i['Id'],'base_changed')
    h.stage_marker='runtime_inventory'
    installed=root/'installed-libs.tsv'; c=h.create(['--network','none','--entrypoint','/bin/true',image])
    h.docker(['cp',c+':/opt/r2-installed-packages.tsv',str(installed)]);h.remove(c)
    libs=read_json(lockdir/'apt-lock.json')
    installed_rows={(x.split('\t')[0],x.split('\t')[2]):x.split('\t')[1] for x in installed.read_text().splitlines()}
    require(all(installed_rows.get((r['package'],r['architecture']))==r['version'] for r in libs['packages']),'apt_installed_version')
    # Read ELF NEEDED without loading native libraries. This is an inventory,
    # not proof all dynamic runtime dependencies resolve or execute.
    elf=[]
    for name in ['sdk/platform-tools/adb','sdk/emulator/emulator','sdk/emulator/qemu/linux-x86_64/qemu-system-x86_64','sdk/build-tools/35.0.0/aapt','jdk/bin/java','jdk/bin/javac']:
        p=inputstage/name;require(p.is_file() and p.resolve().is_relative_to(inputstage),'elf_path')
        out=h.out(['/usr/bin/readelf','-d',str(p)])
        elf.append({'path':name,'sha256':digest(p),'needed':sorted(set(re.findall(r'\(NEEDED\).*?\[([^\]]+)\]',out)))})
    # Build trusted synthetic APKs under offline non-root isolation, no KVM.
    h.stage_marker='offline_fixture_compile_sign'
    c=h.create(hermetic_options(h,image,inputstage,fixture=HERE/'fixture'))
    h.docker(['start',c]);check_container(h,c,image)
    h.exec(c,['/bin/bash','/scripts/build-fixture.sh'],timeout=120)
    h.stage_marker='apk_manifest_check'
    apks=root/'apks';apks.mkdir(mode=0o700)
    h.docker(['cp',c+':/work/apks/.',str(apks)]);h.remove(c)
    require({p.name for p in apks.iterdir()}=={'target.apk','observer.apk','target.cert.sha256','observer.cert.sha256','SHA256SUMS'},'apk_output_set')
    entries=set()
    for row in (apks/'SHA256SUMS').read_text().splitlines():
        sha,sep,name=row.partition('  ');require(sep and name not in entries and name in {'target.apk','observer.apk','target.cert.sha256','observer.cert.sha256'} and sha==digest(apks/name),'apk_manifest')
        entries.add(name)
    require(entries=={'target.apk','observer.apk','target.cert.sha256','observer.cert.sha256'},'apk_manifest_coverage')
    cert1=(apks/'target.cert.sha256').read_text().strip();cert2=(apks/'observer.cert.sha256').read_text().strip()
    require(all(re.fullmatch(r'[a-f0-9]{64}',v) for v in (cert1,cert2)) and cert1!=cert2,'signer_distinct')
    h.stage_marker='final_lock'
    final={'schema':'p1b-r2-final-local-lock-v1','approval_sha256':approval_sha,'source_sha':approval['source_sha'],
           'nonce':approval['nonce'],'base_descriptor':OCI,'base_image_id':base_i['Id'],'image_id':image,
           'archive_lock_sha256':PARTIAL_SHA,'extracted_inputs_sha256':digest(inputstage/'extracted-inputs.json'),
           'sdk_tree_sha256':tree_sha(inputstage/'sdk'),'jdk_tree_sha256':tree_sha(inputstage/'jdk'),
           'apt_lock_sha256':digest(lockdir/'apt-lock.json'),'installed_packages_sha256':digest(installed),
           'ca_binding_sha256':digest(aptout/'ca-binding.txt'),'ca_source':expected_ca.split()[0],'ca_sha256':expected_ca.split()[1],
           'elf_inventory':elf,'fixture_manifest_sha256':approval['fixture_manifest_sha256'],
           'oracle_sha256':digest(HERE/'fixture/R2-FIXTURE-ORACLES.json'),
           'apk_manifest_sha256':digest(apks/'SHA256SUMS'),'target_apk_sha256':digest(apks/'target.apk'),
           'observer_apk_sha256':digest(apks/'observer.apk'),'target_cert_sha256':(apks/'target.cert.sha256').read_text().strip(),
           'observer_cert_sha256':(apks/'observer.cert.sha256').read_text().strip(),
           'qualification':'not_established','gate_effect':'none'}
    write_json(root/'final-lock.json',final)
    return inputstage,apks,final

def main():
    p=argparse.ArgumentParser();p.add_argument('--approval',type=Path,required=True);p.add_argument('--approval-sha256',required=True);p.add_argument('--evidence',type=Path,required=True)
    args=p.parse_args();a=authorize(args.approval,args.approval_sha256)
    runner=Path(os.environ['RUNNER_TEMP']).resolve()
    evidence=args.evidence
    require(evidence==runner/'native-android-preparation-r2-evidence' and not evidence.exists() and not evidence.is_symlink(),'evidence_path')
    evidence.mkdir(mode=0o700)
    root=Path(tempfile.mkdtemp(prefix='integratech-r2-controller-',dir=runner))
    h=Host(root);result={'schema':'p1b-r2-preparation-only-v1','nonce':a['nonce'],'run_id':str(a['run_id']),
        'source_sha':a['source_sha'],'parent_sha':a['parent_sha'],'approved_scope':'prepare_only','workflow_blob_sha256':a['workflow_sha256'],'authorization_sha256':args.approval_sha256,
        'repository_id':REPO_ID,'run_attempt':1,'workflow_ref':a['workflow_ref'],'workflow_sha':a['workflow_sha'],
        'invocation_uri':'https://github.com/'+a['repository_name']+'/actions/runs/'+a['run_id']+'/attempts/1',
        'bundle_sha256':a['bundle_sha256'],'archive_lock_sha256':PARTIAL_SHA,'fixture_manifest_sha256':a['fixture_manifest_sha256'],
        'lab_qualification':'not_established','product':'not_tested','gate_effect':'none',
        'physical_device':'not_tested','root_host_trust':'not_established','stage':'preparation','status':'blocked','cleanup':'not_confirmed','cleanup_scope':'owned_containers_inputs_APKs_keys_runtime_tag; base_and_build_cache_retire_with_disposable_runner'}
    inputstage=None
    try:
        verify_bundle(a['bundle_sha256'])
        inputstage,apks,lock=prepare(h,a,args.approval_sha256)
        verify_bundle(a['bundle_sha256'])
        shutil.copyfile(root/'final-lock.json',evidence/'final-lock.json')
        shutil.copyfile(root/'apt-verified'/'apt-lock.json',evidence/'apt-lock.json')
        result['final_lock_sha256']=digest(evidence/'final-lock.json')
        result['stage']='prepared_inputs_only';result['status']='prepared_not_qualified'
    except Exception as exc:
        # Closed reason: no raw exception, paths, secrets, app text or logs.
        result['stage']=h.stage_marker
        result['reason_code']=reason_code(exc)
        result['reason_type']=type(exc).__name__ if type(exc).__name__ in ('ValueError','TimeoutExpired','OSError','FileNotFoundError','CalledProcessError','JSONDecodeError') else 'Other'
    finally:
        clean=h.cleanup() and not h.uncertain
        # Only own paths; never remove input trees if resource liveness is
        # unknown. Record cleanup failure and retire disposable host.
        if clean:
            for path in h.owned_inputstages:
                try:
                    require(path.parent==Path(os.environ['RUNNER_TEMP']).resolve() and path.name.startswith('integratech-r2-prep-') and not path.is_symlink(),'cleanup_path')
                    shutil.rmtree(path);clean=clean and not path.exists()
                except Exception:clean=False
        if clean:
            tag='integratech-r2-local:'+a['nonce']
            try:
                if h.runtime_tag:
                    if h.runtime_image is None:require(tag not in h.docker(['image','ls','--format','{{.Repository}}:{{.Tag}}']).splitlines(),'image_cleanup_unknown')
                    else:
                        ident=json.loads(h.docker(['image','inspect',tag]))[0]['Id']
                        require(ident==h.runtime_image,'image_cleanup_identity')
                        h.docker(['image','rm',tag])
                        require(tag not in h.docker(['image','ls','--format','{{.Repository}}:{{.Tag}}']).splitlines(),'image_tag_cleanup')
                for entry in root.iterdir():
                    if entry.is_dir() and not entry.is_symlink():shutil.rmtree(entry)
                    else:entry.unlink()
                root.rmdir();require(not root.exists(),'stage_cleanup')
            except Exception:clean=False
        result['cleanup']='confirmed' if clean else 'inconclusive'
        if not clean:
            result['status']='blocked'
            result.setdefault('reason_code','cleanup_inconclusive')
        # No emulator or product execution path exists in this derivative.
        write_json(evidence/'subject.json',result)
        (evidence/'SHA256SUMS').write_text(''.join(digest(f)+'  '+f.name+'\n' for f in sorted(evidence.iterdir()) if f.name!='SHA256SUMS'))
        print('R2 evidence directory prepared; status='+result['status'])
        if result['status']=='blocked':raise SystemExit(2)
if __name__=='__main__':
    main()
