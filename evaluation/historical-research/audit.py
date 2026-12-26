"""Evaluator only. Labels and both retrospective and post-cut diagnostics never go in a source shard."""

import csv
import hashlib
import json
import re
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import unquote, urlsplit

from player import safeurl
from roots import selected
from shortlist import terms
from stage import DATA, DAYS, day_at, iso, midnight, original, rows


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


def host(u):
    try:
        return (urlsplit(u or "").hostname or "").lower().removeprefix("www.")
    except ValueError:
        return ""


def key(u):
    if not u:
        return ""
    try:
        p = urlsplit(u)
        domain = (p.hostname or "").lower().removeprefix("www.")
        path = unquote(p.path).rstrip("/")
        if not domain or (len(path) < 6 and not p.query):
            return ""
        # Keep query parameters that can identify a distinct article.
        query = "&".join(
            a for a in p.query.split("&") if not re.match("^(utm_|fbclid|gclid|ref=)", a, re.IGNORECASE)
        )
        return domain + path + ("?" + query if query else "")
    except ValueError:
        return ""


def write_csv(path, records):
    with Path(path).open("w") as f:
        w = csv.DictWriter(f, fieldnames=list(records[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(records)


def evaluation():
    db = original()
    picked = selected()
    hist = defaultdict(list)
    all_links = defaultdict(list)
    for n, d, h, links in db.execute("SELECT rowid,day,summary,external_links FROM retrospective"):
        x = {"key": "W" + str(n), "src": "wiki", "title": h, "links": json.loads(links)}
        hist[d].append(x)
        for u in x["links"]:
            if k := key(u):
                all_links[k].append((d, x["key"]))
    cases = []
    for d, (sector, ko, c) in picked.items():
        c = dict(c)
        if c["key"][0] == "W":
            c["src"] = "wiki"
            c["links"] = next(x["links"] for x in hist[d] if x["key"] == c["key"])
        else:
            c["links"] = [c["url"]] if c["url"] else []
        match = min(
            (x for x in hist[d] if x["key"] != c["key"] and not (set(x["links"]) & set(c["links"]))),
            key=lambda r: digest("control-v1|" + d + "|" + r["links"][0]),
        )
        for kind, q in [("editor", c), ("control", match)]:
            cases.append(
                {
                    "d": d,
                    "kind": kind,
                    "q": q,
                    "sector": sector if kind == "editor" else "",
                    "ko": ko if kind == "editor" else "",
                    "links": {k for u in q["links"] if (k := key(u))},
                    "terms": terms(q["title"]),
                    "direct": {},
                    "exact": {},
                    "other": {},
                    "prior": {},
                    "later": {},
                    "witness": {},
                    "third": {},
                }
            )
    db.close()
    freq = Counter(t for c in cases for t in c["terms"])
    # Titles and hosts only. A query-term overlap is never counted as a confirmed fact.
    broad = {
        "trump",
        "government",
        "new",
        "york",
        "president",
        "announces",
        "agreement",
        "signs",
        "launches",
        "unveils",
        "technology",
        "energy",
        "nuclear",
        "power",
        "war",
        "companies",
        "india",
        "chinese",
        "national",
        "officials",
        "city",
        "people",
        "attack",
        "court",
        "united",
        "minister",
        "kills",
        "killed",
        "election",
        "federal",
        "police",
        "security",
        "island",
        "first",
        "country",
        "tech",
        "south",
        "north",
        "state",
        "russian",
        "ukraine",
        "defense",
        "israel",
        "data",
        "center",
        "warns",
        "proposed",
        "approves",
        "public",
        "will",
        "reports",
        "against",
        "support",
        "project",
        "global",
        "build",
        "flights",
        "through",
        "during",
        "made",
        "cancels",
        "after",
        "funding",
        "award",
        "introduces",
        "held",
        "industrial",
        "planning",
        "seeks",
        "following",
        "terms",
        "million",
        "acquisition",
        "strike",
        "partnership",
        "service",
    }
    for c in cases:
        c["rare"] = {t for t in c["terms"] if len(t) > 3 and freq[t] <= 25 and t not in broad}
        c["hosts"] = {host(u) for u in c["q"]["links"]}
    return cases, all_links, hist


def excerpt(r):
    return {
        "t": iso(r[0]),
        "src": r[2],
        "level": r[1],
        "title": r[3],
        "url": safeurl(r[4]),
        "textlen": len(r[5]),
    }


def day_scan(d, near, all_links, journal):
    totals = Counter()
    batch = rows(d)
    byterm = defaultdict(set)
    urls = defaultdict(set)
    titles = defaultdict(set)
    for i, c in enumerate(near):
        for k in c["rare"]:
            byterm[k].add(i)
        for k in c["links"]:
            urls[k].add(i)
        titles[c["q"]["title"]].add(i)
    for r in batch:
        t, lev, src, h, u, b, k, _pub = r
        assert day_at(t) == d
        totals[src] += 1
        totals["level" + str(lev)] += 1
        totals["text200"] += len(b) >= 200
        totals["warc200"] += src == "warc" and len(b) >= 200
        if src == "sec":
            continue
        if src == "wiki":
            if k["action"] == "removed":
                totals["removed"] += 1
                continue
            found = {key(a) for a in k["links"]}
        else:
            found = {key(u)} if u else set()
        matched = set(titles.get(h, ()))
        for lk in found:
            if not lk:
                continue
            for when, num in all_links.get(lk, ()):
                if midnight(when, -2) <= t < midnight(when, 4):
                    x = journal[num]
                    if src == "wiki" and k["portal"] == when:
                        x.setdefault("edit", t)
                    if src != "wiki" and lev <= 1:
                        x.setdefault("outside", t)
            matched.update(urls.get(lk, ()))
        for i in matched:
            c = near[i]
            # Same link or identical headline. Disallow generic recurring titles at other dates.
            link = bool(c["links"] & found)
            if not link and (h != c["q"]["title"] or c["d"] != d or src != c["q"]["src"]):
                continue
            if src == "wiki" and k["portal"] != c["d"] and c["q"]["src"] == "wiki":
                continue
            for limit in range(lev, 4):
                if t >= midnight(c["d"], 3):
                    c["third"].setdefault(limit, excerpt(r))
                elif t >= midnight(c["d"], 1):
                    c["later"].setdefault(limit, excerpt(r))
                else:
                    c["direct"].setdefault(limit, excerpt(r))
                    if d == c["d"]:
                        c["exact"].setdefault(limit, excerpt(r))
        # Related leads are intentionally conservative. Exclude same site, same title and all reused links.
        if lev > 1 or src in ("wiki", "rss") or not u:
            continue
        tokens = terms(h)
        candidates = set()
        for token in tokens:
            if token in byterm:
                candidates.update(byterm[token])
        for i in candidates - matched:
            c = near[i]
            if d > c["d"] and t >= midnight(c["d"], 3):
                continue
            common = tokens & c["terms"]
            if (
                len(common) < 3
                or not (common & c["rare"])
                or len(common) < 0.38 * min(len(tokens), len(c["terms"]))
            ):
                continue
            if tokens == c["terms"] or host(u) in c["hosts"] or not host(u):
                continue
            bucket = c["other"] if c["d"] == d else c["prior"] if d < c["d"] else c["witness"]
            bucket.setdefault(host(u), excerpt(r))
    return totals


def run():
    cases, all_links, hist = evaluation()
    journal = defaultdict(dict)
    daily = []
    for n, d in enumerate(DAYS):
        near = cases[max(0, n - 3) * 2 : (n + 3) * 2]
        totals = day_scan(d, near, all_links, journal)
        daily.append(dict(day=d, **totals))
        if n % 50 == 0:
            print(d, flush=True)
    output = []
    with (DATA / "traces.jsonl").open("w") as out:
        for c in cases:
            q = c["q"]
            details = {
                k: c[k]
                for k in ["d", "kind", "direct", "exact", "other", "prior", "later", "witness", "third"]
            }
            print(
                json.dumps(
                    dict(
                        details,
                        source=q["src"],
                        headline=q["title"],
                        locators=[safeurl(u) for u in q["links"]],
                    ),
                    ensure_ascii=False,
                ),
                file=out,
            )
            record = {
                "day": c["d"],
                "kind": c["kind"],
                "group": c["sector"],
                "topic": c["ko"],
                "source": q["src"],
                "id": digest(q["title"])[:16],
            }
            for i, label in enumerate(("strict", "archive", "dated", "leads")):
                record[label] = int(i in c["direct"])
            record.update(
                same_day_archive=int(1 in c["exact"]),
                later_archive=int(1 in c["later"] and 1 not in c["direct"]),
                later_leads=int(3 in c["later"] and 3 not in c["direct"]),
                day_three_only=int(3 in c["third"] and 3 not in c["direct"] and 3 not in c["later"]),
                related_prior=len(c["prior"]),
                related_today=len(c["other"]),
                related_later=len(c["witness"]),
            )
            output.append(record)
    for r in daily:
        day = r["day"]
        events = hist[day]
        r["retrospective"] = len(events)
        for channel in ["edit", "outside"]:
            for keyname, lag in [
                ("by_close_of_day", 1),
                ("within_two_days", 3),
                ("within_three_days", 4),
            ]:
                r[channel + "_" + keyname] = sum(
                    journal[x["key"]].get(channel, 10**10) < midnight(day, lag) for x in events
                )
    cols = sorted({k for r in daily for k in r} - {"day"})
    write_csv("coverage.csv", [{k: r.get(k, 0) for k in ["day", *cols]} for r in daily])
    write_csv("cases.csv", output)
    display(output, daily)


def display(output, daily):
    for kind in ["editor", "control"]:
        a = [x for x in output if x["kind"] == kind]
        print(
            kind,
            {
                k: sum(int(x[k]) > 0 for x in a)
                for k in output[0]
                if k not in ["day", "kind", "group", "topic", "source", "id"]
            },
        )
    print("total", sum((Counter({k: v for k, v in x.items() if k != "day"}) for x in daily), Counter()))


if __name__ == "__main__":
    run()
