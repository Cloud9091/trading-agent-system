"""Local recovery / score regression tests. No provider, live DB or archive writes."""
import unittest,tempfile,json
from pathlib import Path
from unittest.mock import patch
import night,night_score
class Tests(unittest.TestCase):
    def test_recovery(self):
        with tempfile.TemporaryDirectory() as tmp:
            d=Path(tmp)
            state=d/'runtime/evaluation/g13/watch.sqlite'
            state.parent.mkdir(parents=True)
            state.write_text('previous')
            (d/'ticks.csv').write_text('settled')
            night.snapshot(d,100)
            state.write_text('next pending')
            (d/'ticks.csv').write_text('partial')
            (d/'limits.jsonl').write_text('refusal')
            (d/'prefix.db').write_text('future')
            with patch.object(night,'seed') as seed:
                self.assertEqual(night.recover('A',d),100)
                seed.assert_called_once_with('A',d)
            self.assertFalse((d/'limits.jsonl').exists())
            self.assertFalse((d/'prefix.db').exists())
            self.assertEqual(state.read_text(),'previous')
            self.assertEqual((d/'ticks.csv').read_text(),'settled')
            self.assertEqual(len(list((d/'interruptions').glob('*/limits.jsonl'))),1)
    def test_contract(self):
        for k in 'AB':night.verify(k)
        self.assertEqual(night.read(night.N/'protocol.json')['cap'],night.CAP)
        self.assertEqual(night.read(night.T/'discovery/hybrid/memory/research.json')['tokenCap'],night.CAP)
        schema=night.read(night.T/'dist/data/tauric/openapi.json')['components']['schemas']
        self.assertIn('point_in_time',schema['SecStatementResponse']['required'])
        self.assertIn('facts_pending',schema['FinancialsRegistrantCoverage']['required'])
    def test_next_open(self):
        from unittest.mock import MagicMock
        market=MagicMock()
        market.closes=[0,5,10]
        market.bells=[0,4,9]
        first=dict(created='1970-01-01T00:00:06Z',symbol='ABC')
        second=dict(first)
        night_score.outcomes([first,second],market)
        self.assertNotIn('returns',second)
        self.assertEqual(market.grade.call_count,5)
        market.grade.assert_any_call(1,2,21,'ABC')
if __name__=='__main__':unittest.main()
