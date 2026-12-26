"""Create a human review desk only. No trading labels or future returns. Never loaded by player."""

import collections
import datetime as dt
import html
import json
import re
import sqlite3
import sys
from pathlib import Path

words = re.compile(r"[a-zA-Z][a-zA-Z0-9-]{2,}")
stop = {
    "a",
    "the",
    "with",
    "into",
    "deal",
    "end",
    "about",
    "against",
    "under",
    "your",
    "through",
    "become",
    "march",
    "like",
    "high",
    "open",
    "what",
    "from",
    "hours",
    "before",
    "year",
    "news",
    "company",
    "while",
    "analysts",
    "how",
    "more",
    "most",
    "where",
    "market",
    "after",
    "that",
    "will",
    "stock",
    "says",
    "price",
    "trading",
    "first",
    "america",
    "states",
    "group",
    "american",
    "companies",
    "today",
    "new",
    "this",
    "report",
    "amid",
    "set",
    "part",
    "over",
    "not",
    "and",
    "any",
    "its",
    "takes",
    "has",
    "for",
    "announces",
    "largest",
    "can",
    "day",
    "time",
    "next",
    "economy",
    "since",
    "update",
    "latest",
    "business",
    "world",
    "shares",
    "stocks",
    "who",
    "global",
    "million",
    "billion",
    "three",
    "financial",
    "why",
    "you",
    "are",
    "trillion",
    "one",
    "now",
    "out",
    "launch",
    "grows",
    "s",
    "as",
    "gains",
    "us",
    "growth",
    "data",
    "results",
    "plan",
    "close",
    "china",
    "united",
    "markets",
    "could",
    "hits",
    "makes",
    "despite",
    "investors",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
    "across",
    "said",
    "buy",
    "top",
    "may",
    "january",
    "february",
    "april",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
}


def terms(s):
    return {k for k in words.findall(s.lower()) if k not in stop}


macro = re.compile(
    r"\b(?:fed|central bank|fomc|treasury|cpi|inflation|payroll|interest rates?|rate cuts?|rate hike|jobs report|unemployment|gdp|economic growth|tariffs?|export (?:controls|rules|restrictions)|trade (?:talks|deal|agreement|war)|sanctions?|regulat\w*|tax bill|election|budget|strike|ceasefire|truce|oil|supply chain|shutdown|bank run|recession|antitrust|court rules|white house|ai|space|nuclear|chip[s]?|electricity|earthquake|storm|hurricane|european (?:commission|union)|technology|shortage|wildfires?|debt|rail|factory|health|energy|solar|trade|shipments?|disaster|military|ban)\b",
    re.IGNORECASE,
)
industry = re.compile(
    r"\b(?:artificial intelligence|ai|model|data centers?|nuclear|grids?|charging|batter(?:ies|y)|energy|power|renewable|hydrogen|uranium|robot\w*|crypto|satellites?|industrial|hospital|device|medical|technology|chips?|semiconductor\w*|quantum|bank|electric\w*|farm\w*|transport\w*|aircraft|lithium|copper|steel|solar|factory|logistics|space|agriculture|biotech\w*|fda|drug|clinical|cloud|cyber\w*|platform|network|flights?|cargo|automotive|vehicle|auto|delivery|software|chipmaker|supply|utility|offshore|automation|cancer|EVs?|wind|crude|airline|construction|fuel|gas|ore|water|trade|reactor|defen[cs]e)\b",
    re.IGNORECASE,
)
action = re.compile(
    r"\b(?:first|new|unveils?|launch\w*|test[s]?|approv\w*|announc\w*|trial[s]?|suspend\w*|deliver\w*|expan\w*|shuts?|prepares?|disrupt\w*|shortage|cuts?|open\w*|delay\w*|supplier|shares?|orders?|breakthrough|deal|sale[s]?|contracts?|develop\w*|build\w*|invest\w*|reveal\w*|halts?|funding|partners?|award\w*|reports?|buys?|regulation\w*|slump[s]?|reject\w*|bankrupt\w*|ban[s]?|challenge\w*|unveil\w*|pilot|ramp|partnership|start\w*|acqui\w*|sign\w*|withdraw\w*|cancel\w*|recall\w*)\b",
    re.IGNORECASE,
)
bad = re.compile(
    r"\b(?:shares? of|stocks? to|picks?|to buy|best|cash back|gambling|soccer|NFL|medal|charged with|lottery|football|footballer|poker|NBA|should you|here.s|price target|how to|what to|what is|why|investor alert|opinion|live updates|free shipping|betting|watch live|top \d|dividend|Motley Fool|bought|insider selling|trading alert|your|weather forecast|sweepstakes|celebrity|consumer review|Everything You|epl|bowl|presale|analyst ratings?|prediction|short interest|stock rating|class action|earnings call transcript|lowers? holdings|price forecast|etf holdings|rating|nasdaq:|NYSE:)\b",
    re.IGNORECASE,
)


def collect(db, day):
    rows = []
    for r in db.execute(
        "select rowid,source,title,url,reference from lead where day=? and source in ('gkg','newsmood','rss','nasa','nvidia','fed') order by rowid",
        (day,),
    ):
        n, s, t, u, _ref = r
        t = html.unescape(t.split(" | ")[0]).strip()
        if not 31 < len(t) <= 215 or bad.search(t):
            continue
        ts = terms(t)
        if len(ts) < 3:
            continue
        rows.append({"key": "L" + str(n), "src": s, "title": t, "url": u or "", "terms": ts})
    c = collections.Counter(w for r in rows for w in r["terms"])

    def freq(x):
        return sum(sorted([min(c[k], 90) ** 0.6 for k in x["terms"]], reverse=True)[:3])

    def near(a, b):
        return len(a["terms"] & b["terms"]) >= min(2, len(b["terms"]))

    def score(r):
        t = r["title"]
        return (
            freq(r)
            + 6 * bool(macro.search(t))
            + 4 * bool(action.search(t))
            + 65 * bool(re.search("FOMC statement", t))
            - 6
            * bool(
                re.search(r"\b(Stock|nasdaq|Dow Jones|Shares|S&P 500|Market today)\b", t, re.IGNORECASE)
            )
        )

    a = max(rows, key=score)
    other = [r for r in rows if not near(a, r) and industry.search(r["title"])]

    def extra(r):
        return (
            6 * len(set(industry.findall(r["title"])))
            + 8 * len(set(action.findall(r["title"])))
            + 3 * (r["src"] in ("nvidia", "nasa"))
            - abs(len(r["title"]) - 92) * 0.075
            + min(7, freq(r) * 0.45)
        )

    b = max(other or rows, key=extra)
    q = []
    for n, cat, t, links in db.execute(
        "select rowid,category,summary,external_links from retrospective where day=?", (day,)
    ):
        t = re.sub(r"\s+([,.;])", r"\1", t)
        q.append(
            {"key": "W" + str(n), "src": cat, "title": t, "url": json.loads(links)[0], "terms": terms(t)}
        )

    def rank(r):
        return (
            (14 if r["src"].lower() in ("business and economy", "science and technology") else 0)
            + 4 * len(set(macro.findall(r["title"])))
            + min(7, freq(r) * 0.45)
            + 4 * bool(action.search(r["title"]))
            - 4 * near(a, r)
        )

    w = max(q, key=rank)
    for x in [a, b, w]:
        x.pop("terms", None)
    return [a, b, w]


def make():
    db = sqlite3.connect("file:../event-replay-audit/inventory.sqlite?mode=ro", uri=True)
    db.execute("pragma cache_size=-32000")
    with Path("desk.jsonl").open("w") as f:
        for n in range(730):
            day = str(dt.date(2024, 12, 25) + dt.timedelta(days=n))
            print(json.dumps([day, *collect(db, day)], ensure_ascii=False), file=f, flush=True)


if __name__ == "__main__":
    if len(sys.argv) == 1:
        make()
    else:
        for line in Path("desk.jsonl").read_text().splitlines():
            d, *items = json.loads(line)
            if not sys.argv[1] <= d[:7] <= sys.argv[-1][:7]:
                continue
            print(
                d[2:].replace("-", ""),
                *(x["title"][:size] for x, size in zip(items, [77, 80, 87])),
                sep="|",
            )
