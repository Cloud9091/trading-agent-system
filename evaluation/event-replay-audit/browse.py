"""Offline human review, deliberately outside the replay. No raw HTML or online resources."""

import collections
import csv
import datetime as dt
import json
import re
import sqlite3
from pathlib import Path
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")
groups = [
    (
        "통화·경기",
        r"fed(?:eral reserve)?|central bank|inflation|interest rate[s]?|payrolls|fomc|unemployment|consumer prices|treasur(?:y|ies)|recession",
    ),
    (
        "정책·외교",
        r"tariffs?|sanctions?|export controls?|elections?|embargo|trade war|subsidies|regulators?|ceasefire|antitrust|military|white house|legislation",
    ),
    (
        "기술·연구",
        r"ai|chips?|semiconductors?|quantum|robotics|artificial intelligence|gpu|models?|processors?|datacenters?|data cent[re]+s?|computing|automation|satellites?|spacecraft",
    ),
    (
        "에너지·공급",
        r"energy|electricity|gas|nuclear|batter(?:y|ies)|supply chain|oil|grid|minerals?|steel|copper|lithium|uranium|power supply|shipping|logistics",
    ),
    (
        "의료·바이오",
        r"fda|biotech|phase [123i]+|medical device|trials?|therapy|vaccine|drug approval|medicare|clinical",
    ),
    (
        "도입·계약",
        r"orders?|contracts?|partnership|signs?|selected|launch(?:es|ed)?|collaborat\w*|acquisition|merger|adoption|unveil\w*|commercialization|breakthrough|rollout",
    ),
    (
        "공급 차질·반증",
        r"withdraw\w*|delays?|cancels?|halts?|recall[s]?|lawsuit|breach|outage|shortage[s]?|shutdown|suspend\w*|block\w*|ban[s]?|failed|bankruptcy|cuts?|downgrade\w*",
    ),
    (
        "기업·자본",
        r"ipo|investment|funding|guidance|bond yields?|share offering|spending|financing|acquires?|spin.off|layoffs?|factory|plant|expansion|demand",
    ),
]
categorize = re.compile(
    "|".join(r"(?P<g" + str(i) + r">\b(?:" + rx + r")\b)" for i, (_, rx) in enumerate(groups)),
    re.IGNORECASE,
)
ignore = re.compile(
    r"\b(?:lottery|stock to buy|motley fool|horse racing|football|nfl|soccer|fantasy|stock picks|shareholder alert|class action|watch live|how to watch|price target|stocks? to (?:buy|sell)|casino)\b",
    re.IGNORECASE,
)
terms = re.compile(r"[a-z0-9]{3,}")
stop = {
    "the",
    "with",
    "will",
    "this",
    "for",
    "and",
    "from",
    "into",
    "its",
    "news",
    "after",
    "what",
    "new",
    "over",
    "that",
    "how",
    "why",
    "more",
    "about",
    "not",
    "than",
    "are",
    "has",
    "here",
    "now",
    "live",
    "updates",
    "says",
    "amid",
    "market",
    "reports",
    "launches",
}


def safe(u):
    try:
        a = urlsplit(u or "")
        if a.scheme in ["https", "http"] and a.hostname and not a.username and not a.password:
            return u
    except ValueError:
        pass
    return ""


def pick(db, d):
    pool = []
    counts = collections.Counter()
    for s, t, u in db.execute(
        "SELECT source,title,url FROM lead WHERE day=? AND source IN ('cc','newsmood','gkg','rss')", (d,)
    ):
        if not 25 < len(t) <= 280 or ignore.search(t):
            continue
        m = categorize.search(t)
        if not m:
            continue
        tokens = set(terms.findall(t.lower())) - stop
        key = tuple(sorted(tokens))
        if len(key) < 3:
            continue
        counts.update(tokens)
        pool.append((int(m.lastgroup[1:]), s, t, safe(u), tokens))

    # A reading order only. Correlated reprints are not independent confirmations.
    def score(r):
        return (
            -sum(sorted([min(counts[x], 40) for x in r[4]], reverse=True)[:3]),
            -int(bool(r[3])),
            r[2],
        )

    chosen = []
    per = collections.Counter()
    for i, s, t, u, tokens in sorted(pool, key=score):
        if per[i] >= 3 or any(
            len(old & tokens) >= 0.52 * min(len(old), len(tokens)) for *_, old in chosen
        ):
            continue
        chosen.append((i, s, t, u, tokens))
        per[i] += 1
        if len(chosen) == 3 * len(groups):
            break
    return [[groups[i][0], s, t, u] for i, s, t, u, _ in sorted(chosen)]


def make(db, d):
    world = []
    for category, summary, urls, origin in db.execute(
        "SELECT category,summary,external_links,origin FROM retrospective WHERE day=?", (d,)
    ):
        world.append([category, summary, [v for u in json.loads(urls) if (v := safe(u))], safe(origin)])
    direct = []
    for s, t, title, url in db.execute(
        "SELECT source, reported_utc, title, url FROM lead WHERE day=? AND source IN ('fed','nasa','nvidia','register') AND (source!='register' OR reference IN (SELECT number FROM issue WHERE day=? AND kind!='Notice')) ORDER BY source, title",
        (d, d),
    ):
        label = dt.datetime.fromisoformat(t).astimezone(ET).strftime("%H:%M") if t else "일자"
        direct.append([s, label, title, safe(url)])
    return [pick(db, d), world, direct]


def main():
    db = sqlite3.connect("file:inventory.sqlite?mode=ro", uri=True)
    records = {}
    with open("daily.csv") as f:
        for r in csv.DictReader(f):
            d = r["day_et"]
            records[d] = {
                "n": sum(int(r[k]) for k in ["gkg", "cc", "newsmood", "rss"]),
                "sources": {k: int(r[k]) for k in ["gkg", "cc", "newsmood", "rss"]},
                "data": make(db, d),
            }
            if len(records) % 100 == 0:
                print(d, flush=True)
    assert len(records) == 730 and all(r["data"][1] and r["n"] > 0 for r in records.values())
    data = (
        json.dumps(records, ensure_ascii=False, separators=(",", ":"))
        .replace("<", r"\u003c")
        .replace(">", r"\u003e")
        .replace("&", r"\u0026")
    )
    Path("review.html").write_text(Path("review.template.html").read_text().replace("@@DATA@@", data))
    print(
        "days, media previews, world rows, official rows",
        len(records),
        *(sum(len(r["data"][j]) for r in records.values()) for j in range(3)),
    )


if __name__ == "__main__":
    main()
