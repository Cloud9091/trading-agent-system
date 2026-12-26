"""Out-of-feed diagnostic. Search for the top headline of each external front page without that feed."""

import datetime as dt

from audit import digest, host, key, write_csv
from shortlist import terms
from stage import AUD, DAYS, iso, rows

FRONTS = ("techmeme", "memeorandum")


def evaluate(day, front, batch, old, old_ids):
    ref = next((r for r in batch if r[2] == front), None)
    if not ref:
        return {
            "day": day,
            "site": front,
            "found": 0,
            "at": "",
            "id": "",
            "base": 0,
            "archive": 0,
            "leads": 0,
            "candidate": 0,
        }
    link = key(ref[4])
    target = terms(ref[3])
    main = host(ref[4])
    rec = {
        "day": day,
        "site": front,
        "found": 1,
        "at": iso(ref[0]),
        "id": digest(ref[3])[:16],
        "base": 0,
        "archive": 0,
        "leads": 0,
        "candidate": 0,
    }
    for r in batch:
        t, lev, src, h, u, _b, k, _pub = r
        if t > ref[0]:
            break
        if src in (*FRONTS, "sec"):
            continue
        if src == "wiki" and k["action"] == "removed":
            continue
        if (
            link and (key(u) == link or (src == "wiki" and any(key(v) == link for v in k["links"])))
        ) or h == ref[3]:
            if (
                src in ("cc", "rss")
                or (src == "warc" and k[1] in old_ids)
                or (src == "gkg" and (t - 3600) in old)
            ):
                rec["base"] = 1
            if lev <= 1:
                rec["archive"] = 1
            rec["leads"] = 1
        elif lev <= 1 and not rec["candidate"] and u and host(u) != main and len(target) >= 4:
            other = terms(h)
            overlap = target & other
            if (
                len(other) >= 4
                and len(overlap) >= 4
                and len(overlap) >= 0.6 * min(len(other), len(target))
            ):
                rec["candidate"] = 1
    return rec


def run():
    old = {
        int(dt.datetime.strptime(p.name[:14], "%Y%m%d%H%M%S").replace(tzinfo=dt.UTC).timestamp())
        for p in (AUD / "observations").glob("*.csv.gz")
    }
    results = []
    for n, d in enumerate(DAYS):
        batch = rows(d)
        old_ids = (
            {r[6].split("#")[-1] for r in rows(d, ["base"]) if r[2] == "cc"}
            if "2025-06-13" <= d <= "2025-07-02"
            else set()
        )
        results.extend(evaluate(d, site, batch, old, old_ids) for site in FRONTS)
        if not n % 100:
            print(d, flush=True)
    write_csv("headlines.csv", results)
    for site in FRONTS:
        items = [x for x in results if x["site"] == site]
        print(
            site,
            {k: sum(r[k] for r in items) for k in ("found", "base", "archive", "leads", "candidate")},
        )


if __name__ == "__main__":
    run()
