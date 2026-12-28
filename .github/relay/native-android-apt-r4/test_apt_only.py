import hashlib,tempfile,unittest,subprocess
from pathlib import Path
from controller import guard_push,REF,REPO_ID,RESERVATION,WORKFLOW,REFERENCE,parse_inventory,lock_inventory,verify_context,checkpoint_manifest,verify_checkpoint,HERE,reason_code
from apt_lock import cleartext_envelope, authenticated_release, canonical_pool_path
import datetime
class Guard(unittest.TestCase):
    def test_scoped_reservation(self):
        a={'schema':'p1b-r2-apt-only-push-reservation-v1','approved_scope':'apt_only','repository_id':REPO_ID,'ref':REF,'parent_sha':'a'*40,
        'workflow_path':WORKFLOW,'workflow_sha256':'b'*64,'nonce':'c'*32,'bundle_sha256':'d'*64,'preparation_reference_sha256':REFERENCE,
        'runner':'ubuntu-24.04-x64-standard','zero_cost':True,'no_acl_changes':True,'allow_runner_ca_bundle':True,
        'approved_at':'2026-12-28T15:00:00Z','source_reference_sha256':'1'*64}
        event={'repository':{'private':False,'id':int(REPO_ID),'full_name':'example/fixture'},'ref':REF,'created':False,'deleted':False,'forced':False,'before':'a'*40,'after':'b'*40}
        env={'GITHUB_REPOSITORY_ID':REPO_ID,'GITHUB_REPOSITORY':'example/fixture','GITHUB_REF':REF,'GITHUB_EVENT_NAME':'push','GITHUB_RUN_ATTEMPT':'1',
        'GITHUB_SHA':'b'*40,'GITHUB_WORKFLOW_SHA':'b'*40,'GITHUB_WORKFLOW_REF':'example/fixture/'+WORKFLOW+'@'+REF,'RUNNER_OS':'Linux','RUNNER_ARCH':'X64','GITHUB_RUN_ID':'1'}
        def go(diff=None):return guard_push(a,event,env,'b'*40,'a'*40,diff or ['A\t'+RESERVATION],['b'*64]*2)
        self.assertEqual(go()['source_sha'],'b'*40)
        for obj,key,value in [(a,'approved_scope','prepare_only'),(a,'preparation_reference_sha256','0'*64),(env,'GITHUB_RUN_ATTEMPT','2'),(event,'forced',True)]:
            old=obj[key];obj[key]=value
            with self.assertRaises(ValueError):go()
            obj[key]=old
        with self.assertRaises(ValueError):go(['A\t'+RESERVATION,'M\t'+WORKFLOW])
    def test_restricted_mode(self):
        s=(HERE/'controller.py').read_text()
        for token in ('run_lab','/dev/kvm','extract_locked','build-fixture','apk_sign','archive-lock.partial'):
            self.assertNotIn(token,s)
        sh=(HERE/'install-locked.sh').read_text()
        for token in ('--simulate --no-download --no-remove','--no-download --no-remove','APT::Sandbox::User=_apt','/tmp/r2-empty-sourceparts'):
            self.assertIn(token,sh)
        self.assertIn("'--network','none','--pull=false','--no-cache'",s)
        self.assertEqual(reason_code(ValueError('/private/path')),'unknown')
class Inventory(unittest.TestCase):
    def test_base_and_lock_exactness(self):
        text='base\t1\tamd64\tinstall ok installed\n'
        base=parse_inventory(text)
        lock={'packages':[{'package':'base','version':'2','architecture':'amd64'},{'package':'new','version':'1','architecture':'all'}]}
        self.assertEqual(lock_inventory(lock,base),{('base','amd64'):'2',('new','all'):'1'})
        for bad in (text+text,text.replace('install ok installed','deinstall ok config-files'),text.replace('amd64','arm64')):
            with self.assertRaises(ValueError):parse_inventory(bad)
        for bad in ([{'package':'base','version':'1','architecture':'amd64'}],[{'package':'base','version':'2','architecture':'all'}],[]):
            with self.assertRaises(ValueError):lock_inventory({'packages':bad},base)
    def test_context_inventory_and_checkpoint(self):
        import shutil
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);(root/'debs').mkdir();deb=root/'debs'/'fixture.deb';deb.write_bytes(b'fictional')
            sha=hashlib.sha256(b'fictional').hexdigest()
            lock={'packages':[{'name':'fixture.deb','sha256':sha,'bytes':9}]}
            (root/'debs.sha256').write_text(sha+'  fixture.deb\n')
            for x in ('apt-seeds.txt','install-locked.sh','verify-simulation.awk','prep-guards.sh'):shutil.copyfile(HERE/x,root/x)
            shutil.copyfile(HERE/'Dockerfile.runtime',root/'Dockerfile')
            verify_context(root,lock)
            (root/'debs'/'extra.deb').write_bytes(b'foo')
            with self.assertRaises(ValueError):verify_context(root,lock)
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);names=('apt-lock.json','apt-checkpoint.json','base-inventory.json')
            for n in names:(root/n).write_text('{}')
            checkpoint_manifest(root,names);verify_checkpoint(root)
            (root/names[0]).write_text('[]')
            with self.assertRaises(ValueError):verify_checkpoint(root)
class Simulation(unittest.TestCase):
    def test_exact_actions(self):
        expected='qa-r2-order-a\t1.0\tall\nqa-r2-order-b\t1.0\tall\n'
        ok='0 upgraded, 2 newly installed, 0 to remove and 0 not upgraded.\nInst qa-r2-order-b (1.0 local-deb [all])\nConf qa-r2-order-b (1.0 local-deb [all])\nInst qa-r2-order-a (1.0 local-deb [all])\nConf qa-r2-order-a (1.0 local-deb [all])\n'
        with tempfile.TemporaryDirectory() as d:
            a=Path(d)/'expected';b=Path(d)/'sim';a.write_text(expected)
            def go(v):
                b.write_text(v);return subprocess.run(['awk','-f',str(HERE/'verify-simulation.awk'),str(a),str(b)],capture_output=True,timeout=5).returncode
            self.assertEqual(go(ok),0)
            self.assertEqual(go(ok.replace('Inst qa-r2-order-a (','Inst qa-r2-order-a [0.9] (')),0)
            for bad in (ok+'Remv unrelated [1.0]\n',ok.replace('1.0 local-deb [all]','2.0 local-deb [all]',1),ok.replace('local-deb','network-repo',1),ok.replace('Conf qa-r2-order-a (1.0 local-deb [all])\n',''),ok+ok,ok.replace('qa-r2-order-a','unrelated'),ok.replace('[all]','[amd64]',1)):
                self.assertNotEqual(go(bad),0)
class Signed(unittest.TestCase):
    def test_authenticated_parse(self):
        r='Origin: Ubuntu\nCodename: noble\nSuite: noble\nArchitectures: amd64\nComponents: main universe restricted multiverse\nDate: Sat, 26 Dec 2026 00:00:00 UTC\nValid-Until: Tue, 29 Dec 2026 00:00:00 UTC\nSHA256:\n'+''.join(' '+'a'*64+' 123 '+x+'/binary-amd64/Packages\n' for x in ('main','universe','restricted','multiverse'))
        self.assertEqual(authenticated_release(r,datetime.datetime(2026,12,28,tzinfo=datetime.timezone.utc))[0],'noble')
        with self.assertRaises(ValueError):authenticated_release(r.replace('Origin: Ubuntu','Origin: not Ubuntu'),datetime.datetime(2026,12,28,tzinfo=datetime.timezone.utc))
        self.assertFalse(canonical_pool_path('pool/main/../foo/a.deb'))
if __name__=='__main__':unittest.main()
