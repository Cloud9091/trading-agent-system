"""Compile independent source partitions keyed by first *available* date in New York."""

import csv
import datetime as dt
import gzip
import html
import json
import math
import os
import re
import sqlite3
import sys
from collections import Counter, OrderedDict
from pathlib import Path
from zoneinfo import ZoneInfo

os.umask(0o077)
ET = ZoneInfo("America/New_York")
AUD = Path("../event-replay-audit")
DATA = Path("data")
DAYS = [str(dt.date(2024, 12, 25) + dt.timedelta(days=n)) for n in range(730)]
START, END = DAYS[0], DAYS[-1]
# 0: receipt/capture/revision; 1: archival slot (+1h); 2: dated metadata; 3: unversioned leads
FEEDS = (
    "base",
    "windows",
    "captures",
    "revisions",
    "stories",
    "primary",
    "filings",
    "fronts",
    "register",
    "metadata",
    "bea",
    "bls",
)
FIELDS = ("at", "level", "source", "title", "url", "body", "ref", "reported")


def timestamp(s):
    d = dt.datetime.fromisoformat(s)
    if not d.tzinfo:
        raise ValueError("offset required")
    return math.ceil(d.timestamp())


def midnight(d, offset=0):
    return int((dt.datetime.fromisoformat(d).replace(tzinfo=ET) + dt.timedelta(days=offset)).timestamp())


def day_at(t):
    return str(dt.datetime.fromtimestamp(t, ET).date())


def iso(t):
    return dt.datetime.fromtimestamp(t, ET).isoformat()


def original():
    db = sqlite3.connect((AUD / "inventory.sqlite").resolve().as_uri() + "?mode=ro", uri=True)
    db.execute("pragma cache_size=-16000")
    return db


def base():
    db = original()
    for s, r, o, h, u, k in db.execute(
        "SELECT source,reported_utc,observed_utc,title,url,reference FROM lead WHERE source in ('cc','rss','gkg','fed','nasa')"
    ):
        if not h:
            continue
        if s in ("cc", "rss") and o:
            yield (
                max(timestamp(o), timestamp(r) if r else 0),
                0,
                s,
                h,
                u,
                "",
                k if s == "cc" else "receipt " + o,
                r,
            )
        elif s == "gkg":
            yield timestamp(k) + 3600, 1, s, h, u, "", k, ""
        elif s == "fed" and u and u.endswith(".htm"):
            yield timestamp(r), 2, s, h, u, "", "release title", r
        elif s == "nasa" and k.startswith("modified=") and k[9:]:
            yield max(timestamp(r), timestamp(k[9:])), 2, s, h, u, "", k, r
    # Do not expose subsequent issue day, docket note, or prepublication URL slug.
    for n, r, m, h in db.execute(
        "select number,filed,updated,title from inspection where has_later_note=0 and updated is not null and filed is not null"
    ):
        if m and r and h:
            yield (
                max(timestamp(r), timestamp(m)) + 3600,
                2,
                "inspection",
                h,
                "",
                "",
                n + " updated " + m,
                r,
            )
    db.close()


def after():
    yield from windows("after")


def windows(folder="windows"):
    for p in sorted((DATA / folder).glob("*.csv.gz")):
        slot = dt.datetime.strptime(p.name[:14], "%Y%m%d%H%M%S").replace(tzinfo=dt.UTC)
        t = int(slot.timestamp()) + 3600
        stamp = slot.isoformat()
        with gzip.open(p, "rt") as f:
            for ts, u, h in csv.reader(f):
                if ts > p.name[:14]:
                    continue
                yield t, 1, "gkg" if folder == "windows" else "gkg_close", h, u, "", stamp, ""


def files(folder):
    for p in sorted((DATA / folder).glob("*.json.gz")):
        with gzip.open(p) as f:
            yield p, json.load(f)


def metadata():
    with gzip.open(DATA / "metadata.ndjson.gz", "rt") as f:
        for line in f:
            r, h, u, src, b = json.loads(line)
            yield timestamp(r), 3, "newsmood", h, u, b, "unversioned " + (src or "unknown"), r


def register():
    numbers = set()
    for p, j in files("register"):
        for r in j["results"]:
            n = r["document_number"]
            if n in numbers:
                continue
            numbers.add(n)
            d = r["publication_date"]
            yield midnight(d, 1), 2, "register", r["title"], r["html_url"], r.get("abstract") or "", n, d


def captures():
    # Some supplementary buffers start at the same byte as a daily sample.
    seen = set()
    for folder in ["captures", "fill"]:
        for p, obj in files(folder):
            for stamp, u, h, s, b, ident, i, j in obj["rows"]:
                if ident in seen:
                    continue
                seen.add(ident)
                yield (
                    timestamp(stamp),
                    0,
                    "warc",
                    h,
                    u,
                    (s + "\n" + b).strip(),
                    [obj["path"], ident, i, j, stamp],
                    "",
                )


def stories():
    for _, rows in files("stories"):
        for t, ident, h, u in rows:
            yield (
                int(t),
                3,
                "hn",
                h,
                u,
                "",
                "https://news.ycombinator.com/item?id=" + str(ident),
                iso(int(t)),
            )


LINK = re.compile(r"\[(https?://[^\s\]]+)[^\]]*\]")


def statements(text):
    # Extract only cited statements as they appeared in this revision, never expand live templates.
    for raw in re.sub(r"<!--.*?-->", "", text, flags=re.DOTALL).splitlines():
        if not raw.lstrip().startswith("*"):
            continue
        urls = tuple(dict.fromkeys(html.unescape(u) for u in LINK.findall(raw)))
        if not urls:
            continue
        h = LINK.sub("", raw.lstrip(" *"))
        h = re.sub(r"\[\[(?:[^\[\]]*\|)?([^\[\]]+)\]\]", r"\1", h)
        h = re.sub(r"\{\{[^{}]*\}\}|<[^>]*>|'{2,}", "", h)
        h = re.sub(r"\s+([,:.;])", r"\1", " ".join(html.unescape(h).split()))
        if len(h) > 10:
            yield h, urls


def revisions():
    for _, j in files("revisions"):
        previous = set()
        for stamp, r, text in sorted(j["edits"]):
            current = set(statements(text))
            for action, diff in [("removed", previous - current), ("added", current - previous)]:
                for h, urls in sorted(diff):
                    yield (
                        timestamp(stamp),
                        0,
                        "wiki",
                        h,
                        urls[0],
                        "",
                        {"action": action, "oldid": r, "portal": j["day"], "links": urls, "at": stamp},
                        "",
                    )
            previous = current


def bls():
    for line in Path("bls.txt").read_text().splitlines():
        day, number, headline, link = line.split("|")
        published = dt.datetime.fromisoformat(day).replace(hour=8, minute=30, tzinfo=ET).isoformat()
        yield timestamp(published), 2, "bls", headline, link, "", number, published


def bea():
    for p, j in files("bea"):
        release = j["at"]
        yield timestamp(release), 2, "bea", j["title"], j["url"], "", j["embargo"], release
        m = j["modified"]
        if not m or not j["excerpt"]:
            continue
        updated = dt.datetime.strptime(m, "%m/%d/%y" if len(m.split("/")[-1]) == 2 else "%m/%d/%Y")
        t = max(timestamp(release), midnight(str(updated.date()), 1))
        yield t, 2, "bea_text", j["title"], j["url"], j["excerpt"], "modified " + m, release


def primary():
    for p, j in files("primary"):
        r, m = j["published"], j["modified"]
        if not r or not m:
            continue
        t = timestamp(r)
        if p.name.startswith("fed-"):
            d = dt.datetime.strptime(m, "%B %d, %Y").date()
            t = max(t, midnight(str(d), 1))
            src = "fed_text"
        else:
            t = max(t, timestamp(m))
            src = "wire"
        yield (
            t,
            2,
            src,
            j["title"],
            j["url"],
            re.sub(r"Share\s*(?:-->\s*)+", "", j["body"]),
            "modified " + m,
            r,
        )


def filings():
    p = DATA / "filings.csv.gz"
    if not p.is_file():
        return
    with gzip.open(p, "rt") as f:
        for r, d, cik, acc, form, items, doc in csv.reader(f):
            if not r or not d:
                continue
            link = f"https://www.sec.gov/Archives/edgar/data/{int(cik)}/{acc.replace('-', '')}/{doc}"
            yield (
                max(timestamp(r) + 3600, midnight(d, 1)),
                2,
                "sec",
                f"{form} CIK {cik} " + ("items " + items if items else ""),
                link,
                "",
                acc,
                r,
            )


def fronts():
    for source in ("techmeme", "memeorandum"):
        for p, j in files(source):
            t = (
                timestamp(j["at"])
                if j.get("at")
                else int(dt.datetime.fromisoformat(j["day"]).replace(hour=18, tzinfo=ET).timestamp())
            )
            for u, h in j["rows"]:
                yield t, 1, source, h, u, "", j["ref"], ""


def compile_feed(feed):
    folder = DATA / "shards" / feed
    folder.mkdir(parents=True, exist_ok=True)
    handles = OrderedDict()
    total = Counter()
    begin, end = midnight(START), midnight(END, 1)
    for t, lev, s, h, u, b, k, r in globals()[feed]():
        if not begin <= t < end:
            continue
        day = day_at(t)
        f = handles.pop(day, None)
        if f is None:
            if len(handles) >= 20:
                handles.popitem(last=False)[1].close()
            f = gzip.open(  # noqa: SIM115 - 20-file LRU, closed on eviction and at end of feed
                folder / (day + ".part"), "at" if total[day] else "wt", encoding="utf8", compresslevel=1
            )
        handles[day] = f
        row = (t, lev, s, h, u or "", b, k, r or "")
        f.write(json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n")
        total[day] += 1
    for f in handles.values():
        f.close()
    for d in DAYS:
        out = folder / (d + ".gz")
        if total[d]:
            (folder / (d + ".part")).replace(out)
        elif out.exists():
            out.write_bytes(gzip.compress(b""))
    print(feed, sum(total.values()), sum(bool(v) for v in total.values()), flush=True)


def ordering(row):
    k = row[6]
    return (
        row[0],
        k["oldid"] if row[2] == "wiki" else 0,
        row[2],
        0 if row[2] == "wiki" and k["action"] == "removed" else 1,
    )


def rows(day, feeds=FEEDS, level=3):
    batch = []
    for feed in feeds:
        p = DATA / "shards" / feed / (day + ".gz")
        if p.exists():
            with gzip.open(p, "rt") as f:
                for line in f:
                    row = json.loads(line)
                    if row[1] <= level:
                        batch.append(row)
    captured = {(r[0], r[6][1]) for r in batch if r[2] == "warc" and r[6][1]}
    if captured:
        batch = [r for r in batch if r[2] != "cc" or (r[0], r[6].split("#")[-1]) not in captured]
    batch.sort(key=ordering)
    return batch


if __name__ == "__main__":
    for feed in sys.argv[1:] or FEEDS:
        if feed not in (*FEEDS, "after"):
            raise ValueError(feed)
        compile_feed(feed)
