"""End-to-end time boundaries, prefix invariance, and one continuous walk across all dates."""

import argparse
import csv
import datetime as dt
import hashlib
import json
import time
from pathlib import Path
from unittest.mock import patch

from player import EARLY, FOMC_DAYS, Player, et, schedule, valid_cut
from roots import load
from stage import day_at, iso, midnight, rows, timestamp


def bad(f):
    try:
        f()
    except (ValueError, TypeError):
        return
    raise AssertionError("unexpected access")


def test_cases():
    import player

    d = "2025-01-29"
    t = et(d, 840)
    fake = [
        (t - 100, 1, "gkg", "alpha beta", "https://example.org/p?secret=drop", "", "slot", ""),
        (t - 98, 1, "gkg", "beta alpha alpha", "https://example.org/k", "", "slot", ""),
    ]
    future = [(t + 1, 1, "gkg", "alpha today leakprobe " + str(i), "", "", "", "") for i in range(2000)]

    def frozen(batch):
        with patch.object(player, "rows", return_value=batch), Player("archive", d) as p:
            p.advance(t)
            missing = p.tag(3)
            q = [{"op": "search", "q": "alpha", "limit": 1, "offset": i} for i in [0, 1, 2]]
            q.extend(
                [
                    {"op": "read", "id": missing},
                    {"op": "search", "q": "leakprobe"},
                    {"op": "scan"},
                    {"op": "timeline", "q": "beta"},
                ]
            )
            result = [p.ask(x) for x in q]
            assert p.db.execute("select count(*) from doc").fetchone()[0] == 2
            assert (
                p.ask({"op": "read", "id": p.tag(1)})["document"]["locator"] == "https://example.org/p"
            )
            bad(lambda: p.advance(t - 1))
            for inp in [
                {"op": "advance"},
                {"op": "search", "q": "a", "at": iso(t + 1)},
                {"op": "fetch", "url": "https://example.org"},
                {"op": "read", "id": missing, "track": "leads"},
            ]:
                bad(lambda inp=inp: p.ask(inp))
            assert not result[3]["document"] and not result[4]["hits"]
            p.advance(t + 1)
            assert bool(p.lookup(missing)) == bool(len(batch) > 2)
            return result

    assert frozen(fake) == frozen(fake + future)
    bad(lambda: valid_cut("2025-01-29T14:00:00"))
    bad(lambda: valid_cut("2025-01-29T14:00:00.1-05:00"))
    assert midnight("2025-03-09", 1) - midnight("2025-03-09") == 23 * 3600
    assert midnight("2026-11-01", 1) - midnight("2026-11-01") == 25 * 3600
    assert valid_cut("2025-11-02T01:30:00-04:00") < valid_cut("2025-11-02T01:30:00-05:00")
    slots = dict(schedule())
    assert len(slots) == 730 and len([x for x in slots.values() if len(x) > 6]) == 501
    for d in EARLY:
        assert et(d, 825) in slots[d] and et(d, 1005) not in slots[d]
    for d in ["2025-01-09", "2025-07-04", "2026-07-03"]:
        assert len(slots[d]) == 6
    print("prefix, malformed requests, date offsets, holidays, early closes OK", flush=True)
    for d in FOMC_DAYS:
        with Player("dated", d) as p:
            t = et(d, 840)
            q = {"op": "search", "source": "fed", "q": "FOMC statement"}
            p.advance(t - 1)
            assert p.ask({"op": "agenda"})["tentative"][0]["statement"] == iso(t)
            assert not p.ask(q)["hits"]
            p.advance(t)
            ids = p.ask(q)["hits"]
            assert len(ids) == 1 and ids[0]["visible"] == iso(t), (d, ids)
            assert p.ask({"op": "read", "id": ids[0]["id"]})["document"]["text"] is None
            if d == "2025-01-29":
                p.advance(midnight(d, 1))
                found = p.ask({"op": "follow", "id": ids[0]["id"]})["same_path"]
                assert any(x["source"] == "fed_text" and x["extract"] for x in found)
    print("16 scheduled announcements, embargo and late text OK", flush=True)
    d = "2025-02-19"
    with Player("dated", d) as p:
        t = et(d, 840)
        p.advance(t - 1)
        q = {"op": "search", "source": "fed", "q": "minutes"}
        assert not p.ask(q)["hits"]
        p.advance(t)
        assert p.ask(q)["hits"]
    d = "2026-05-21"
    t, _, _, h, _, _, _, r = next(
        r for r in rows(d, ["base"]) if r[2] == "rss" and r[0] - timestamp(r[7]) > 3600
    )
    with Player("strict", d) as p:
        p.advance(t - 1)
        assert not p.db.execute("select id from doc where h=? and pub=?", (h, r)).fetchone()
        p.advance(t)
        assert p.db.execute("select id from doc where h=? and pub=?", (h, r)).fetchone()
        assert not p.db.execute("select 1 from doc where lev>0").fetchone()
    print("minutes, delayed RSS and strict isolation OK", flush=True)
    count = 0
    for line in Path("bls.txt").read_text().splitlines():
        day, _lineid, headline, _url = line.split("|")
        dt.date.fromisoformat(headline.split()[1] + "-01")
        with Player("dated", day) as p:
            t = et(day, 510)
            p.advance(t - 1)
            assert not p.ask({"op": "latest", "source": "bls"})["hits"]
            p.advance(t)
            assert p.ask({"op": "latest", "source": "bls"})["hits"][0]["headline"] == headline
            count += 1
    assert count == 46
    print("46 BLS release times OK", flush=True)
    labels = Path("seeds.txt").read_text().splitlines()
    assert len(labels) == 50
    for line in labels:
        d, h = line.split(" ", 1)
        root = load(d)
        t = root[0]
        with Player("archive", d, root) as p:
            p.advance(t - 1)
            assert not p.ask({"op": "scan"})["hits"]
            p.advance(t)
            assert len(p.ask({"op": "scan"})["hits"]) == 1
            r = p.ask({"op": "read", "id": p.tag(1)})["document"]
            assert r["headline"] == h and not r["locator"] and not r["text"]
            assert not p.ask({"op": "search", "q": "NVIDIA"})["hits"]
            assert not p.ask({"op": "agenda"})["tentative"]
            assert not p.ask({"op": "read", "id": ids[0]["id"]})["document"]
            bad(lambda d=d: p.advance(midnight(d, 1)))
    with Player("archive", "2025-02-10", load("2025-02-19")) as p:
        p.advance(midnight("2025-02-19", 1) - 1)
        assert (
            p.db.execute("select count(*) from doc where t>=?", (midnight("2025-02-19"),)).fetchone()[0]
            == 1
        )
        assert p.ask({"op": "search", "q": "energy"})["hits"]
        assert not p.ask({"op": "search", "q": "ERCOT", "hours": 20})["hits"]
    print("50 root-only exercises and read-only prior history OK", flush=True)
    d = "2025-01-27"
    x = rows(d, ["revisions"])
    removed = next(
        r for r in x if r[6]["action"] == "removed" and any(z[3] == r[3] and z[0] < r[0] for z in x)
    )
    with Player("strict", d) as p:
        p.advance(removed[0] - 1)
        before = p.db.execute("select count(*) from doc where h=?", (removed[3],)).fetchone()[0]
        assert before
        p.advance(removed[0])
        assert p.db.execute("select count(*) from doc where h=?", (removed[3],)).fetchone()[0] > before
        assert not p.ask({"op": "search", "q": "gas", "source": "hn"})["hits"]
    print("actual edit history and withdrawal OK", flush=True)


def walk(track, limit):
    start = time.monotonic()
    total_ticks = 0
    has_news = 0
    coverage = []
    hashed = hashlib.sha256()
    with Player(track) as p:
        for n, (d, ticks) in enumerate(schedule()):
            if n == limit:
                break
            first = p.count
            visible = 0
            for t in ticks:
                added = p.advance(t)
                total_ticks += 1
                if added:
                    has_news += 1
                    visible += 1
                resp = p.ask({"op": "latest", "limit": 1})["hits"]
                if resp:
                    assert timestamp(resp[0]["visible"]) <= t
                hashed.update(json.dumps([t, p.count, resp], sort_keys=True).encode())
            p.advance(midnight(d, 1) - 1)
            assert p.pos == len(p.pending) and len(p.pending) == p.count - first and p.pos
            assert all(day_at(r[0]) == d and r[1] <= p.level for r in p.pending)
            # Untargeted interface exercise and evidence lookup at each local day boundary.
            bundle = p.ask({"op": "scan", "hours": 23, "limit": 16})["hits"]
            assert bundle and all(timestamp(x["visible"]) <= p.now for x in bundle)
            assert (
                p.ask({"op": "read", "id": bundle[0]["id"]})["document"]["headline"]
                == bundle[0]["headline"]
            )
            coverage.append([d, p.count - first, len(ticks), visible, len(bundle)])
            if n % 50 == 0:
                print(d, p.count, round(time.monotonic() - start, 1), flush=True)
        assert p.count == p.db.execute("select count(*) from doc").fetchone()[0]
        if limit == 730:
            with open("walk-" + track + ".csv", "w") as f:
                w = csv.writer(f, lineterminator="\n")
                w.writerow(["day", "records", "scheduled", "new_since_previous_cut", "scan"])
                w.writerows(coverage)
        print(
            json.dumps(
                {
                    "track": track,
                    "days": len(coverage),
                    "ticks": total_ticks,
                    "news_ticks": has_news,
                    "records": p.count,
                    "seconds": round(time.monotonic() - start, 1),
                    "sha256": hashed.hexdigest(),
                }
            ),
            flush=True,
        )


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("--track")
    a.add_argument("--days", type=int, default=730)
    opts = a.parse_args()
    if opts.track:
        walk(opts.track, opts.days)
    else:
        test_cases()
