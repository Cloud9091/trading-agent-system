"""Recover actual dated public edits, not the current version of each historical page."""

import datetime as dt
import gzip
import json
import os
import subprocess
import time
from pathlib import Path
from urllib.parse import urlencode

os.umask(0o077)
ROOT = Path("data/revisions")
ROOT.mkdir(parents=True, exist_ok=True)


def one(d):
    path = ROOT / (str(d) + ".json.gz")
    if path.exists():
        return "cached"
    label = d.strftime("%Y_%B_") + str(d.day)
    args = {
        "action": "query",
        "prop": "revisions",
        "titles": "Portal:Current_events/" + label,
        "rvprop": "timestamp|ids|content",
        "rvslots": "main",
        "rvlimit": 50,
        "rvdir": "newer",
        "rvstart": str(d - dt.timedelta(days=1)) + "T00:00:00Z",
        "rvend": str(d + dt.timedelta(days=4)) + "T00:00:00Z",
        "format": "json",
        "maxlag": 5,
    }
    revisions = []
    while True:
        uri = "https://en.wikipedia.org/w/api.php?" + urlencode(args)
        time.sleep(0.85)
        res = subprocess.run(
            [
                "curl",
                "-sS",
                "-A",
                "HistoricalMarketStudy/1.0 (https://github.com/Cloud9091/trading-agent-system)",
                "--max-time",
                "35",
                "--compressed",
                "--max-filesize",
                "12000000",
                "-w",
                "%{http_code}",
                uri,
            ],
            capture_output=True,
            check=False,
        )
        status = res.stdout[-3:]
        if status in (b"403", b"429"):
            raise SystemExit("pause " + str(status))
        if res.returncode or status != b"200":
            return "error " + str(status)
        j = json.loads(res.stdout[:-3])
        if "error" in j:
            if j["error"].get("code") == "maxlag":
                time.sleep(10)
            return "error " + str(j["error"])[:160]
        page = next(iter(j["query"]["pages"].values()))
        for r in page.get("revisions", []):
            text = r.get("slots", {}).get("main", {}).get("*")
            if text is not None:
                revisions.append([r["timestamp"], r["revid"], text])
        if not j.get("continue"):
            break
        args.update(j["continue"])
    if not revisions:
        return "empty"
    tmp = path.with_suffix(".part")
    tmp.write_bytes(
        gzip.compress(
            json.dumps(
                {
                    "day": str(d),
                    "title": page["title"],
                    "edits": revisions,
                    "downloaded": dt.datetime.now(dt.UTC).isoformat(),
                },
                ensure_ascii=False,
            ).encode(),
            compresslevel=4,
        )
    )
    tmp.replace(path)
    return len(revisions)


if __name__ == "__main__":
    for i in range(-2, 731):
        day = dt.date(2024, 12, 25) + dt.timedelta(days=i)
        print(day, one(day), flush=True)
