"""Offline human review only. The file contains hindsight and must never be given to the player."""

import collections
import csv
import datetime as dt
import hashlib
import json
from pathlib import Path

from player import FOMC_DAYS, safeurl
from roots import load
from shortlist import action, industry, macro
from stage import AUD, DATA, DAYS, iso, midnight, rows


def threads():
    result = []
    for line in Path("threads.txt").read_text().splitlines():
        label, dates, why, caution = line.split("|")
        dates = [dt.datetime.strptime(day, "%y%m%d").date().isoformat() for day in dates.split()]
        assert dates == sorted(dates) and all(d in DAYS for d in dates)
        result.append([label, dates, why, caution])
    return result


def sample(d, items):
    result = []
    used = collections.Counter()
    seen = set()
    start = midnight(d)
    for t, l, s, h, u, b, k, pub in items:
        if s == "sec" or (s, h) in seen:
            continue
        bucket = (t - start) // 14400
        if s == "gkg":
            bucket = t
            # Independent of editorial case list. Never look beyond the same timestamp.
            if not (industry.search(h) or macro.search(h)):
                continue
            if used[s, bucket] and not action.search(h):
                continue
            limit = 3
        elif s in ("wiki", "cc", "warc", "hn", "rss", "newsmood", "register", "inspection"):
            if s == "wiki" and k["action"] == "removed":
                continue
            if s == "warc" and len(b) < 200:
                continue
            if s != "warc" and not (macro.search(h) or industry.search(h)):
                continue
            if s in ("hn", "inspection", "register", "newsmood") and not action.search(h):
                continue
            limit = 2 if s in ("warc", "wiki") else 1
        elif s in ("memeorandum", "techmeme"):
            limit = 3
        else:
            limit = 5
        if used[s, bucket] >= limit:
            continue
        used[s, bucket] += 1
        seen.add((s, h))
        body = b[:380] if s != "newsmood" else b[:180]
        result.append([t - start, iso(t)[11:19], l, s, h[:460], safeurl(u), body])
    return result


def main():
    audit = {
        x["day"]: x
        for x in csv.DictReader(Path("cases.csv").read_text().splitlines())
        if x["kind"] == "editor"
    }
    totals = {x["day"]: x for x in csv.DictReader(Path("coverage.csv").read_text().splitlines())}
    traces = {
        x["d"]: x for x in map(json.loads, (DATA / "traces.jsonl").open()) if x["kind"] == "editor"
    }
    sessions = {x["day_et"]: int(x["session"]) for x in csv.DictReader((AUD / "daily.csv").open())}
    rootdays = {s.split()[0] for s in Path("seeds.txt").read_text().splitlines()}
    notes = {
        line.split("|")[0]: line.split("|")[-1] for line in Path("notes.txt").read_text().splitlines()
    }
    obj = {}
    count = 0
    for i, d in enumerate(DAYS):
        x = traces[d]
        r = audit[d]
        a = totals[d]
        evidence = x["direct"].get("3") or x["later"].get("3") or x.get("third", {}).get("3")
        events = sample(d, rows(d))
        count += len(events)
        seed = None
        if d in rootdays:
            row = load(d)
            seed = [row[0] - midnight(d), iso(row[0])[11:19], row[3]]
        diag = {
            "note": notes.get(d),
            "times": [x["direct"].get(str(i), {}).get("t") for i in range(4)],
            "topic": r["topic"],
            "group": r["group"],
            "source": r["source"],
            "exact": [int(r[k]) for k in ["strict", "archive", "dated", "leads"]],
            "match": evidence,
            "other": [int(r[k]) for k in ["related_prior", "related_today", "related_later"]],
            "original": x["headline"],
            "similar": list(x["other"].values())[:3],
            "counts": [int(a["level" + str(j)]) for j in range(4)],
            "world": [int(a["edit_by_close_of_day"]), int(a["retrospective"])],
            "gap": int(a["gkg"]) == 0,
        }
        obj[d] = {
            "session": sessions[d],
            "length": midnight(d, 1) - midnight(d),
            "fed": d in FOMC_DAYS,
            "seed": seed,
            "review": diag,
            "events": events,
        }
        if i % 150 == 0:
            print(d, flush=True)
    data = json.dumps(
        {"days": obj, "threads": threads()}, ensure_ascii=False, separators=(",", ":")
    ).replace("<", r"\u003c")
    page = Path("review.template.html").read_text().replace("%%DATA%%", data)
    Path("review.html").write_text(page)
    print(len(obj), count, len(page), hashlib.sha256(page.encode()).hexdigest())


if __name__ == "__main__":
    main()
