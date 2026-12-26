"""Offline tests. Run from this directory with the local replay archive installed."""

import json
import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

import lab
from lab import Received, cuts, run, validate
from lab_experts import Posts
from lab_market import CALENDAR, Market, close, table
from lab_score import Tape, condition, field_grade, paired, verify, window
from player import Player, et
from stage import DAYS, iso, timestamp


class Boundaries(unittest.TestCase):
    def test_operations(self):
        sessions = {r["day"] for r in table(CALENDAR)}
        for name, expected in [
            ("weekly", 101),
            ("session", 501),
            ("daily", 730),
            ("twice", 1002),
            ("operations", 17948),
        ]:
            times = list(cuts(sessions, DAYS[0], DAYS[-1], name))
            self.assertEqual(times, sorted(set(times)))
            self.assertEqual(len(times), expected)

    def test_news_release(self):
        with Player("dated", "2025-01-29") as p:
            cut = et("2025-01-29", 840)
            query = {"op": "timeline", "q": "FOMC statement", "source": "fed"}
            p.advance(cut - 1)
            self.assertFalse(p.ask(query)["hits"])
            p.advance(cut)
            self.assertTrue(p.ask(query)["hits"])
            with self.assertRaises(ValueError):
                p.advance(cut - 1)
            with self.assertRaises(ValueError):
                p.ask({"op": "advance"})

    def test_early_close(self):
        day = "2025-07-03"
        with closing(Market()) as market:
            self.assertEqual(market.advance(close(day) - 1), "2025-07-02")
            self.assertNotIn(day, market.snapshot()["days"])
            self.assertEqual(market.advance(close(day)), day)
            self.assertIn(day, market.snapshot()["days"])
            self.assertNotIn("open", market.snapshot()["symbols"]["SPY"])

    def test_expert_receipt(self):
        with tempfile.TemporaryDirectory() as tmp:
            f = Path(tmp) / "posts"
            row = {
                "published": "2025-01-01T10:00:00Z",
                "observed": "2025-01-01T11:00:00Z",
                "received": "2025-01-01T12:00:00Z",
                "text": "memo",
            }
            f.write_text(json.dumps(row))
            posts = Posts(f, DAYS[0])
            cut = timestamp(row["received"])
            self.assertFalse(posts.search(cut - 1, 24))
            self.assertEqual(posts.search(cut, 24)[0]["text"], "memo")

    def test_private_evidence(self):
        seen = Received("abcdef012345")
        tag = "abcdef012345-D80001"
        seen.add(tag)
        item = {"picks": [{"symbol": "ABC", "evidence": [tag]}]}
        validate(item, seen)
        with self.assertRaises(ValueError):
            validate(item, Received("abcdef012345"))
        with self.assertRaises(ValueError):
            validate({"picks": item["picks"] * 2}, seen)
        with self.assertRaises(ValueError):
            validate({}, seen)
        self.assertNotIn(tag + "1", seen)

    def test_isolation_and_seal(self):
        code = """import sys,json
for n,line in enumerate(sys.stdin):
    x=json.loads(line)
    print(json.dumps(dict(type='ask',request=dict(op='experts',hours=48))),flush=True)
    res=json.loads(sys.stdin.readline())['result']
    print(json.dumps(dict(type='decision',result=dict(picks=[],count=n,posts=len(res['hits'])))),flush=True)
"""
        params = {"command": [sys.executable, "-B", "-c", code]}
        cfg = {
            "start": "2025-01-29",
            "end": "2025-01-29",
            "track": "archive",
            "cadence": "twice",
            "arms": {"plain": params, "aided": {**params, "experts": True}},
        }
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(lab, "RUNS", Path(tmp)),
            patch.object(lab, "DATA", Path(tmp)),
        ):
            (Path(tmp) / "benchmark").mkdir()
            (Path(tmp) / "benchmark/experts.jsonl").write_text(
                json.dumps({"observed": "2025-01-29T10:00:00-05:00", "text": "memo"})
            )
            with patch.object(lab, "archive_id", return_value="fixture"):
                root = run(cfg, "unit")
                with self.assertRaises(FileExistsError):
                    run(cfg, "unit")
                with self.assertRaises(RuntimeError):
                    run({**cfg, "arms": {"fail": {"command": [sys.executable, "-c", "pass"]}}}, "fail")
                self.assertFalse((Path(tmp) / "fail/sealed.json").exists())
            plan = verify(root)
            self.assertNotEqual(condition(plan), condition({**plan, "schedule": "changed"}))
            file = root / "decisions.jsonl"
            rows = [json.loads(x)["arms"] for x in file.read_text().splitlines()]
            for k in cfg["arms"]:
                self.assertEqual([x[k]["answer"]["count"] for x in rows], [0, 1])
            self.assertEqual([x["plain"]["answer"]["posts"] for x in rows], [0, 0])
            self.assertEqual([x["aided"]["answer"]["posts"] for x in rows], [0, 1])
            file.write_text(file.read_text() + " ")
            with self.assertRaises(ValueError):
                verify(root)


class Grades(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tape = Tape()

    def test_entry(self):
        t = self.tape
        d = "2025-01-29"
        bell = et(d, 570)
        for cut, entry in [(bell - 1, d), (bell, "2025-01-30")]:
            i, e = t.indices({"cut": iso(cut), "price_day": "2025-01-28"})
            self.assertEqual(t.days[e], entry)
            s = next(iter(t.forward(i, e, 5)))
            self.assertAlmostEqual(t.grade(i, e, 5, s)["change"], t.closed[s][e + 4] / t.opend[s][e] - 1)
        self.assertIsNone(t.forward(len(t.days) - 1, len(t.days), 5))
        with self.assertRaises(ValueError):
            t.indices({"cut": iso(bell), "price_day": d})

    def test_classification(self):
        self.assertEqual(window([]), "empty")
        self.assertEqual(window([{"status": "ineligible"}]), "unknown")
        self.assertEqual(window([{"status": "ok", "hit": True}, {"status": "missing"}]), "hit")
        self.assertEqual(paired("empty", "hit"), "right")
        self.assertEqual(paired("unknown", "hit"), "unknown")
        self.assertEqual(field_grade([1] * 7), "existing")
        self.assertEqual(field_grade([0] * 5 + [1, 1]), "confirmed")
        self.assertEqual(field_grade([0] * 5 + [1, 0]), "temporary")
        self.assertEqual(field_grade([0] * 7), "miss")


if __name__ == "__main__":
    unittest.main()
