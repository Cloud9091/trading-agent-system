"""Offline, append-only prefix search. The runner alone owns the clock, tier and source files."""

import argparse
import csv
import datetime as dt
import hashlib
import json
import re
import sqlite3
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

from stage import AUD, DATA, DAYS, END, ET, FEEDS, START, day_at, iso, midnight, rows

TRACKS = {"strict": 0, "archive": 1, "dated": 2, "leads": 3}
FOMC_DAYS = [
    "2025-01-29",
    "2025-03-19",
    "2025-05-07",
    "2025-06-18",
    "2025-07-30",
    "2025-09-17",
    "2025-10-29",
    "2025-12-10",
    "2026-01-28",
    "2026-03-18",
    "2026-04-29",
    "2026-06-17",
    "2026-07-29",
    "2026-09-16",
    "2026-10-28",
    "2026-12-09",
]
ANNOUNCED = "https://www.federalreserve.gov/newsevents/pressreleases/monetary20240809a.htm"
EARLY = {"2025-07-03", "2025-11-28", "2025-12-24", "2026-11-27", "2026-12-24"}


def et(d, m):
    return int(dt.datetime.fromisoformat(d).replace(hour=m // 60, minute=m % 60, tzinfo=ET).timestamp())


def schedule(sessions=None):
    if sessions is None:
        with (AUD / "daily.csv").open() as f:
            sessions = {x["day_et"] for x in csv.DictReader(f) if int(x["session"])}
    from stage import DAYS

    for d in DAYS:
        slots = {et(d, 60 * i) for i in range(0, 24, 4)}
        if d in sessions:
            close = 780 if d in EARLY else 960
            slots.update(et(d, i) for i in [495, *range(570, close + 1, 15), close + 45])
        if d in FOMC_DAYS:
            slots.update(et(d, i + j) for i in [840, 870] for j in [-5, 5, 10])
        yield d, sorted(slots)


def safeurl(u):
    try:
        parts = urlsplit(u or "")
        if (
            parts.scheme in ("http", "https")
            and parts.hostname
            and not parts.username
            and not parts.password
        ):
            return urlunsplit((parts.scheme, parts.netloc, parts.path, "", ""))[:1200]
    except ValueError:
        pass
    return ""


def evidence(row):
    t, lev, src, h, u, b, ref, pub = row
    if src == "wiki":
        ref = {**ref, "links": [safeurl(x) for x in ref["links"]]}
    if src == "rss":
        u = ""
    return (t, lev, src, h, safeurl(u), b, json.dumps(ref, ensure_ascii=False), pub)


def valid_cut(s):
    d = dt.datetime.fromisoformat(s)
    if d.tzinfo is None or d.microsecond:
        raise ValueError("explicit UTC offset, whole seconds")
    return int(d.timestamp())


class Player:
    def __init__(self, track="archive", start=START, root=None, after=False):
        if start not in DAYS:
            raise ValueError("invalid start")
        self.level = TRACKS[track]
        self.track = track
        self.start = start
        self.feeds = (*FEEDS, "after") if after else FEEDS
        self.scope = hashlib.sha256(
            (start + track + str(after) + (str(root[0]) if root else "market")).encode()
        ).hexdigest()[:12]
        self.root = root
        self.challenge_day = day_at(root[0]) if root is not None else None
        self.now = midnight(start) - 1
        self.tmp = tempfile.TemporaryDirectory(dir=DATA)
        self.db = sqlite3.connect(str(Path(self.tmp.name) / "prefix.db"))
        self.db.executescript("""
        PRAGMA cache_size=-22000;
        PRAGMA temp_store=FILE;
        PRAGMA journal_mode=OFF;
        PRAGMA synchronous=OFF;
        PRAGMA threads=1;
        CREATE TABLE doc(id INTEGER PRIMARY KEY,t INTEGER,lev INTEGER,src TEXT,h TEXT,u TEXT,b TEXT,k TEXT,pub TEXT);
        CREATE VIRTUAL TABLE ft USING fts5(h,b,content='doc',content_rowid='id');
        CREATE INDEX arrivals ON doc(t);
        """)
        self.active_day = None
        self.pending = []
        self.pos = self.count = 0

    def close(self):
        self.db.close()
        self.tmp.cleanup()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def advance(self, cut):
        if type(cut) is not int or cut < self.now or not midnight(self.start) <= cut < midnight(END, 1):
            raise ValueError("outside replay or moving backwards")
        if self.root is not None and day_at(cut) != self.challenge_day:
            raise ValueError("sealed exercise")
        added = 0
        d = self.active_day or self.start
        while True:
            if self.active_day != d:
                self.pending = (
                    rows(d, feeds=self.feeds, level=self.level)
                    if d != self.challenge_day
                    else [self.root]
                )
                self.active_day = d
                self.pos = 0
            first = self.pos
            while self.pos < len(self.pending) and self.pending[self.pos][0] <= cut:
                self.pos += 1
            if self.pos > first:
                part = self.pending[first : self.pos]
                self.db.executemany(
                    "INSERT INTO doc(t,lev,src,h,u,b,k,pub) VALUES (?,?,?,?,?,?,?,?)",
                    map(evidence, part),
                )
                self.db.execute(
                    "INSERT INTO ft(rowid,h,b) SELECT id,h,b FROM doc WHERE id>?", (self.count,)
                )
                self.count += len(part)
                added += len(part)
            if d == day_at(cut):
                break
            d = str(dt.date.fromisoformat(d) + dt.timedelta(days=1))
        if added:
            self.db.commit()
        self.now = cut
        return added

    def tag(self, n):
        return self.scope + "-D" + str(n)

    def lookup(self, ident, long=False):
        if not isinstance(ident, str) or not re.fullmatch(self.scope + r"-D[1-9]\d{0,8}", ident):
            return None
        r = self.db.execute("SELECT * FROM doc WHERE id=?", (int(ident[14:]),)).fetchone()
        if not r:
            return None
        n, t, lev, s, h, u, b, k, pub = r
        ref = json.loads(k)
        hit = {
            "id": self.tag(n),
            "visible": iso(t),
            "source": s,
            "tier": list(TRACKS)[lev],
            "headline": h,
            "extract": bool(b),
        }
        if s == "wiki":
            hit["edit"] = ref["action"]
        if long:
            hit.update(provenance=ref, published_or_filed=pub or None, locator=u or None, text=b or None)
        return hit

    def ask(self, req):
        """Only JSON data in, JSON data out. No network, shell, load_file or operator clock here."""
        if not isinstance(req, dict):
            raise TypeError()
        op = req.get("op")
        allowed = {
            "agenda": set(),
            "scan": {"hours", "limit", "offset"},
            "follow": {"id"},
            "read": {"id"},
            "search": {"q", "source", "hours", "limit", "offset", "any"},
            "latest": {"source", "hours", "limit", "offset"},
            "timeline": {"q", "source", "hours", "limit", "offset", "any"},
        }
        if op not in allowed or set(req) - {"op"} - allowed[op]:
            raise ValueError()
        if self.now < midnight(self.start):
            raise ValueError()
        result = {
            "as_of": iso(self.now),
            "track": self.track
            if self.root is None
            else ("root" if self.start == self.challenge_day else "root+history"),
        }
        if op == "agenda":
            return dict(
                result,
                tentative=[]
                if self.root is not None
                else [
                    {"statement": iso(et(d, 840)), "press": iso(et(d, 870)), "notice": ANNOUNCED}
                    for d in FOMC_DAYS
                    if self.now <= et(d, 870) <= self.now + 60 * 86400
                ],
            )
        if op == "read":
            return dict(result, document=self.lookup(req.get("id"), True))
        if op == "follow":
            seed = self.lookup(req.get("id"), True)
            links = []
            if seed and seed["locator"]:
                candidates = [seed["locator"]]
                if seed["source"] == "wiki":
                    candidates.extend(seed["provenance"]["links"])
                # Archive references are locators. No network requests or current page redirects.
                for u in dict.fromkeys(candidates):
                    if not u:
                        continue
                    for (n,) in self.db.execute(
                        "SELECT id FROM doc WHERE u=? ORDER BY id DESC LIMIT 12", (u,)
                    ):
                        if self.tag(n) != seed["id"]:
                            links.append(self.lookup(self.tag(n)))
            return dict(result, same_path=links[:40])
        limit = req.get("limit", 12)
        offset = req.get("offset", 0)
        hours = req.get("hours")
        if (
            type(limit) is not int
            or not 1 <= limit <= 50
            or type(offset) is not int
            or not 0 <= offset <= 10**8
        ):
            raise ValueError()
        params = []
        where = []
        if hours is not None:
            if type(hours) is not int or not 1 <= hours <= 24 * 731:
                raise ValueError()
            where.append("t>=?")
            params.append(self.now - hours * 3600)
        if op == "scan":
            # Rotate across source types, using only the currently visible prefix. No case or sector inputs.
            if offset > 5000:
                raise ValueError()
            lower = max(midnight(self.start), self.now - (hours or 24) * 3600)
            buckets = {}
            seen = set()
            for n, src, h in self.db.execute(
                "SELECT id,src,h FROM doc WHERE t>=? AND src!='sec' ORDER BY t DESC,id DESC", (lower,)
            ):
                if h in seen:
                    continue
                if len(buckets.setdefault(src, [])) < limit + offset:
                    buckets[src].append(n)
                    seen.add(h)
            hits = []
            for i in range(limit + offset):
                for ns in buckets.values():
                    if i < len(ns):
                        hits.append(ns[i])
                if len(hits) >= limit + offset:
                    break
            return dict(result, hits=[self.lookup(self.tag(n)) for n in hits[offset : offset + limit]])
        if "source" in req:
            if not re.fullmatch("[a-z_]{2,24}", req["source"]):
                raise ValueError()
            where.append("src=?")
            params.append(req["source"])
        table = "doc"
        order = "id DESC"
        if op != "latest":
            q = req.get("q")
            if not isinstance(q, str) or len(q) > 300:
                raise ValueError()
            terms = re.findall(r"[^\W_]+", q)
            if not 1 <= len(terms) <= 18:
                raise ValueError()
            params.append(
                (" OR " if req.get("any") is True else " AND ").join('"' + x + '"' for x in terms)
            )
            where.append("ft MATCH ?")
            table = "ft JOIN doc ON ft.rowid=doc.id"
            order = "rank,id DESC" if op == "search" else "id"
        elif "source" not in req:
            where.append("src!='sec'")
        sql = (
            "SELECT id FROM "
            + table
            + (" WHERE " + " AND ".join(where) if where else "")
            + " ORDER BY "
            + order
            + " LIMIT ? OFFSET ?"
        )
        ids = self.db.execute(sql, (*params, limit, offset)).fetchall()
        return dict(result, hits=[self.lookup(self.tag(n)) for (n,) in ids])


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--at", required=True)
    a.add_argument("--start", default=START)
    a.add_argument("--track", choices=TRACKS, default="archive")
    a.add_argument("--root", action="store_true")
    a.add_argument("--history", type=int, default=0)
    a.add_argument("--log", action="store_true")
    a.add_argument("--after", action="store_true")
    args = a.parse_args()
    cut = valid_cut(args.at)
    seed = None
    if args.root:
        from roots import load

        seed = load(day_at(cut))
        if not 0 <= args.history < 730:
            raise ValueError("history must be 0..729")
        from stage import DAYS

        args.start = DAYS[max(0, DAYS.index(day_at(cut)) - args.history)]
    with Player(args.track, args.start, seed, args.after) as p:
        p.advance(cut)
        for line in sys.stdin:
            try:
                result = p.ask(json.loads(line))
            except (ValueError, TypeError, KeyError, RecursionError):
                result = {"error": "invalid request"}
            if args.log:
                with (DATA / "searches.jsonl").open("a") as f:
                    f.write(
                        json.dumps(
                            [
                                iso(cut),
                                args.start,
                                args.track,
                                args.root,
                                args.after,
                                line[:1000],
                                hashlib.sha256(json.dumps(result).encode()).hexdigest(),
                            ]
                        )
                        + "\n"
                    )
            print(json.dumps(result, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
