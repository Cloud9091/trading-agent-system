"""Read one fixed public news sample per month plus a gap control. Keep counts only."""

import gzip
import io
import json
import subprocess
import time
import zipfile
import zlib
from pathlib import Path


def fetch(url, limit, partial=False):
    time.sleep(0.6)
    args = ["curl", "-sS", "--max-time", "50", "--fail", "--max-filesize", str(limit)]
    if partial:
        args += ["--range", f"0-{limit - 1}"]
    return subprocess.check_output(args + [url])


def probe_gkg(stamp):
    url = f"https://data.gdeltproject.org/gdeltv2/{stamp}.gkg.csv.zip"
    with zipfile.ZipFile(io.BytesIO(fetch(url, 40 * 2**20))) as z, z.open(z.namelist()[0]) as f:
        rows = titles = links = 0
        for row in f:
            cells = row.split(b"\t")
            rows += 1
            titles += int(b"<PAGE_TITLE>" in row)
            links += int(len(cells) > 4 and cells[4].startswith(b"http"))
        return {"rows": rows, "titles": titles, "links": links}


def probe_cc(day):
    url = "https://data.commoncrawl.org/"
    prefix = "crawl-data/CC-NEWS/" + day[:4] + "/" + day[4:6] + "/"
    names = gzip.decompress(fetch(url + prefix + "warc.paths.gz", 2**20)).decode().splitlines()
    name = next(p for p in names if "CC-NEWS-" + day in p)
    assert name.startswith(prefix)
    buf = fetch(url + name, 2**20, True)
    decoded = bytearray()
    while buf and len(decoded) < 6 * 2**20:
        z = zlib.decompressobj(16 + zlib.MAX_WBITS)
        decoded.extend(z.decompress(buf, 6 * 2**20 - len(decoded)))
        buf = z.unused_data
    responses = [r for r in bytes(decoded).split(b"WARC/1.") if b"WARC-Type: response" in r]
    return {
        "path": name,
        "responses": len(responses),
        "captured": sum(b"WARC-Date:" in r and b"WARC-Target-URI:" in r for r in responses),
        "html": sum(b"<title" in r.lower() for r in responses),
    }


out = {}
for month in sorted(json.loads(Path("probes.json").read_text())) + ["2025-06-gap"]:
    day = month[:7].replace("-", "") + ("18" if "gap" in month else "28" if month == "2024-12" else "10")
    x = out[day] = {}
    for source, probe in [
        ("cc", lambda day=day: probe_cc(day)),
        ("gkg", lambda day=day: probe_gkg(day + "150000")),
    ]:
        try:
            x[source] = probe()
        except (
            subprocess.SubprocessError,
            OSError,
            ValueError,
            zlib.error,
            zipfile.BadZipFile,
            StopIteration,
            IndexError,
            EOFError,
        ) as exc:
            x[source + "Error"] = str(exc)[:300]
    print(day, x, flush=True)
    Path("samples.json").write_text(json.dumps(out, indent=1))
