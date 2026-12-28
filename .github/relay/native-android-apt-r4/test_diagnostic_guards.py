import subprocess,tempfile,unittest,json,copy
from pathlib import Path
import controller as c
from closed_diagnostic import classify
class Guard(unittest.TestCase):
    def go(self,data,code='0',override='',phase='install'):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t)/'log'
            if data is not None:p.write_bytes(data)
            cmd='set -euo pipefail; source "$1"; '+override+' check_apt_result "$2" "$3" "$4"; echo REACHED'
            out=subprocess.run(['bash','-c',cmd,'test',str(c.HERE/'prep-guards.sh'),phase,code,str(p)],capture_output=True,text=True,timeout=10)
            return out.returncode,out.stdout
    def test_guard_statuses_and_no_raw(self):
        rc,out=self.go(b'clean private arbitrary');self.assertEqual(rc,0);self.assertIn('sandbox_clean',out);self.assertNotIn('private',out)
        rc,out=self.go(b'W: Download is performed unsandboxed as root');self.assertNotEqual(rc,0);self.assertIn('sandbox_warning',out);self.assertNotIn('REACHED',out)
        rc,out=self.go(b'clean',override='grep(){ return 2; };');self.assertNotEqual(rc,0);self.assertIn('sandbox_check_error',out)
        rc,out=self.go(b'clean',phase='simulation');self.assertEqual(rc,0);self.assertIn('simulation:sandbox_clean',out)
        rc,out=self.go(b'Permission denied',phase='simulation');self.assertNotEqual(rc,0);self.assertIn('simulation:sandbox_warning',out)
    def test_command_size_stat_distinct(self):
        rc,out=self.go(b'E: Unable to fetch some archives, private path',code='100');self.assertNotEqual(rc,0);self.assertIn('R2_PREP_EXIT:install:100',out);self.assertIn('command_nonzero',out);self.assertIn('archive_fetch_unavailable',out);self.assertNotIn('private',out)
        rc,out=self.go(b'x'*98305);self.assertNotEqual(rc,0);self.assertIn('command_zero',out);self.assertIn('log_limit',out);self.assertNotIn('sandbox_clean',out)
        rc,out=self.go(None);self.assertNotEqual(rc,0);self.assertIn('log_stat_error',out)
        rc,out=self.go(b'x'*98304);self.assertEqual(rc,0)
    def test_closed_classification(self):
        text=b'R2_PREP_STAGE:verify_debs\nR2_PREP_STAGE:offline_apt_simulation\nR2_PREP_EXIT:simulation:0\nR2_PREP_RESULT:simulation:command_zero\nR2_PREP_RESULT:simulation:log_within_limit\nR2_PREP_RESULT:simulation:sandbox_clean\nR2_PREP_RESULT:simulation:simulation_parser_pass\nR2_PREP_STAGE:offline_apt_install\nR2_PREP_EXIT:install:100\nR2_PREP_RESULT:install:command_nonzero\nR2_PREP_RESULT:install:log_within_limit\nR2_PREP_RESULT:install:sandbox_clean\nR2_PREP_RESULT:install:archive_fetch_unavailable\nprivate\n'
        r=classify(b'',text,1);self.assertEqual(r['prep_results'][-1]['code'],'archive_fetch_unavailable');self.assertNotIn('private',str(r));self.assertEqual(r['prep_exit_codes'],{'simulation':0,'install':100})
        self.assertEqual(classify(b'',text+b'R2_PREP_RESULT:install:command_zero\n',1)['prep_results'],'unknown')
        self.assertEqual(classify(b'',text.replace(b'sandbox_clean',b'unverified_code'),1)['prep_results'],'unknown')
class Pin(unittest.TestCase):
    def test_actual_historical_checkpoint_exact(self):
        old=c.read_json(c.HERE/'expected-apt-lock.json')
        # Canonical prior public inventory is supplied as private test fixture below.
        base={(r['package'],r['architecture']):r['version'] for r in c.read_json(c.HERE/'expected-base-inventory.json')}
        c.verify_expected_lock(old,base,c.EXPECTED_BASE_IMAGE)
        for change in ('sha256','version','bytes'):
            bad=copy.deepcopy(old);bad['packages'][0][change]='0' if change!='bytes' else 0
            with self.assertRaises(ValueError):c.verify_expected_lock(bad,base,c.EXPECTED_BASE_IMAGE)
        with self.assertRaises(ValueError):c.verify_expected_lock(old,base,'sha256:'+'0'*64)
        with self.assertRaises(ValueError):c.verify_expected_lock(old,{},c.EXPECTED_BASE_IMAGE)
if __name__=='__main__':unittest.main()
