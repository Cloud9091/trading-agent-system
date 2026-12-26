"""Local, offline news inventory. No returns or recommendations. Not the model's database."""

import argparse
import csv
import datetime as dt
import gzip
import html
import json
import os
import re
import sqlite3
from pathlib import Path
from urllib.parse import urljoin
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")
START, END = "2024-12-25", "2026-12-24"
os.umask(0o077)


def clean(raw):
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", raw)).split())


def events(directory):
    """Late snapshots used to find omitted stories. Never part of historical AI input."""
    for path in sorted(directory.glob("wiki-*")):
        parts = re.split(
            r'id="(\d{4}_[A-Za-z]+_\d{1,2})" class="current-events-main vevent"', path.read_text()
        )
        for label, body in zip(parts[1::2], parts[2::2]):
            day = dt.datetime.strptime(label, "%Y_%B_%d").date().isoformat()
            if not START <= day <= END:
                continue
            body = (
                body.split("current-events-content description")[-1]
                .split("<!--")[0]
                .split('<div class="navbox')[0]
                .split("</div>")[0]
            )
            section = "World"
            for match in re.finditer(
                r"<p><b>(.*?)</b></p>|<li[^>]*>((?:(?!<li|</li>).)*)</li>", body, re.DOTALL
            ):
                if match[1]:
                    section = clean(match[1])
                    continue
                item = match[2]
                links = list(
                    dict.fromkeys(
                        html.unescape(s)
                        for s in re.findall(r'href="(https?://[^"]+)"[^>]*class="external', item)
                    )
                )
                if not links:
                    continue
                summary = clean(
                    re.sub(r'<a [^>]*class="external[^"]*"[^>]*>.*?</a>', "", item, flags=re.DOTALL)
                )
                if len(summary) < 12:
                    continue
                origin = (
                    "https://en.wikipedia.org/wiki/Portal:Current_events/" + path.name[5:] + "#" + label
                )
                yield day, section, summary, links, origin


def read_json(path):
    with gzip.open(path, "rt") as f:
        return json.load(f)


def iso(stamp):
    if stamp.tzinfo is None:
        raise ValueError("timezone missing")
    return stamp.astimezone(dt.UTC).isoformat(timespec="microseconds")


def build(base, out):
    old = base / "swing-replay-2y"
    history = sqlite3.connect((old / "history.sqlite").resolve().as_uri() + "?mode=ro", uri=True)
    history.execute("PRAGMA query_only=ON")
    tmp = out.with_suffix(".building")
    if tmp.exists():
        raise SystemExit(f"check unfinished build first: {tmp}")
    db = sqlite3.connect(tmp)
    db.executescript("""
    PRAGMA cache_size=-24000;
    PRAGMA temp_store=FILE;
    PRAGMA threads=1;
    CREATE TABLE lead(day TEXT, source TEXT, reported_utc TEXT, observed_utc TEXT, title TEXT, url TEXT, reference TEXT);
    CREATE TABLE retrospective(day TEXT, category TEXT, summary TEXT, external_links TEXT, origin TEXT);
    CREATE TABLE inspection(number TEXT PRIMARY KEY, filed TEXT, updated TEXT, issue_day TEXT, has_later_note INTEGER, first_listing TEXT, title TEXT, url TEXT);
    CREATE TABLE issue(number TEXT PRIMARY KEY, day TEXT, kind TEXT, title TEXT, url TEXT, agencies TEXT);
    CREATE TABLE gaps(source TEXT, block TEXT, expected INTEGER, actual INTEGER);
    """)

    def add(day, source, pub, seen, title, url, ref):
        if not START <= day <= END or not title:
            return
        db.execute("INSERT INTO lead VALUES(?,?,?,?,?,?,?)", (day, source, pub, seen, title, url, ref))

    for d, cat, summary, links, origin in events(old / "raw"):
        db.execute(
            "INSERT INTO retrospective VALUES(?,?,?,?,?)",
            (d, cat, summary, json.dumps(links, ensure_ascii=False), origin),
        )
    for d, title, ref in history.execute("SELECT day,title,ref FROM event WHERE kind='nvidia'"):
        add(d, "nvidia", None, None, title, ref, None)
    for r in json.loads((old / "raw/fed").read_bytes()):
        if (
            not r.get("d")
            or not START <= str(dt.datetime.strptime(r["d"].split()[0], "%m/%d/%Y").date()) <= END
        ):
            continue
        t = dt.datetime.strptime(r["d"], "%m/%d/%Y %I:%M:%S %p").replace(tzinfo=ET)
        add(
            str(t.date()),
            "fed",
            iso(t),
            None,
            clean(r["t"]),
            urljoin("https://www.federalreserve.gov/", r["l"]),
            r.get("pt"),
        )
    seen = set()
    for path in sorted((old / "raw").glob("nasa*")):
        for r in json.loads(path.read_bytes()):
            if r["link"] in seen:
                continue
            seen.add(r["link"])
            t, v = [dt.datetime.fromisoformat(r[k] + "+00:00") for k in ("date_gmt", "modified_gmt")]
            add(
                str(max(t, v).astimezone(ET).date()),
                "nasa",
                iso(t),
                None,
                clean(r["title"]["rendered"]),
                r["link"],
                "modified=" + iso(v),
            )
    for path in sorted(Path("register").glob("issue-*.json.gz")):
        j = read_json(path)
        for r in j["results"]:
            db.execute(
                "INSERT OR IGNORE INTO issue VALUES(?,?,?,?,?,?)",
                (
                    r["document_number"],
                    r["publication_date"],
                    r["type"],
                    r["title"],
                    r["html_url"],
                    " | ".join((a.get("name") or a.get("raw_name") or "") for a in r["agencies"]),
                ),
            )
    for path in sorted(Path("register").glob("inspection-*.json.gz")):
        j = read_json(path)
        day = path.name[11:21]
        if j.get("count") != len(j["results"]):
            db.execute(
                "INSERT INTO gaps VALUES('inspection',?,?,?)", (day, j.get("count"), len(j["results"]))
            )
        for r in j["results"]:
            db.execute(
                "INSERT OR IGNORE INTO inspection VALUES(?,?,?,?,?,?,?,?)",
                (
                    r["document_number"],
                    r.get("filed_at"),
                    r.get("pdf_updated_at"),
                    r.get("publication_date"),
                    int(bool(r.get("editorial_note"))),
                    day,
                    r.get("title"),
                    r.get("html_url"),
                ),
            )
    for n, d, k, title, url in db.execute("SELECT number,day,kind,title,url FROM issue"):
        add(d, "register", None, None, title, url, n)
    for n, t, title, url in db.execute(
        "SELECT number,filed,title,url FROM inspection WHERE filed IS NOT NULL"
    ):
        stamp = dt.datetime.fromisoformat(t)
        add(str(stamp.astimezone(ET).date()), "inspection", iso(stamp), None, title, url, n)
    db.commit()
    print("curated and agencies ready", flush=True)
    with (old / "news.csv").open() as f:
        for r in csv.DictReader(f):
            t, observed = [dt.datetime.fromisoformat(r[k]) for k in ("pub", "collected")]
            assert t <= observed and str(observed.astimezone(ET).date()) == r["day"]
            add(r["day"], "rss", iso(t), iso(observed), r["title"], None, r["ref"])
    with gzip.open(base / "blind-replay/headlines.csv.gz", "rt") as f:
        for d, n, h, t in csv.reader(f):
            stamp = dt.datetime.fromtimestamp(int(t), ET)
            add(
                str(stamp.date()),
                "hn_ai",
                iso(stamp),
                None,
                h,
                "https://news.ycombinator.com/item?id=" + n,
                n,
            )
    import duckdb

    q = duckdb.connect(config={"threads": 1, "memory_limit": "192MB"})
    q.execute("SET TimeZone='UTC'")
    q.execute("SELECT ts,title,link,source_id FROM 'news.parquet'")
    while batch := q.fetchmany(2000):
        for t, h, url, src in batch:
            add(str(t.astimezone(ET).date()), "newsmood", iso(t), None, h, url, src)
    q.close()
    db.commit()
    print("archived headlines ready", flush=True)
    for path in sorted(Path("cc").glob("*.csv.gz")):
        with gzip.open(path, "rt") as f:
            for ts, url, title, ref in csv.reader(f):
                t = dt.datetime.fromisoformat(ts)
                add(str(t.astimezone(ET).date()), "cc", None, iso(t), title, url, path.name + "#" + ref)
    for index, path in enumerate(sorted(Path("observations").glob("*.csv.gz"))):
        times = {}
        with gzip.open(path, "rt") as f:
            for ts, url, title in csv.reader(f):
                if ts not in times:
                    t = dt.datetime.strptime(ts, "%Y%m%d%H%M%S").replace(tzinfo=dt.UTC)
                    times[ts] = (str(t.astimezone(ET).date()), iso(t))
                d, slot = times[ts]
                add(d, "gkg", None, None, title, url, slot)
        if not index % 100:
            db.commit()
    db.executescript("""
    CREATE INDEX issue_day_idx ON issue(day,kind);
    CREATE INDEX by_day ON lead(day,source);
    CREATE INDEX by_event_day ON retrospective(day);
    CREATE VIEW source_days AS SELECT day,source,count(*) AS rows FROM lead GROUP BY day,source;
    """)
    for r in db.execute(
        "SELECT source,count(*),count(DISTINCT day),min(day),max(day) FROM lead GROUP BY source"
    ):
        print(r)
    print(
        "retrospective",
        db.execute(
            "SELECT count(*),count(DISTINCT day),sum(json_array_length(external_links)) FROM retrospective"
        ).fetchone(),
    )
    assert db.execute("PRAGMA quick_check").fetchone() == ("ok",)
    db.close()
    history.close()
    tmp.replace(out)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("base", type=Path, help="parent of swing-replay-2y and blind-replay")
    parser.add_argument("--out", type=Path, default=Path("inventory.sqlite"))
    a = parser.parse_args()
    build(a.base, a.out)
