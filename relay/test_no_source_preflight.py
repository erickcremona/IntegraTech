import unittest,contextlib,io,json
from unittest.mock import patch
try:import preflight as p
except ImportError:p=None
class NoSource(unittest.TestCase):
 def setUp(self):self.assertIsNotNone(p,'preflight entry missing')
 def run_case(self,tests_ok=True,trim_ok=True):
  out=io.StringIO();meta={'run_id':123};tr={'scope':'pre_network_diagnostic_only'}
  with patch.object(p,'verify',return_value=(tr,meta)),patch.object(p,'reserve',return_value='private-fixture'),patch.object(p,'offline_tests',side_effect=None if tests_ok else RuntimeError('secret fixture')),patch.object(p,'trim_oracle',side_effect=None if trim_ok else RuntimeError('secret fixture'),return_value={'count':1186048}),patch.object(p,'write_report') as write,contextlib.redirect_stdout(out):
   code=p.run_main()
  return code,[json.loads(line) for line in out.getvalue().splitlines()],write
 def test_success_is_explicitly_no_source_or_gate(self):
  code,events,w=self.run_case();self.assertEqual(code,0);self.assertEqual(events[-1]['stage'],'trim_oracle');self.assertEqual(events[-1]['outcome'],'passed');report=w.call_args.args[1]
  self.assertEqual(report['scope'],'pre_network_diagnostic_only');self.assertFalse(report['source_collection_invoked']);self.assertEqual(report['authority'],'none');self.assertEqual(report['gate_effect'],'none');self.assertEqual(report['outcome'],'preflight_passed')
 def test_offline_failure_stops_without_trim_and_no_secret(self):
  code,events,w=self.run_case(tests_ok=False);self.assertEqual(code,2);self.assertEqual(events[-1],{'schema':'public_source_preflight_event_v1','stage':'offline_tests','outcome':'blocked','reason':'stage_failed'});self.assertNotIn('secret',json.dumps(events));report=w.call_args.args[1];self.assertEqual(report['terminal_stage'],'offline_tests');self.assertEqual(report['outcome'],'blocked')
 def test_trim_failure_is_not_successful_source(self):
  code,events,w=self.run_case(trim_ok=False);self.assertEqual(code,2);self.assertEqual(events[-1]['stage'],'trim_oracle');self.assertEqual(w.call_args.args[1]['outcome'],'blocked')
 def test_offline_tests_names_exact_legacy_modules_no_discover(self):
  from bounded import Result
  with patch.object(p,'run_bounded',return_value=Result(0,b'',b'')) as run:
   p.offline_tests()
  args=run.call_args.args[0];cmd=' '.join(args)
  self.assertNotIn('discover',cmd)
  for name in ['test_source_observe','test_contract','test_transport_regressions']:self.assertIn(name,cmd)
  self.assertNotIn('test_bounded_preflight',cmd)
 def test_python_and_node_vector_invoked_as_separate_siblings(self):
  from bounded import Result
  import sys
  # Preflight design pins two independent direct child invocations, no nested.
  self.assertTrue(hasattr(p,'verify_vectors'),'separate sibling vectors absent')
  raw=json.dumps(p.VECTOR).encode()
  with patch.object(p,'run_bounded',return_value=Result(0,raw,b'')) as run:
   self.assertEqual(p.verify_vectors('/usr/bin/node'),p.VECTOR)
  self.assertEqual(run.call_count,2)
  self.assertEqual(run.call_args_list[0].args[0],['/usr/bin/python3','-I','-B','relay/verify_trim_equivalence.py'])
  self.assertEqual(run.call_args_list[1].args[0],['/usr/bin/node','relay/trim-vectors.mjs'])
