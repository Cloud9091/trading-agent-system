"""Fixed 16:45 ET supplementary observation, never mixed into the main replay."""

import csv
from pathlib import Path

from audit import key, write_csv
from player import Player, et
from stage import DAYS, rows


def run():
    control = {d: {} for d in DAYS}
    with Path("headlines.csv").open() as f:
        for r in csv.DictReader(f):
            control[r["day"]][r["site"]] = r
    results = []
    for d in DAYS:
        first = {}
        for r in rows(d, ["fronts"]):
            first.setdefault(r[2], r)
        found = set()
        added = rows(d, ["after"])
        for r in added:
            u = key(r[4])
            for s, x in first.items():
                if r[0] <= x[0] and (r[3] == x[3] or (u and u == key(x[4]))):
                    found.add(s)
        results.append(
            {
                "day": d,
                "extra": len(added),
                "direct": len(found),
                "increment": sum(int(control[d][s]["archive"]) == 0 for s in found),
            }
        )
    write_csv("sensitivity.csv", results)
    print(
        "extra",
        sum(r["extra"] for r in results),
        "days",
        sum(r["extra"] > 0 for r in results),
        "other front matches",
        sum(r["direct"] for r in results),
        "new",
        sum(r["increment"] for r in results),
    )
    # This discovery time was known before implementation. The example is diagnostic only.
    d = "2025-05-21"
    for include in [False, True]:
        with Player("archive", d, after=include) as p:
            t = et(d, 17 * 60 + 45)
            query = {"op": "search", "q": "Navitas NVIDIA"}
            p.advance(t - 1)
            assert not p.ask(query)["hits"]
            p.advance(t)
            hits = p.ask(query)["hits"]
            print(include, len(hits), hits[0]["visible"] if hits else "")
            assert bool(hits) == include


if __name__ == "__main__":
    run()
