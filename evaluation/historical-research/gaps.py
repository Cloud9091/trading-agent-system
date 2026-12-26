"""All missing scheduled GKG windows get the nearest CC-NEWS file. Never use the topic."""

import csv
import datetime as dt
import gzip
import json
import re
from pathlib import Path

from stage import AUD, DATA, ET
from warc import get, records


def missed():
    with gzip.open(AUD / "slots.csv.gz", "rt") as f:
        for day, s, b in csv.reader(f):
            if int(b):
                continue
            t = dt.datetime.strptime(s, "%Y%m%d%H%M%S").replace(tzinfo=dt.UTC).astimezone(ET)
            if t.strftime("%H:%M") in ("03:15", "07:30", "10:30", "15:00", "18:15"):
                yield day, t


def run():
    folder = DATA / "fill"
    folder.mkdir(parents=True, exist_ok=True)
    byday = {}
    for p in sorted((DATA / "captures").glob("*.list.gz")):
        for path in gzip.decompress(p.read_bytes()).decode().splitlines():
            m = re.search(r"CC-NEWS-(\d{14})", path)
            if not m or not path.startswith("crawl-data/CC-NEWS/"):
                continue
            t = dt.datetime.strptime(m[1], "%Y%m%d%H%M%S").replace(tzinfo=dt.UTC).astimezone(ET)
            byday.setdefault(str(t.date()), []).append((t, path.strip()))
    used = set()
    for day, slot in missed():
        options = sorted(
            (abs((slot - t).total_seconds()), p) for t, p in byday.get(day, []) if p not in used
        )
        if not options:
            print("unfilled", slot, flush=True)
            continue
        _, path = options[0]
        used.add(path)
        out = folder / (Path(path).name + ".json.gz")
        if out.exists():
            continue
        try:
            rows = list(records(get(path, 12 * 2**20)))
        except ValueError as e:
            print("missing", day, e, flush=True)
            continue
        if not rows:
            continue
        tmp = out.with_suffix(".part")
        tmp.write_bytes(
            gzip.compress(
                json.dumps(
                    {"path": path, "slot": slot.isoformat(), "rows": rows}, ensure_ascii=False
                ).encode(),
                compresslevel=3,
            )
        )
        tmp.replace(out)
        print(slot, len(rows), flush=True)


if __name__ == "__main__":
    run()
