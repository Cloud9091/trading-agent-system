"""Re-score sealed weekly screens and render only allowlisted public results, offline."""

import argparse
import base64
import hashlib
import json
import os
import re
import tempfile
from pathlib import Path

from lab import HOME, RUNS, encode
from lab_score import PERIODS, compare, verify
from stage import END, START

# Adding a new public strategy is explicit. Never copy private arm names from plans.
SCREENS = [("expanded", 48), ("screen", 48), ("screen", 24)]
MARKETS = ["bull", "heat", "defense", "recover", "mixed", "fragile"]
METRICS = [
    "hit",
    "mature",
    "unknown",
    "pending",
    "picks",
    "ok",
    "winners",
    "fresh",
    "new_winners",
    "already",
    "empty",
]
FIELD = ["confirmed", "temporary", "existing", "miss", "missing", "pending"]


def percent(x):
    if type(x) not in (int, float):
        raise ValueError("expected numeric outcome")
    return round(100 * x, 4)


def compact(row, keys):
    data = {}
    for k in keys:
        v = row.get(k, 0)
        if type(v) is not int or v < 0:
            raise ValueError(k)
        data[k] = v
    return data


def ticker(s):
    if not re.fullmatch(r"[A-Z][A-Z0-9.-]{0,9}", s):
        raise ValueError("unexpected ticker")
    return s


def grade(g):
    if g["status"] != "ok":
        return {"pending": 0, "missing": 1, "ineligible": 2}[g["status"]]
    return [
        int(bool(g["hit"])),
        percent(g["change"]),
        percent(g["excess"]),
        percent(g["low"]),
        int(bool(g["already"])),
    ]


def project(paths):
    keys = {}
    for path in paths:
        plan = verify(path)
        cfg = plan["plan"]
        if (cfg["start"], cfg["end"], cfg["track"], cfg["cadence"]) != (
            START,
            END,
            "archive",
            "weekly",
        ) or plan.get("experts"):
            raise ValueError(
                "public page supports only full weekly archive screens without expert input"
            )
        for name, a in cfg["arms"].items():
            options = a["options"]
            spec = (options["mode"], options["hours"])
            if (
                spec not in SCREENS
                or spec in keys
                or a["command"][-1] != "$LAB/screen.mjs"
                or a.get("experts")
            ):
                raise ValueError("not a supported public screen")
            keys[spec] = f"{path.name}/{name}" if len(paths) > 1 else name
    order = [keys[x] for x in SCREENS]
    result = {"days": [START, END], "periods": PERIODS, "points": []}
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        scores = compare(paths, root)
        for g in ["all", "bull"]:
            section = scores["groups"][g]
            result[g] = {"fields": [compact(section["fields"][k], FIELD) for k in order]}
            for cap in (3, 10):
                for n in PERIODS:
                    cells = []
                    for key in order:
                        row = section["windows"][f"{key}|{cap}|{n}"]
                        cell = compact(row, METRICS)
                        for prop in ("mean_excess", "worst_close"):
                            cell[prop] = percent(row[prop]) if prop in row else None
                        cells.append(cell)
                    result[g][f"{cap}-{n}"] = cells
        with (root / "grades.jsonl").open() as rows:
            for rec in map(json.loads, rows):
                day = rec["step"]["cut"][:10]
                if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day):
                    raise ValueError("invalid date")
                values = []
                for k in order:
                    arm = rec["arms"][k]
                    values.append(
                        [
                            [ticker(s), *[grade(arm["grades"][str(n)][j]) for n in PERIODS]]
                            for j, s in enumerate(arm["symbols"])
                        ]
                    )
                result["points"].append([day, MARKETS.index(rec["market"]), values])
    return result


def render(data):
    template = (HOME / "simulation.template.html").read_text()
    html = template.replace("__RESULTS__", encode(data).replace("<", r"\u003c"))
    script = html.split("<script>")[1].split("</script>")[0]
    sha = base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
    return html.replace("__SCRIPT_HASH__", sha)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("runs", nargs="*", default=["common-v1", "lookback24-v1"])
    args = p.parse_args()
    os.chdir(HOME)
    if not all(re.fullmatch("[A-Za-z0-9_-]+", n) for n in args.runs):
        p.error("local run names only")
    target = HOME / "simulation.html"
    target.write_text(render(project([RUNS / n for n in args.runs])))
    print(target)
