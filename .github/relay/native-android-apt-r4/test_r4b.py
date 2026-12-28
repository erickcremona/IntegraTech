"""Synthetic shell/log tests only. Never source/execute apt-download.sh."""
import re,subprocess,tempfile,unittest
from pathlib import Path
from closed_diagnostic import classify
HERE=Path(__file__).resolve().parent
class Acquisition(unittest.TestCase):
    def go(self,data,override=''):
        # Extract just the exact pure function body from the actual script.
        # No acquisition script/apt command is executed.
        recipe=(HERE/'apt-download.sh').read_text()
        func=re.search(r'^check_acquisition_log\(\) \{\n.*?^\}',recipe,re.M|re.S).group()
        with tempfile.TemporaryDirectory() as t:
            p=Path(t)/'log'
            if data is not None:p.write_bytes(data)
            cmd='set -euo pipefail; '+func+'\n'+override+'\ncheck_acquisition_log "$1"; echo REACHED'
            out=subprocess.run(['bash','-c',cmd,'test',str(p)],capture_output=True,text=True,timeout=10)
            return out.returncode,out.stdout
    def test_grep0_warning_1_clean_gt1_error(self):
        rc,out=self.go(b'clean log');self.assertEqual(rc,0);self.assertIn('REACHED',out)
        rc,out=self.go(b'unsandboxed as root');self.assertNotEqual(rc,0);self.assertNotIn('REACHED',out)
        rc,out=self.go(b'clean',override='grep(){ return 2; }');self.assertNotEqual(rc,0);self.assertNotIn('REACHED',out)
        rc,out=self.go(b'clean',override='grep(){ return 127; }');self.assertNotEqual(rc,0);self.assertNotIn('REACHED',out)
    def test_size_and_stat_fail_closed(self):
        for data in (b'x'*1048577,None):
            rc,out=self.go(data);self.assertNotEqual(rc,0);self.assertNotIn('REACHED',out)
        self.assertEqual(self.go(b'x'*1048576)[0],0)
class Interleaved(unittest.TestCase):
    def setUp(self):
        self.m0=b'R2_PREP_STAGE:verify_debs\n'
        self.ms=b'R2_PREP_STAGE:offline_apt_simulation\n'
        self.mi=b'R2_PREP_STAGE:offline_apt_install\n'
        self.rs=b'R2_PREP_EXIT:simulation:0\nR2_PREP_RESULT:simulation:command_zero\nR2_PREP_RESULT:simulation:log_within_limit\nR2_PREP_RESULT:simulation:sandbox_clean\nR2_PREP_RESULT:simulation:simulation_parser_pass\n'
        self.ri=b'R2_PREP_EXIT:install:100\nR2_PREP_RESULT:install:command_nonzero\nR2_PREP_RESULT:install:log_within_limit\nR2_PREP_RESULT:install:sandbox_clean\nR2_PREP_RESULT:install:archive_fetch_unavailable\n'
        self.valid=self.m0+self.ms+self.rs+self.mi+self.ri
    def test_interleaved_positive_and_negatives(self):
        r=classify(b'',self.valid,1);self.assertEqual(r['marker'],'offline_apt_install');self.assertEqual(r['prep_results'][-1]['code'],'archive_fetch_unavailable')
        for bad in (self.rs+self.m0+self.ms+self.mi+self.ri,
                    self.m0+self.ms+self.rs+self.ri+self.mi,
                    self.m0+self.ms+self.mi+self.rs+self.ri,
                    self.m0+self.ms+self.rs+self.mi+self.ri+b'R2_PREP_RESULT:simulation:command_zero\n',
                    self.valid+b'R2_PREP_RESULT:unknown_phase:command_zero\n',
                    self.valid+b'R2_PREP_STAGE:invalid!\n'):
            r=classify(b'',bad,1);self.assertEqual(r['marker'],'unknown');self.assertEqual(r['prep_results'],'unknown')
    def test_exit_range_order_consistency(self):
        for code in (100,137,143,255):
            text=self.valid.replace(b'R2_PREP_EXIT:install:100',b'R2_PREP_EXIT:install:'+str(code).encode())
            self.assertEqual(classify(b'',text,1)['prep_exit_codes'],{'simulation':0,'install':code})
        for bad in (self.valid.replace(b'R2_PREP_EXIT:install:100',b'R2_PREP_EXIT:install:256'),
                    self.valid.replace(b'R2_PREP_EXIT:install:100',b'R2_PREP_EXIT:install:010'),
                    self.valid.replace(b'R2_PREP_EXIT:install:100',b'R2_PREP_EXIT:install:0'),
                    self.valid.replace(b'R2_PREP_EXIT:install:100\n',b''),
                    self.valid.replace(b'R2_PREP_EXIT:install:100\n',b'R2_PREP_EXIT:install:100\nR2_PREP_EXIT:install:100\n')):
            r=classify(b'',bad,1);self.assertEqual(r['marker'],'unknown');self.assertEqual(r['prep_exit_codes'],'unknown')
    def test_cross_stream_is_unknown(self):
        r=classify(self.m0+self.ms+self.mi,self.rs+self.ri,1)
        self.assertEqual(r['marker'],'unknown');self.assertEqual(r['prep_results'],'unknown')
        r=classify(self.m0+self.ms+self.rs,self.mi+self.ri,1)
        self.assertEqual(r['marker'],'unknown');self.assertEqual(r['prep_results'],'unknown')
if __name__=='__main__':unittest.main()
