"""Additional GKG observations chosen by clock only. No event names or price inputs."""

import csv
import datetime as dt
import gzip
import importlib.util
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

audit = Path("../event-replay-audit")
spec = importlib.util.spec_from_file_location("gkg", audit / "collect_gkg.py")
g = importlib.util.module_from_spec(spec)
spec.loader.exec_module(g)
g.ROOT = Path("data/windows")
g.ROOT.mkdir(parents=True, exist_ok=True)


def choose(times=((7, 30), (18, 15), (10, 30), (3, 15))):
    available = {}
    with gzip.open(audit / "slots.csv.gz", "rt") as f:
        for d, t, b in csv.reader(f):
            if int(b):
                available.setdefault(d, []).append(t)
    for hour, minute in times:
        for day, slots in available.items():
            start = dt.datetime.fromisoformat(day).replace(hour=hour, minute=minute, tzinfo=g.ET)
            stamp = start.astimezone(dt.UTC).strftime("%Y%m%d%H%M%S")
            if stamp in slots:
                yield stamp


def fetch(stamp):
    try:
        return g.get(stamp)
    except (OSError, ValueError, g.zipfile.BadZipFile) as exc:
        return "error", stamp, str(exc)[:90]


if __name__ == "__main__":
    todo = list(choose())
    with ThreadPoolExecutor(max_workers=2) as pool:
        for i in range(0, len(todo), 2):
            for r in pool.map(fetch, todo[i : i + 2]):
                print(*r, flush=True)
