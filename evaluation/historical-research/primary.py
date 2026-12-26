"""Broad, pre-specified sample of corporate releases and the full Fed press-release list."""

import csv
import datetime as dt
import gzip
import hashlib
import html
import json
import os
import re
import sqlite3
import subprocess
import sys
import time
from pathlib import Path
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")
AUD = Path("../event-replay-audit")
ROOT = Path("data/primary")
ROOT.mkdir(exist_ok=True, parents=True)
os.umask(0o077)
TOPIC = re.compile(
    r"-(?:launch\w*|introduc\w*|awarded|approv\w*|breakthrough|clinical|unveils?|agreement|regulatory|technology|production|capacity|order|facility|collabor\w*|contract|wins?|partnership|prototype|study|expan\w*|licens\w*|first|releases?|design|opens?|commission\w*|adopt\w*|plant|trial|rollout|pilot|withdraw\w*|delays?|suspend\w*|invests?|funding|terminat\w*|disrupt\w*)-"
)


def wire():
    best = {}
    for fn in sorted((AUD / "pr").glob("*.csv.gz")):
        with gzip.open(fn, "rt") as f:
            for url, modified, _ in csv.reader(f):
                if not modified or not url.startswith("https://www.prnewswire.com/news-releases/"):
                    continue
                if re.search(
                    r"law-firm|class-action|stockholder-alert|investor-alert|market-size|shareholder-alert|industry-report|market-to-|market-worth|investigation-of|reminds-investors|market-research|investors-with-losses|market-forecast|financial-results",
                    url,
                ):
                    continue
                day = str(dt.datetime.fromisoformat(modified).astimezone(ET).date())
                if not "2024-12-25" <= day <= "2026-12-24":
                    continue
                k = ("0" if TOPIC.search(url.rsplit("/", 1)[-1]) else "1") + hashlib.sha256(
                    ("r1-fixed-v1/" + url).encode()
                ).hexdigest()
                best[day] = min((k, url, modified), best.get(day, ("z", "", "")))
    for day, (_, url, modified) in sorted(best.items()):
        yield "wire-" + day, url, modified, ""


def fed():
    db = sqlite3.connect((AUD / "inventory.sqlite").resolve().as_uri() + "?mode=ro", uri=True)
    for url, t, h in db.execute(
        "SELECT url,reported_utc,title FROM lead WHERE source='fed' ORDER BY reported_utc"
    ):
        if not re.fullmatch(
            r"https://www\.federalreserve\.gov/newsevents/pressreleases/[A-Za-z0-9]+\.htm", url
        ):
            continue
        yield "fed-" + url.split("/")[-1][:-4], url, t, h


def field(txt, pattern):
    m = re.search(pattern, txt, re.IGNORECASE | re.DOTALL)
    return html.unescape(m.group(1).strip()) if m else ""


def read(url, delay):
    time.sleep(delay)
    p = subprocess.run(
        [
            "curl",
            "-sS",
            "--max-time",
            "35",
            "--compressed",
            "--max-filesize",
            "2700000",
            "-w",
            "%{http_code}",
            url,
        ],
        check=False,
        capture_output=True,
    )
    code = p.stdout[-3:]
    if code in (b"429", b"403"):
        raise SystemExit("pause " + str(code))
    if p.returncode or code != b"200":
        return ""
    return p.stdout[:-3].decode(errors="replace")


def get(name, url, t, headline):
    path = ROOT / (name + ".json.gz")
    if path.exists():
        return "cached"
    data = read(url, 1.6 if name.startswith("wire-") else 1.0)
    if not data:
        return "miss"
    if name.startswith("wire-"):
        headline = field(data, r'<meta property="og:title" content="([^"]*)"')
        issued = field(data, r'"datePublished":\s*"([^"]*)"')
        changed = field(data, r'"dateModified":\s*"([^"]*)"')
        body = field(data, r'<section class="release-body[^"]*">(.*?)</section>')
    else:
        issued = t
        changed = field(data, r'id="lastUpdate"[^>]*>Last Update:\s*([^<]*)')
        body = field(data, r'<div id="article">(.*?)<div id="lastUpdate"')
    text = []
    for para in re.findall(r"<p\b[^>]*>(.*?)</p>", body, re.IGNORECASE | re.DOTALL):
        p = " ".join(html.unescape(re.sub("<[^>]+>", " ", para)).split())
        if re.match("(?:for media inquiries|source |contacts?:|media contacts?)", p, re.IGNORECASE):
            break
        if p and len(p) > 15:
            text.append(p)
    if not issued or not headline or not text:
        return "unparsed"
    r = {
        "url": url,
        "marker": t,
        "title": headline,
        "published": issued,
        "modified": changed,
        "body": "\n".join(text)[:15000],
        "downloaded": dt.datetime.now(dt.UTC).isoformat(),
        "html_sha256": hashlib.sha256(data.encode()).hexdigest(),
    }
    tmp = path.with_suffix(".part")
    tmp.write_bytes(gzip.compress(json.dumps(r, ensure_ascii=False).encode()))
    tmp.replace(path)
    return (len(r["body"]), issued, changed)


if __name__ == "__main__":
    for item in fed() if sys.argv[1] == "fed" else wire():
        print(item[0], get(*item), flush=True)
