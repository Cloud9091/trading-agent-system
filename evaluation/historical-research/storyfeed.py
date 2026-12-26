"""Time-ordered tech and product discovery, excluding later scores, votes and comments."""

import datetime as dt
import gzip
import json
import os
import subprocess
import time
from pathlib import Path
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")
ROOT = Path("data/stories")
ROOT.mkdir(parents=True, exist_ok=True)
os.umask(0o077)


def collect(a, b):
    params = {
        "tags": "story",
        "hitsPerPage": 1000,
        "attributesToRetrieve": "created_at_i,title,objectID,url",
        "attributesToHighlight": "",
        "numericFilters": f"created_at_i>={a},created_at_i<{b}",
    }
    time.sleep(0.95)
    r = subprocess.run(
        [
            "curl",
            "--compressed",
            "-sS",
            "--max-filesize",
            "3800000",
            "--max-time",
            "35",
            "--write-out",
            "%{http_code}",
            "https://hn.algolia.com/api/v1/search_by_date?" + urlencode(params),
        ],
        capture_output=True,
        check=False,
    )
    if r.stdout[-3:] in (b"403", b"429"):
        raise SystemExit("source pause")
    if r.returncode or r.stdout[-3:] != b"200":
        raise ValueError(r.stdout[-3:])
    j = json.loads(r.stdout[:-3])
    if j["nbHits"] > len(j["hits"]):
        if b - a <= 1:
            raise ValueError("truncated")
        mid = (a + b) // 2
        return collect(a, mid) + collect(mid, b)
    return [
        [r["created_at_i"], r["objectID"], r.get("title"), r.get("url")]
        for r in j["hits"]
        if r.get("title") and a <= int(r["created_at_i"]) < b
    ]


if __name__ == "__main__":
    for n in range(730):
        start = dt.datetime(2024, 12, 25, tzinfo=ET) + dt.timedelta(days=n)
        out = ROOT / (str(start.date()) + ".json.gz")
        if out.exists():
            continue
        try:
            rows = collect(int(start.timestamp()), int((start + dt.timedelta(days=1)).timestamp()))
        except ValueError as e:
            print("missing", start.date(), e, flush=True)
            continue
        if rows:
            tmp = out.with_suffix(".tmp")
            tmp.write_bytes(
                gzip.compress(json.dumps(rows, ensure_ascii=False).encode(), compresslevel=3)
            )
            tmp.replace(out)
        print(start.date(), len(rows), flush=True)
