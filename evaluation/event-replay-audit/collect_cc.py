"""Sample all CC-NEWS files at the GKG interruption. Keep complete responses only."""

import csv
import gzip
import html
import os
import re
import subprocess
import time
import zlib
from pathlib import Path

os.umask(0o077)
root = Path("cc")
root.mkdir(exist_ok=True)
host = "https://data.commoncrawl.org/"
size = 2**21


def read(path, partial=False):
    time.sleep(0.65)
    req = ["curl", "-sS", "--max-time", "45", "--max-filesize", str(size)]
    if partial:
        req += ["--range", f"0-{size - 1}"]
    p = subprocess.run(
        req + ["--write-out", "%{http_code}", host + path], capture_output=True, check=False
    )
    if p.stdout[-3:] in (b"403", b"429"):
        raise SystemExit("source pause")
    if p.returncode or p.stdout[-3:] != (b"206" if partial else b"200"):
        raise ValueError(p.stdout[-3:])
    return p.stdout[:-3]


def responses(buf):
    while buf:
        z = zlib.decompressobj(16 + zlib.MAX_WBITS)
        rec = z.decompress(buf, 12 * 2**20)
        if not z.eof:
            break
        buf = z.unused_data
        metadata, sep, payload = rec.partition(b"\r\n\r\n")
        if (
            not sep
            or b"WARC-Type: response" not in metadata
            or not re.match(rb"HTTP/[\d.]+ 200 ", payload)
        ):
            continue
        fields = dict(
            x.split(": ", 1) for x in metadata.decode(errors="replace").splitlines() if ": " in x
        )
        url, stamp = fields.get("WARC-Target-URI", ""), fields.get("WARC-Date")
        m = re.search(rb"<title(?:\s[^>]*)?>(.{3,1900}?)</title>", payload, re.IGNORECASE | re.DOTALL)
        if m and stamp and url.startswith(("https://", "http://")):
            title = " ".join(html.unescape(m[1].decode("utf-8", "replace")).split())
            if len(title) >= 8 and "\ufffd" not in title:
                yield stamp, url, title[:600], fields.get("WARC-Record-ID", "")


for month in ("2025/06", "2025/07"):
    prefix = "crawl-data/CC-NEWS/" + month + "/"
    for f in gzip.decompress(read(prefix + "warc.paths.gz")).decode().splitlines():
        name = Path(f).name
        if not f.startswith(prefix) or not "20250614" <= name[8:16] <= "20250702":
            continue
        out = root / (name + ".csv.gz")
        if out.exists():
            continue
        try:
            rows = list(responses(read(f, True)))
        except (ValueError, zlib.error) as e:
            print("missing", name, str(e)[:70], flush=True)
            continue
        tmp = out.with_suffix(".tmp")
        with gzip.open(tmp, "wt") as stream:
            csv.writer(stream).writerows(rows)
        tmp.replace(out)
        print(name, len(rows), flush=True)
