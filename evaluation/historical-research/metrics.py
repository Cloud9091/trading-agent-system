"""Summarize realized dates and opportunities for false positives, never model returns."""

import collections
import csv
import hashlib
import json
from pathlib import Path

from audit import write_csv
from review import threads
from stage import DATA, DAYS, FEEDS, files, iso, rows


def read(name):
    with Path(name + ".csv").open() as f:
        return list(csv.DictReader(f))


def positives(items, field):
    return sum(int(row[field]) > 0 for row in items)


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def main():
    summary = read("coverage")
    assert [r["day"] for r in summary] == DAYS
    cases = read("cases")
    stats = []
    labels = [
        "strict",
        "archive",
        "dated",
        "leads",
        "same_day_archive",
        "later_archive",
        "later_leads",
        "day_three_only",
        "related_prior",
        "related_today",
        "related_later",
    ]
    for kind in ["editor", "control"]:
        all_rows = [r for r in cases if r["kind"] == kind]
        assert [r["day"] for r in all_rows] == DAYS
        for group in ["all", *sorted({x["group"] for x in all_rows} - {""})]:
            items = [r for r in all_rows if group == "all" or r["group"] == group]
            rec = {
                "kind": kind,
                "group": group,
                "count": len(items),
                **{field: positives(items, field) for field in labels},
            }
            rec["unmatched"] = len(items) - rec["leads"] - rec["later_leads"] - rec["day_three_only"]
            rec["archive_and_other"] = sum(
                int(r["archive"]) and int(r["related_today"]) > 0 for r in items
            )
            stats.append(rec)
    write_csv("balance.csv", stats)
    print("counts", json.dumps({k: sum(int(r[k]) for r in summary) for k in summary[0] if k != "day"}))
    print("days", json.dumps({k: positives(summary, k) for k in summary[0] if k != "day"}))
    for k in ("strict", "archive", "dated", "leads"):
        path = Path("walk-" + k + ".csv")
        if path.exists():
            a = read("walk-" + k)
            level = ["strict", "archive", "dated", "leads"].index(k)
            assert len(a) == 730
            for r, s in zip(a, summary, strict=True):
                assert r["day"] == s["day"] and int(r["records"]) == sum(
                    int(s["level" + str(i)]) for i in range(level + 1)
                ), (k, r["day"])
            print(
                k,
                sum(int(r["records"]) for r in a),
                sum(int(r["scheduled"]) for r in a),
                sum(int(r["new_since_previous_cut"]) for r in a),
            )
    manifest = []
    for d in DAYS:
        sources = {}
        for name in (*FEEDS, "after"):
            path = DATA / "shards" / name / (d + ".gz")
            if path.is_file():
                sources[name] = digest(path)
        manifest.append({"day": d, "sha256": sources})
    (DATA / "frozen.json").write_text(json.dumps(manifest, indent=1))
    print("frozen", digest(DATA / "frozen.json"))
    print("revision count", sum(len(r["edits"]) for p, r in files("revisions")))
    print("threads", len(threads()), len({d for item in threads() for d in item[1]}))
    print("fallback metadata", collections.Counter(r["status"] for _, r in files("followup")))
    print(
        "other fields",
        sum(
            1
            for x in cases
            if x["kind"] == "editor" and int(x["archive"]) and not int(x["related_today"])
        ),
    )
    print(
        "special",
        [
            (
                f,
                sum(
                    1 for x in cases if x["source"] == f and x["kind"] == "editor" and int(x["archive"])
                ),
            )
            for f in ("gkg", "newsmood", "rss", "wiki", "fed", "nvidia")
        ],
    )
    extras = []
    for line in Path("notes.txt").read_text().splitlines():
        d, kind, when, source, term, note = line.split("|")
        if not when:
            continue
        evidence = next(x for x in rows(when) if x[2] == source and term.casefold() in x[3].casefold())
        extras.append([d, kind, iso(evidence[0]), source, evidence[3], note])
    (DATA / "manual.json").write_text(json.dumps(extras, ensure_ascii=False, indent=2))
    print("recorded notes", len(extras))
    summary = {r["day"]: r for r in summary}
    snapshots = []
    for d in DAYS:
        day = summary[d]
        qty = sum(int(day[f"level{k}"]) for k in range(4))
        num = int(day["warc200"])
        snapshots.append((d, qty, num))
    print(
        "range, total records",
        min(snapshots, key=lambda r: r[1]),
        max(snapshots, key=lambda r: r[1]),
        "min extract",
        min(snapshots, key=lambda r: r[2]),
    )


if __name__ == "__main__":
    main()
