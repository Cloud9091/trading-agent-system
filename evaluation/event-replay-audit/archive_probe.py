"""Inventory public publication lists. No market labels or credentials."""

import collections
import datetime as dt
import gzip
import io
import json
import os
import re
import subprocess
import time
import zipfile
import zlib
from pathlib import Path

os.umask(0o077)
first = dt.date(2024, 12, 25)
dates = [str(first + dt.timedelta(days=i)) for i in range(730)]
rows = {d: collections.Counter() for d in dates}
months = sorted({d[:7] for d in dates})


def curl(url, seconds=24):
    return ["curl", "--max-time", str(seconds), "--fail", "-sS", url]


def small(url, part=False):
    time.sleep(0.45)
    return subprocess.check_output(
        curl(url) + (["--range", "0-65535"] if part else []) + ["--max-filesize", str(24 * 1024 * 1024)]
    )


def save(name, vals):
    Path(name + ".json").write_text(json.dumps(vals, indent=1))


p = subprocess.Popen(
    curl("https://data.gdeltproject.org/gdeltv2/masterfilelist.txt", 180), stdout=subprocess.PIPE
)
for line in p.stdout:
    key = line.rsplit(b"/", 1)[-1].strip().decode("ascii", "ignore")
    date = key[:4] + "-" + key[4:6] + "-" + key[6:8]
    if date not in rows:
        continue
    for k in ["gkg", "export", "mentions"]:
        if key.lower().endswith("." + k + ".csv.zip"):
            rows[date][k] += 1
            rows[date][k + "_bytes"] += int(line.split()[0])
assert p.wait() == 0
save("manifest", rows)
print("indexed", len(rows), sum(d["gkg"] for d in rows.values()), flush=True)
probes = {}
for m in months:
    x = probes[m] = {}
    try:
        files = (
            gzip.decompress(
                small(
                    "https://data.commoncrawl.org/crawl-data/CC-NEWS/"
                    + m.replace("-", "/")
                    + "/warc.paths.gz"
                )
            )
            .decode()
            .splitlines()
        )
        x["ccFiles"] = len(files)
        for f in files:
            match = re.search("CC-NEWS-([0-9]{8})", f)
            if match:
                s = match[1]
                d = s[:4] + "-" + s[4:6] + "-" + s[6:]
                if d in rows:
                    rows[d]["cc"] += 1
        if m in ["2025-01", "2026-06"]:
            data = zlib.decompressobj(16 + zlib.MAX_WBITS).decompress(
                small("https://data.commoncrawl.org/" + files[0], True), 10000
            )
            x["WARC header"] = data.startswith(b"WARC/")
    except (
        subprocess.SubprocessError,
        OSError,
        ValueError,
        zlib.error,
        zipfile.BadZipFile,
        StopIteration,
        IndexError,
        EOFError,
    ) as e:
        x["ccError"] = type(e).__name__
    stamp = (m + "-28" if m == "2024-12" else m + "-10").replace("-", "") + "150000"
    try:
        data = gzip.decompress(
            small("https://data.gdeltproject.org/gdeltv3/gal/" + stamp + ".gal.json.gz")
        )
        items = [json.loads(a) for a in data.splitlines() if a.strip()]
        x["gal"] = [len(items), sum(bool(a.get("title") and a.get("url")) for a in items)]
    except (
        subprocess.SubprocessError,
        OSError,
        ValueError,
        zlib.error,
        zipfile.BadZipFile,
        StopIteration,
        IndexError,
        EOFError,
    ) as e:
        x["galError"] = type(e).__name__
    if m in ["2024-12", "2025-01", "2025-07", "2026-01", "2026-10", "2026-12"]:
        try:
            buf = small("https://data.gdeltproject.org/gdeltv2/" + stamp + ".gkg.csv.zip")
            z = zipfile.ZipFile(io.BytesIO(buf))
            with z.open(z.namelist()[0]) as f:
                x["gkgLines"] = sum(1 for _ in f)
        except (
            subprocess.SubprocessError,
            OSError,
            ValueError,
            zlib.error,
            zipfile.BadZipFile,
            StopIteration,
            IndexError,
            EOFError,
        ) as e:
            x["gkgError"] = type(e).__name__
    save("probes", probes)
    save("manifest", rows)
    print(m, x, flush=True)
