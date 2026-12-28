import unittest
from closed_diagnostic import classify,MAX
class Diagnostic(unittest.TestCase):
    def test_ordered_hints(self):
        r=classify(b'',b'#12 0.101 R2_PREP_STAGE:verify_debs\n#12 0.202 R2_PREP_STAGE:offline_apt_simulation\nE: Unmet dependencies.\nPRIVATE arbitrary',2)
        self.assertEqual(r,{'diagnostic':'hints_only','marker':'offline_apt_simulation','exit_category':'nonzero','hints':['dependency_resolution']})
        self.assertNotIn('PRIVATE',str(r))
    def test_unknown_on_duplicate_out_of_order_or_split(self):
        for x,y in ((b'R2_PREP_STAGE:offline_apt_install',b''),(b'R2_PREP_STAGE:verify_debs\nR2_PREP_STAGE:verify_debs',b''),(b'R2_PREP_STAGE:verify_debs',b'R2_PREP_STAGE:offline_apt_simulation'),(b'#12 [3/3] RUN echo R2_PREP_STAGE:verify_debs',b'')):
            self.assertEqual(classify(x,y,1)['marker'],'unknown')
    def test_nonzero_without_pattern_is_not_inferred(self):
        self.assertEqual(classify(b'opaque',b'error',1)['hints'],[])
    def test_limit_and_success(self):
        self.assertEqual(classify(b'x'*(MAX+1),b'',1)['diagnostic'],'capture_limit')
        self.assertEqual(classify(b'no space left on device',b'',0)['hints'],[])
if __name__=='__main__':unittest.main()
