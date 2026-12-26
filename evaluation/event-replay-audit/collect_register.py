"""Collect every Federal Register document type, preserving issue date separately from inspection."""

import calendar
import datetime as dt
import gzip
import json
import os
import subprocess
import time
from pathlib import Path
from urllib.parse import urlencode

os.umask(0o077)
root = Path("register")
root.mkdir(exist_ok=True)
first, last = "2024-12-25", "2026-12-24"


def page(name, endpoint, query):
    path = root / (name + ".json.gz")
    if path.exists():
        return json.loads(gzip.decompress(path.read_bytes()))
    url = "https://www.federalregister.gov/api/v1/" + endpoint + ".json?" + urlencode(query, doseq=True)
    time.sleep(0.6)
    res = subprocess.run(
        [
            "curl",
            "--compressed",
            "-sS",
            "--max-time",
            "35",
            "--max-filesize",
            "12000000",
            "-w",
            "%{http_code}",
            url,
        ],
        capture_output=True,
        check=False,
    )
    status = res.stdout[-3:]
    if status in (b"403", b"429"):
        raise SystemExit("source pause " + str(status))
    if status != b"200" or res.returncode:
        print("missing", name, status, flush=True)
        return {}
    data = json.loads(res.stdout[:-3])
    data["request"] = url
    data["retrieved"] = dt.datetime.now(dt.UTC).isoformat()
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(gzip.compress(json.dumps(data).encode(), compresslevel=3))
    tmp.replace(path)
    return data


days = sorted(json.loads(Path("manifest.json").read_text()))
for month in sorted({day[:7] for day in days}):
    n = 1
    found = set()
    end = calendar.monthrange(*map(int, month.split("-")))[1]
    while True:
        v = page(
            "issue-" + month + "-" + str(n),
            "documents",
            {
                "conditions[publication_date][gte]": max(first, month + "-01"),
                "conditions[publication_date][lte]": min(last, month + "-" + str(end)),
                "fields[]": [
                    "title",
                    "publication_date",
                    "document_number",
                    "type",
                    "html_url",
                    "agencies",
                    "public_inspection_pdf_url",
                ],
                "per_page": 1000,
                "page": n,
            },
        )
        if not v:
            break
        found.update(r["document_number"] for r in v["results"])
        if n >= v["total_pages"]:
            break
        n += 1
    print(month, len(found), v.get("count"), flush=True)
for day in days:
    if dt.date.fromisoformat(day).weekday() >= 5:
        continue
    v = page(
        "inspection-" + day,
        "public-inspection-documents",
        {"conditions[available_on]": day, "per_page": 1000},
    )
    print(day, len(v.get("results", [])), v.get("count"), flush=True)
