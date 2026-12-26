"""Make a resumable ET-aligned inventory. Do not assume a full day contains 96 files."""

import csv
import datetime as dt
import gzip
import subprocess
import sys
from collections import Counter
from pathlib import Path
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")
UTC = dt.UTC


def boundary(day):
    return dt.datetime.fromisoformat(day).replace(tzinfo=ET).astimezone(UTC)


start, end = boundary("2024-12-25"), boundary("2026-12-25")
file = Path("slots.csv.gz")
key = "%Y%m%d%H%M%S"


def download():
    p = subprocess.Popen(
        [
            "curl",
            "--max-time",
            "200",
            "--fail",
            "-sS",
            "https://data.gdeltproject.org/gdeltv2/masterfilelist.txt",
        ],
        stdout=subprocess.PIPE,
    )
    sizes = {}
    for line in p.stdout:
        if not line.rstrip().lower().endswith(b".gkg.csv.zip"):
            continue
        name = line.rsplit(b"/", 1)[-1].decode("ascii", "ignore")[:14]
        if start.strftime(key) <= name < end.strftime(key):
            sizes[name] = int(line.split()[0])
    if p.wait() != 0 or not sizes:
        raise RuntimeError("manifest unavailable")
    tmp = file.with_suffix(".tmp")
    with gzip.open(tmp, "wt") as f:
        w = csv.writer(f)
        t = start
        while t < end:
            stamp = t.strftime(key)
            w.writerow([t.astimezone(ET).date(), stamp, sizes.get(stamp, 0)])
            t += dt.timedelta(minutes=15)
    tmp.replace(file)


def report():
    totals = Counter()
    by_day = {}
    with gzip.open(file, "rt") as f:
        for day, stamp, b in csv.reader(f):
            n = int(b)
            state = "listed" if n else "missing"
            if Path("observations", stamp + ".csv.gz").is_file():
                state = "sample"
            elif Path("case-only", stamp + ".csv.gz").is_file():
                state = "case"
            row = by_day.setdefault(day, Counter())
            row["expected"] += 1
            row[state] += 1
            row["bytes"] += n
            if state == "listed":
                row["pending_bytes"] += n
            totals[state] += 1
            totals["bytes"] += n
            if state == "listed":
                totals["pending_bytes"] += n
    with open("queue.csv", "w") as f:
        w = csv.writer(f, lineterminator="\n")
        cols = ["expected", "sample", "case", "missing", "listed", "bytes", "pending_bytes"]
        w.writerow(["day_et", *cols])
        for day, r in by_day.items():
            w.writerow([day, *[r[k] for k in cols]])
    print(totals)
    print(
        "days",
        len(by_day),
        Counter(r["expected"] for r in by_day.values()),
        "no files",
        [k for k, v in by_day.items() if v["expected"] == v["missing"]],
    )
    print("complete", [k for k, v in by_day.items() if v["expected"] == v["case"] + v["sample"]])
    assert len(by_day) == 730 and sum(v["expected"] for v in by_day.values()) == 730 * 96


if __name__ == "__main__":
    if "--download" in sys.argv:
        download()
    report()
