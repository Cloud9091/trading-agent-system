"""Save public GKG titles and URLs as observation leads, never backdate or feed them directly."""

import argparse
import csv
import datetime as dt
import gzip
import hashlib
import html
import io
import json
import os
import re
import shutil
import subprocess
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")
ROOT = Path("observations")
TITLE = re.compile(rb"<PAGE_TITLE>(.*?)</PAGE_TITLE>")
os.umask(0o077)


def get(stamp):
    out = ROOT / (stamp + ".csv.gz")
    if out.exists():
        return "cached", stamp
    if shutil.disk_usage(ROOT).free < 8 * 2**30:
        raise RuntimeError("low disk")
    uri = f"https://data.gdeltproject.org/gdeltv2/{stamp}.gkg.csv.zip"
    time.sleep(0.65)
    res = subprocess.run(
        [
            "curl",
            "-sS",
            "--max-filesize",
            "41943040",
            "--max-time",
            "55",
            "--write-out",
            "%{http_code}",
            uri,
        ],
        capture_output=True,
        check=False,
    )
    raw, status = res.stdout[:-3], res.stdout[-3:].decode("ascii", "ignore")
    if status in ("403", "429"):
        raise RuntimeError("source pause " + status)
    if res.returncode or status != "200":
        return "unavailable", stamp, status, res.returncode
    seen = set()
    tmp = out.with_suffix(".part")
    with (
        zipfile.ZipFile(io.BytesIO(raw)) as z,
        z.open(z.namelist()[0]) as rows,
        gzip.open(tmp, "wt", compresslevel=3) as f,
    ):
        w = csv.writer(f)
        total = 0
        for row in rows:
            total += 1
            cells = row.split(b"\t", 5)
            m = TITLE.search(row)
            if len(cells) < 5 or not m or not cells[4].startswith((b"https://", b"http://")):
                continue
            title = " ".join(html.unescape(m[1].decode("utf-8", "replace")).split())[:600]
            link = cells[4].decode("utf-8", "replace")
            if link not in seen and len(title) >= 8 and cells[1].isdigit():
                w.writerow([cells[1].decode(), link, title])
                seen.add(link)
    if not seen:
        return "no titles", stamp, total
    out.with_suffix(".json").write_text(
        json.dumps(
            {
                "url": uri,
                "sha256": hashlib.sha256(raw).hexdigest(),
                "retrieved": dt.datetime.now(dt.UTC).isoformat(),
                "rows": total,
                "saved": len(seen),
            }
        )
    )
    tmp.replace(out)
    return "ok", stamp, total, len(seen)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument(
        "--hour", type=int, default=15, choices=range(24), help="fixed NY hour, not all slots"
    )
    ap.add_argument(
        "--every-slot", action="store_true", help="stream all 96 daily slots in the specified interval"
    )
    ap.add_argument("--start", default="2024-12-25")
    ap.add_argument("--end", default="2026-12-24")
    args = ap.parse_args()
    ROOT.mkdir(exist_ok=True)
    days = json.loads(Path("manifest.json").read_text())
    inventory = {}
    with gzip.open("slots.csv.gz", "rt") as f:
        for day, stamp, size in csv.reader(f):
            if int(size):
                inventory.setdefault(day, []).append(stamp)
    todo = []
    for day in sorted(days):
        if not args.start <= day <= args.end:
            continue
        start = dt.datetime.fromisoformat(day).replace(tzinfo=ET)
        slots = inventory.get(day, [])
        if not slots:
            continue
        if args.every_slot:
            todo.extend(slots)
        else:

            def label(hour, start=start):
                return start.replace(hour=hour).astimezone(dt.UTC).strftime("%Y%m%d%H%M%S")

            todo.append(next((s for s in [label(args.hour), label(11)] if s in slots), slots[0]))
    with ThreadPoolExecutor(max_workers=2) as pool:
        for i in range(0, len(todo), 2):
            for outcome in pool.map(get, todo[i : i + 2]):
                print(*outcome, flush=True)


if __name__ == "__main__":
    main()
