"""Capture a clock-selected sample of contemporaneous publisher pages each day."""

import datetime as dt
import gzip
import json
import os
import re
import shutil
import subprocess
import time
import zlib
from html.parser import HTMLParser
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path("data/captures")
HOST = "https://data.commoncrawl.org/"
ET = ZoneInfo("America/New_York")
os.umask(0o077)
ROOT.mkdir(exist_ok=True, parents=True)


class Pages(HTMLParser):
    def __init__(self):
        super().__init__()
        self.stack = []
        self.tag = None
        self.buf = []
        self.title = self.summary = ""
        self.paragraphs = []

    def handle_starttag(self, tag, attrs):
        if tag in ("style", "noscript", "script", "nav", "aside", "footer", "form", "svg"):
            self.stack.append(tag)
        if self.stack:
            return
        if tag == "meta":
            f = dict(attrs)
            if (f.get("property") or f.get("name") or "").lower() in (
                "og:description",
                "description",
            ) and not self.summary:
                self.summary = " ".join((f.get("content") or "").split())[:700]
        if tag in ("title", "p"):
            self.tag = tag
            self.buf = []

    def handle_endtag(self, tag):
        if self.stack and tag == self.stack[-1]:
            self.stack.pop()
        if self.tag != tag:
            return
        text = " ".join("".join(self.buf).split())
        if tag == "title" and not self.title:
            self.title = text[:500]
        if (
            tag == "p"
            and len(text) > 64
            and len(self.paragraphs) < 12
            and not re.search(
                r"accept cookies|privacy policy|subscribe|terms of use|sign up|all rights reserved|notification settings|newsletter",
                text,
                re.IGNORECASE,
            )
        ):
            self.paragraphs.append(text[:1200])
        self.tag = None

    def handle_data(self, data):
        if not self.stack and self.tag:
            self.buf.append(data)


def get(path, limit=None):
    time.sleep(0.65)
    req = ["curl", "-sS", "--max-time", "50", "--max-filesize", str(limit or 2**20)]
    if limit:
        req += ["--range", "0-" + str(limit - 1)]
    r = subprocess.run(req + ["-w", "%{http_code}", HOST + path], capture_output=True, check=False)
    status = r.stdout[-3:]
    if status in (b"403", b"429"):
        raise SystemExit("source pause " + str(status))
    if r.returncode or status != (b"206" if limit else b"200"):
        raise ValueError((status, r.returncode))
    return r.stdout[:-3]


def records(buf):
    offset = 0
    while buf:
        z = zlib.decompressobj(16 + zlib.MAX_WBITS)
        rec = z.decompress(buf, 12 * 2**20)
        if not z.eof:
            break
        begin = offset
        offset += len(buf) - len(z.unused_data)
        buf = z.unused_data
        header, _, payload = rec.partition(b"\r\n\r\n")
        if b"WARC-Type: response" not in header or not re.match(rb"HTTP/[\d.]+ 200 ", payload):
            continue
        fields = dict(
            x.split(": ", 1) for x in header.decode(errors="replace").splitlines() if ": " in x
        )
        url = fields.get("WARC-Target-URI", "")
        stamp = fields.get("WARC-Date")
        if not url.startswith(("https://", "http://")) or not stamp:
            continue
        _, _, body = payload.partition(b"\r\n\r\n")
        if b"<title" not in body[:350000].lower():
            continue
        article = Pages()
        try:
            article.feed(body[:600000].decode("utf8", "replace"))
        except (ValueError, AssertionError, RecursionError):
            continue
        if len(article.title) < 8 or "\ufffd" in article.title:
            continue
        yield [
            stamp,
            url,
            article.title,
            article.summary,
            "\n".join(article.paragraphs)[:4800],
            fields.get("WARC-Record-ID", ""),
            begin,
            offset,
        ]


def main():
    index = {}
    for y, m in [(2024, 12)] + [(y, m) for y in [2025, 2026] for m in range(1, 13)]:
        prefix = f"crawl-data/CC-NEWS/{y}/{m:02d}/"
        path = ROOT / f"{y}-{m:02d}.list.gz"
        if not path.exists():
            path.write_bytes(get(prefix + "warc.paths.gz"))
        for url in gzip.decompress(path.read_bytes()).decode().splitlines():
            if not url.startswith(prefix):
                continue
            match = re.search(r"CC-NEWS-(\d{14})", url)
            if not match:
                continue
            t = dt.datetime.strptime(match[1], "%Y%m%d%H%M%S").replace(tzinfo=dt.UTC).astimezone(ET)
            if not "2024-12-25" <= str(t.date()) <= "2026-12-24":
                continue
            index.setdefault(str(t.date()), []).append((abs(t.hour * 60 + t.minute - 750), url))
    for day, files in sorted(index.items()):
        out = ROOT / (day + ".json.gz")
        if out.exists():
            continue
        if shutil.disk_usage(ROOT).free < 8 * 2**30:
            raise SystemExit("space")
        for _, path in sorted(files)[:3]:
            try:
                rows = list(records(get(path, 3 * 2**20)))
            except (ValueError, zlib.error) as e:
                print("missing", day, e, flush=True)
                continue
            if rows:
                tmp = out.with_suffix(".part")
                tmp.write_bytes(
                    gzip.compress(
                        json.dumps({"path": path, "rows": rows}, ensure_ascii=False).encode(),
                        compresslevel=3,
                    )
                )
                tmp.replace(out)
                print(day, len(rows), sum(len(row[4]) > 200 for row in rows), flush=True)
                break


if __name__ == "__main__":
    main()
