import unittest,sys
from pathlib import Path
# New diagnostic process controller. No sources, no network.
try: from bounded import run_bounded,BoundedFailure
except ImportError: run_bounded=None;BoundedFailure=RuntimeError
class Bound(unittest.TestCase):
 def setUp(self):self.assertIsNotNone(run_bounded,'bounded controller missing')
 def cmd(self,code):return [sys.executable,'-I','-B','-c',code]
 def test_success_collects_both_channels_and_exit(self):
  r=run_bounded(self.cmd("import sys;print('a');print('b',file=sys.stderr)"),timeout=2,cap=16)
  self.assertEqual((r.returncode,r.stdout,r.stderr),(0,b'a\n',b'b\n'))
 def test_nonzero_is_measured_and_not_success(self):
  r=run_bounded(self.cmd("raise SystemExit(7)"),timeout=2,cap=8)
  self.assertEqual(r.returncode,7)
 def test_stdout_overflow_blocks(self):
  with self.assertRaisesRegex(BoundedFailure,'output_bound'):run_bounded(self.cmd("import os;os.write(1,b'x'*100000)"),timeout=2,cap=32)
 def test_stderr_overflow_blocks(self):
  with self.assertRaisesRegex(BoundedFailure,'output_bound'):run_bounded(self.cmd("import os;os.write(2,b'x'*100000)"),timeout=2,cap=32)
 def test_timeout_blocks(self):
  with self.assertRaisesRegex(BoundedFailure,'deadline'):run_bounded(self.cmd("import time;time.sleep(10)"),timeout=.1,cap=8)
 def test_rejects_unbounded_inputs(self):
  for cap in [0,65537,True]:
   with self.assertRaisesRegex(BoundedFailure,'input_bound'):run_bounded(self.cmd("pass"),timeout=2,cap=cap)
