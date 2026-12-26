"""Diagnostic cases, not strategy features. Run locally without live Internet or models."""

import csv
import datetime as dt
import gzip
import re
import sqlite3
from collections import Counter
from pathlib import Path
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")


def audit_slots(day):
    counter = Counter()
    matches = []
    for i in range(96):
        t = dt.datetime.fromisoformat(day).replace(tzinfo=ET) + dt.timedelta(minutes=i * 15)
        name = t.astimezone(dt.UTC).strftime("%Y%m%d%H%M%S") + ".csv.gz"
        files = [
            Path(folder, name) for folder in ["case-only", "observations"] if Path(folder, name).exists()
        ]
        assert len(files) == 1, name
        p = files[0]
        with gzip.open(p, "rt") as f:
            for stamp, u, h in csv.reader(f):
                assert stamp == name[:14]
                counter["titles"] += 1
                if "navitas" not in (u + " " + h).lower():
                    continue
                counter["mentions"] += 1
                if (
                    "3082164" in u
                    or "3086170" in u
                    or re.search("ai.tech.night|800.?v|nvidia", h, re.IGNORECASE)
                ):
                    counter["related"] += 1
                    matches.append((t.strftime("%H:%M"), u))
    print(day, counter, matches[:2])
    return matches


def prefix(db, cut):
    """Minimal search test with separate in-memory index rebuilt only from allowed observations."""
    t = dt.datetime.fromisoformat(cut).astimezone(dt.UTC).isoformat(timespec="microseconds")
    idx = sqlite3.connect(":memory:")
    idx.execute("CREATE VIRTUAL TABLE f USING fts5(title, link UNINDEXED)")
    idx.executemany(
        "INSERT INTO f VALUES (?,?)",
        db.execute(
            """
       SELECT title,link FROM archive
       WHERE public<=? AND capture<=? AND track='public'
       ORDER BY capture,link
    """,
            (t, t),
        ),
    )

    def search(q):
        return idx.execute(
            "SELECT title,link FROM f WHERE f MATCH ? ORDER BY rank,link", (q,)
        ).fetchall()

    return search


def barrier():
    # Diagnostic miniature. Synthetic time delay and test distractors are never written to the corpus.
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE archive(title,link,public,capture,track)")

    def add(t, url, title, lag=0, track="public"):
        x = dt.datetime.fromisoformat(t).astimezone(dt.UTC)

        def stamp(a):
            return a.isoformat(timespec="microseconds")

        db.execute(
            "INSERT INTO archive VALUES (?,?,?,?,?)",
            (title, url, stamp(x), stamp(x + dt.timedelta(minutes=lag)), track),
        )

    history = sqlite3.connect("file:inventory.sqlite?mode=ro", uri=True)
    for d, id_ in [("2025-01-29", "monetary20250129a"), ("2025-02-19", "monetary20250219a")]:
        t, url, title = history.execute(
            "SELECT reported_utc,url,title FROM lead WHERE day=? AND source='fed' AND url LIKE ?",
            (d, "%" + id_ + "%"),
        ).fetchone()
        assert t.startswith(d + "T19:00:00")
        add(t, url, title, lag=5)
    t0 = "2025-01-29T13:59:59-05:00"
    t1 = "2025-01-29T14:00:00-05:00"
    t2 = "2025-01-29T14:05:00-05:00"
    t3 = "2025-02-19T14:05:00-05:00"
    assert not prefix(db, t0)("FOMC")
    assert not prefix(db, t1)("FOMC")
    before = prefix(db, t2)("FOMC")
    assert len(before) == 1 and not prefix(db, t2)("Minutes")
    assert len(prefix(db, t3)("Minutes")) == 1
    add(t0, "private", "FOMC private", track="expert")
    add(t0, "later", "FOMC outcome", track="retrospective")
    add(t3, "future", "FOMC FOMC FOMC future")
    assert prefix(db, t2)("FOMC") == before
    assert not prefix(db, t2)("private OR outcome OR future")
    r = history.execute(
        "SELECT title, reference, reported_utc, observed_utc FROM lead WHERE source='rss' AND title LIKE '%Samsung%' AND reported_utc < observed_utc ORDER BY day, observed_utc LIMIT 1"
    ).fetchone()
    title, ref, pub, seen = r
    db.execute("INSERT INTO archive VALUES(?,?,?,?,'public')", r)
    assert not prefix(db, pub)("Samsung")
    assert prefix(db, seen)("Samsung") == [(title, ref)]
    print("RSS publication and collection distinguished", pub, seen)
    print("prefix checks OK, live capture delay simulated at 5 min")


if __name__ == "__main__":
    print("May 15 diagnostic", len(audit_slots("2025-05-15")))
    print("May 21 diagnostic", len(audit_slots("2025-05-21")))
    barrier()
