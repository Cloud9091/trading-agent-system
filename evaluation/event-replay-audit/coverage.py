"""Reconcile inventory and baseline by day. US day and UTC file labels are separate."""

import argparse
import csv
import datetime as dt
import gzip
import json
import sqlite3
from collections import Counter, defaultdict
from pathlib import Path
from statistics import median
from zoneinfo import ZoneInfo


def save(name, records):
    with open(name + ".csv", "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(records[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(records)


def main(base, path):
    db = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)
    prev = base / "swing-replay-2y"
    old = sqlite3.connect((prev / "history.sqlite").resolve().as_uri() + "?mode=ro", uri=True)
    with (prev / "calendar.csv").open() as f:
        cal = {r["ET"]: r for r in csv.DictReader(f)}
    days = [str(dt.date(2024, 12, 25) + dt.timedelta(days=i)) for i in range(730)]
    assert list(cal) == days and sum(int(r["session"]) for r in cal.values()) == 501
    for d, k, n in old.execute(
        "SELECT day,kind,count(*) FROM event WHERE day BETWEEN ? AND ? GROUP BY day,kind",
        (days[0], days[-1]),
    ):
        assert int(cal[d][k]) == n, (d, k, n)
    print("legacy rows / days")
    for k in list(next(iter(cal.values())))[3:]:
        print(k, sum(int(v[k]) for v in cal.values()), sum(int(v[k]) > 0 for v in cal.values()))
    manifest = json.loads(Path("manifest.json").read_text())
    assert list(manifest) == days
    stats = defaultdict(Counter)
    for d, s, n in db.execute("SELECT * FROM source_days"):
        stats[d][s] += n
    for d, n, u in db.execute(
        "SELECT day,count(*),sum(json_array_length(external_links)) FROM retrospective GROUP BY day"
    ):
        stats[d]["retrospective"] = n
        stats[d]["links"] = u
    for f in Path("pr").glob("*.csv.gz"):
        with gzip.open(f, "rt") as stream:
            for _, stamp, _ in csv.reader(stream):
                if stamp:
                    day = str(
                        dt.datetime.fromisoformat(stamp).astimezone(ZoneInfo("America/New_York")).date()
                    )
                    stats[day]["wire_modified"] += 1
    for p in Path("observations").glob("*.csv.gz"):
        day = str(
            dt.datetime.strptime(p.name[:14], "%Y%m%d%H%M%S")
            .replace(tzinfo=dt.UTC)
            .astimezone(ZoneInfo("America/New_York"))
            .date()
        )
        stats[day]["gkg_samples"] += 1
    for d, report, seen in db.execute(
        "SELECT day,reported_utc,observed_utc FROM lead WHERE source='rss'"
    ):
        lag = (dt.datetime.fromisoformat(seen) - dt.datetime.fromisoformat(report)).total_seconds()
        stats[d]["rss_delay_gt_60m"] += int(lag > 3600)
    keys = [
        "retrospective",
        "links",
        "rss",
        "rss_delay_gt_60m",
        "newsmood",
        "gkg",
        "gkg_samples",
        "cc",
        "fed",
        "nasa",
        "nvidia",
        "register",
        "inspection",
        "hn_ai",
        "wire_modified",
    ]
    daily = []
    for d in days:
        stat = stats[d]
        assert int(cal[d]["world"]) == stat["retrospective"] and int(cal[d]["rss"]) == stat["rss"]
        row = {"day_et": d, "session": int(cal[d]["session"]), **{k: stat[k] for k in keys}}
        row.update(
            sec_index=int(cal[d]["sec"]),
            no_rss=int(not stat["rss"]),
            no_gkg_sample=int(not stat["gkg_samples"]),
            wide_news_sources=sum(stat[k] > 0 for k in ("gkg", "cc", "rss", "newsmood")),
            requires_review=1,
        )
        daily.append(row)
    save("daily", daily)
    monthly = []
    for m in sorted({d[:7] for d in days}):
        subset = [r for r in daily if r["day_et"].startswith(m)]
        monthly.append(
            {
                "month_et": m,
                "days": len(subset),
                **{
                    k: sum(d[k] for d in subset)
                    for k in daily[0]
                    if k not in ["day_et", "wide_news_sources"]
                },
                "one_or_zero_wide_source_days": sum(d["wide_news_sources"] <= 1 for d in subset),
            }
        )
    save("monthly", monthly)
    save(
        "manifest_utc",
        [
            {
                "day_utc": d,
                **{k: manifest[d].get(k, 0) for k in ("gkg", "export", "mentions", "gkg_bytes", "cc")},
            }
            for d in days
        ],
    )
    print("coverage")
    for k in list(daily[0])[1:]:
        group = [r[k] for r in daily]
        print(k, sum(group), sum(x > 0 for x in group), min(group), median(group), max(group))
    print("sources", Counter(d["wide_news_sources"] for d in daily))
    print(
        "inspection",
        db.execute(
            """SELECT count(*),count(filed),sum(has_later_note),sum(substr(filed,1,10)<issue_day),sum(substr(updated,1,10)>substr(filed,1,10)) FROM inspection"""
        ).fetchone(),
    )
    print("register", db.execute("""SELECT kind,count(*) FROM issue GROUP BY kind""").fetchall())
    print(
        "matched",
        db.execute(
            """SELECT count(*) FROM inspection JOIN issue USING(number) WHERE substr(filed,1,10)<day"""
        ).fetchone(),
    )
    print("inspection gaps", db.execute("SELECT count(*) FROM gaps").fetchone())
    print("source files", Counter(f.name.split("-")[0] for f in Path("register").glob("*.json.gz")))
    print(
        "news",
        db.execute(
            """SELECT count(*),sum(url LIKE 'http%') FROM lead WHERE source IN ('newsmood','rss','gkg','cc')"""
        ).fetchone(),
    )
    print(
        "publications",
        db.execute(
            """SELECT source, count(*), count(DISTINCT day) FROM lead GROUP BY source"""
        ).fetchall(),
    )
    print(
        "wiki",
        db.execute(
            "SELECT count(*), sum(json_array_length(external_links)) FROM retrospective"
        ).fetchone(),
    )
    print(
        "gov-date",
        db.execute(
            """SELECT number, filed, day, substr(issue.title,1,85) FROM issue JOIN inspection USING(number) WHERE filed IS NOT NULL AND substr(filed,1,10)<day AND issue.title LIKE '%tariff%' ORDER BY filed LIMIT 3"""
        ).fetchall(),
    )
    assert len(monthly) == 25 and len(daily) == 730 and len({r["day_et"] for r in daily}) == 730


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("base", type=Path)
    p.add_argument("--db", type=Path, default=Path("inventory.sqlite"))
    a = p.parse_args()
    main(a.base, a.db)
