"""Publisher URL inventory only. A sitemap lastmod is not a release time or an article title."""

import csv
import datetime as dt
import gzip
import io
import os
import re
import subprocess
import time
import xml.etree.ElementTree as xml
from pathlib import Path

os.umask(0o077)
root = Path("pr")
root.mkdir(exist_ok=True)


def fetch(url):
    time.sleep(1)
    return subprocess.check_output(
        ["curl", "-fsS", "--max-time", "40", "--max-filesize", "15000000", url]
    )


index = fetch("https://www.prnewswire.com/sitemap-gz.xml").decode()
for url in re.findall(
    r"<loc>(https://www\.prnewswire\.com/Sitemap_Index_[A-Za-z]+_\d{4}\.xml\.gz)</loc>", index
):
    m = dt.datetime.strptime(url.split("Index_")[1], "%b_%Y.xml.gz").strftime("%Y-%m")
    path = root / (m + ".csv.gz")
    if not "2024-12" <= m <= "2026-12" or path.exists():
        continue
    buf = fetch(url)
    tmp = path.with_suffix(".part")
    count = 0
    with gzip.open(tmp, "wt") as f, gzip.open(io.BytesIO(buf)) as stream:
        w = csv.writer(f)
        for _, entry in xml.iterparse(stream):
            if not entry.tag.endswith("}url"):
                continue
            loc = entry.findtext("{*}loc")
            if loc and loc.startswith("https://www.prnewswire.com/news-releases/"):
                w.writerow([loc, entry.findtext("{*}lastmod"), url])
                count += 1
            entry.clear()
    tmp.replace(path)
    print(m, count, flush=True)
