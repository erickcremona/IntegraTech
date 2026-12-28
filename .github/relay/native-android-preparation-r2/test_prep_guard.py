"""Synthetic offline tests. No network, Docker, SDK or builds."""
import unittest,datetime
from pathlib import Path
from controller import guard_push,reason_code,REF,REPO_ID,WORKFLOW,RESERVATION
from apt_lock import cleartext_envelope,authenticated_release,canonical_pool_path
class PushGuard(unittest.TestCase):
    def setUp(self):
        self.a={'schema':'p1b-r2-prep-push-reservation-v1','approved_scope':'prepare_only','repository_id':REPO_ID,'ref':REF,'parent_sha':'a'*40,
        'workflow_path':WORKFLOW,'workflow_sha256':'b'*64,'nonce':'c'*32,'bundle_sha256':'d'*64,'archive_lock_sha256':'e'*64,
        'fixture_manifest_sha256':'f'*64,'runner':'ubuntu-24.04-x64-standard','zero_cost':True,'no_acl_changes':True,'allow_runner_ca_bundle':True,
        'approved_at':'2026-12-28T15:00:00Z','source_reference_sha256':'1'*64}
        self.event={'repository':{'private':False,'id':int(REPO_ID),'full_name':'example/fixture'},'ref':REF,'created':False,'deleted':False,'forced':False,'before':'a'*40,'after':'b'*40}
        self.env={'GITHUB_REPOSITORY_ID':REPO_ID,'GITHUB_REPOSITORY':'example/fixture','GITHUB_REF':REF,'GITHUB_EVENT_NAME':'push','GITHUB_RUN_ATTEMPT':'1',
        'GITHUB_SHA':'b'*40,'GITHUB_WORKFLOW_SHA':'b'*40,'GITHUB_WORKFLOW_REF':'example/fixture/'+WORKFLOW+'@'+REF,'RUNNER_OS':'Linux','RUNNER_ARCH':'X64','GITHUB_RUN_ID':'1'}
    def go(self,**kwargs):
        return guard_push(self.a,self.event,self.env,kwargs.get('head','b'*40),kwargs.get('parent','a'*40),kwargs.get('diff',['A\t'+RESERVATION]),kwargs.get('hashes',['b'*64]*2))
    def test_positive_and_negative(self):
        self.assertEqual(self.go()['source_sha'],'b'*40)
        for args in ({'head':'c'*40},{'parent':'c'*40},{'diff':['A\t'+RESERVATION,'M\t'+WORKFLOW]},{'hashes':['b'*64,'c'*64]}):
            with self.assertRaises(ValueError):self.go(**args)
        for obj,key,bad in [(self.a,'approved_scope','prepare_and_one_synthetic_lab'),(self.event,'forced',True),(self.event,'created',True),(self.env,'GITHUB_RUN_ATTEMPT','2'),(self.env,'GITHUB_EVENT_NAME','workflow_dispatch'),(self.event['repository'],'private',True),(self.a,'allow_runner_ca_bundle',False)]:
            old=obj[key];obj[key]=bad
            with self.assertRaises(ValueError):self.go()
            obj[key]=old
        self.env['HTTPS_PROXY']='fictional'
        with self.assertRaises(ValueError):self.go()
    def test_reason_code(self):
        self.assertEqual(reason_code(ValueError("command_timeout")),"command_timeout")
        self.assertEqual(reason_code(ValueError("/private/path")),"unknown")
        self.assertEqual(reason_code(OSError("command_timeout")),"unknown")
    def test_mode_restricted_and_sandbox_configuration(self):
        root=Path(__file__).resolve().parent
        for name in ('runtime-boot.sh','inside_probe.py','verify-installed.sh'):
            self.assertFalse((root/name).exists())
        ctrl=(root/'controller.py').read_text()
        self.assertNotIn('def run_lab(',ctrl);self.assertNotIn('/dev/kvm',ctrl)
        sh=(root/'apt-download.sh').read_text()
        for expected in ['APT::Sandbox::User "_apt";','mkdir -m 755 /tmp/r2-lists /tmp/r2-archives','install -d -m 700 -o _apt -g root','runuser -u _apt -- test -w','check_acquisition_log /tmp/r2-update.log','check_acquisition_log /tmp/r2-download.log']:
            self.assertIn(expected,sh)
        self.assertNotIn('APT::Sandbox::User "root"',sh)
class ReleaseGuard(unittest.TestCase):
    def test_envelope(self):
        sample=b'-----BEGIN PGP SIGNED MESSAGE-----\nHash: SHA256\n\nOrigin: Ubuntu\n-----BEGIN PGP SIGNATURE-----\nx\n-----END PGP SIGNATURE-----\n'
        cleartext_envelope(sample) # syntax only, not a signature check
        for bad in (sample+b'Suite: noble\n',b'x\n'+sample,sample+sample):
            with self.assertRaises(ValueError):cleartext_envelope(bad)
    def test_release(self):
        r='Origin: Ubuntu\nCodename: noble\nSuite: noble\nArchitectures: amd64\nComponents: main universe restricted multiverse\nDate: Sat, 26 Dec 2026 00:00:00 UTC\nValid-Until: Tue, 29 Dec 2026 00:00:00 UTC\nSHA256:\n'+''.join(' '+'a'*64+' 123 '+x+'/binary-amd64/Packages\n' for x in ('main','universe','restricted','multiverse'))
        now=datetime.datetime(2026,12,28,tzinfo=datetime.timezone.utc)
        self.assertEqual(authenticated_release(r,now)[0],'noble')
        for bad in (r.replace('Origin: Ubuntu','Origin: Not Ubuntu'),r.replace('Suite: noble','Suite: fake'),r.replace('26 Dec','28 Dec'),r.replace('29 Dec','27 Dec'),r+'Origin: Ubuntu\n',r.replace('main/binary-amd64/Packages','invalid/binary-amd64/Packages')):
            with self.assertRaises(ValueError):authenticated_release(bad,now)
        self.assertTrue(canonical_pool_path('pool/main/f/foo/foo_1_amd64.deb'))
        for path in ('pool/main/../foo/a.deb','pool/main/f/foo/a.deb/extra','pool/main/f/foo/../a.deb','pool/main/f/foo/a.deb\n'):
            self.assertFalse(canonical_pool_path(path))
if __name__=='__main__':unittest.main()
