"""Isolated, manually abstracted exercises; never merged with the untargeted stream."""

import csv
import hashlib
import json
from pathlib import Path

from stage import DATA, DAYS, iso, rows


def selected():
    out = {}
    for day_line, desk in zip(
        Path("editorial.txt").read_text().splitlines(),
        Path("desk.jsonl").read_text().splitlines(),
        strict=True,
    ):
        d, sel, ko = day_line.split(" ", 2)
        listing = json.loads(desk)
        assert d == listing[0] and d not in out
        out[d] = (sel[1], ko, listing[" abc".index(sel[0])])
    assert list(out) == DAYS
    return out


def build():
    cases = selected()
    rootdir = DATA / "roots"
    rootdir.mkdir(exist_ok=True)
    audit = []
    for line in Path("seeds.txt").read_text().splitlines():
        d, h = line.split(" ", 1)
        src = cases[d][2]
        found = [
            r for r in rows(d, ["base"]) if r[3] == src["title"] and r[2] == src["src"] and r[1] <= 1
        ]
        if not found:
            raise ValueError(d)
        t, _, s, title, *_ = found[0]
        (rootdir / (d + ".json")).write_text(
            json.dumps([t, 1, "root", h, "", "", "analyst abstraction", ""], ensure_ascii=False)
        )
        audit.append([d, iso(t), s, hashlib.sha256(title.encode()).hexdigest()])
    with (DATA / "root-sources.csv").open("w") as f:
        csv.writer(f).writerows(audit)
    print(len(audit))


def load(day):
    if day not in DAYS:
        raise ValueError(day)
    return json.loads((DATA / "roots" / (day + ".json")).read_text())


if __name__ == "__main__":
    build()
