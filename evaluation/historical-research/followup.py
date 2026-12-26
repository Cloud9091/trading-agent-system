"""One public source per unmatched case, equally for controls. Never feeds a simulation."""

import datetime as dt
import gzip
import hashlib
import json
import re
import subprocess
import time
import urllib.parse
import urllib.robotparser
from html.parser import HTMLParser

from stage import DATA

UA = "HistoricalMarketStudy/1.0 (https://github.com/Cloud9091/trading-agent-system)"


class Metadata(HTMLParser):
    def __init__(self):
        super().__init__()
        self.info = {}
        self.para = False
        self.parts = []
        self.text = []

    def handle_starttag(self, tag, attrs):
        if tag == "meta":
            row = dict(attrs)
            key = (row.get("property") or row.get("name") or "").lower()
            if key in [
                "og:title",
                "og:description",
                "article:published_time",
                "article:modified_time",
                "date",
                "pubdate",
            ]:
                self.info[key] = (row.get("content") or "")[:650]
        if tag == "p":
            self.para = True
            self.parts = []

    def handle_data(self, x):
        if self.para:
            self.parts.append(x)

    def handle_endtag(self, tag):
        if tag == "p" and self.para:
            s = " ".join("".join(self.parts).split())
            if len(s) > 80 and len(self.text) < 4:
                self.text.append(s[:700])
            self.para = False


def fetch(url):
    time.sleep(1.1)
    res = subprocess.run(
        [
            "curl",
            "-sS",
            "-A",
            UA,
            "--max-time",
            "18",
            "--max-filesize",
            "3200000",
            "--compressed",
            "-w",
            "%{http_code}",
            url,
        ],
        capture_output=True,
        check=False,
    )
    return (
        res.stdout[-3:].decode(errors="replace") if not res.returncode else "error",
        res.stdout[:-3].decode(errors="replace"),
    )


def main():
    folder = DATA / "followup"
    folder.mkdir(parents=True, exist_ok=True)
    policies = {}
    denied = set()
    for q in map(json.loads, (DATA / "traces.jsonl").open()):
        if q["direct"] or q["later"] or q["third"]:
            continue
        name = q["d"] + "-" + q["kind"]
        path = folder / (name + ".json.gz")
        if path.exists():
            continue
        url = q["locators"][0]
        parsed = urllib.parse.urlsplit(url)
        if parsed.scheme != "https" or parsed.hostname not in DOMAINS:
            continue
        host = parsed.hostname
        if host not in policies:
            code, robots = fetch("https://" + host + "/robots.txt")
            rules = urllib.robotparser.RobotFileParser()
            if code not in ("200", "404"):
                denied.add(host)
            rules.parse(robots.splitlines() if code == "200" else [])
            policies[host] = rules
        item = {"url": url, "stamp": dt.datetime.now(dt.UTC).isoformat(), "status": "unavailable"}
        if host not in denied and policies[host].can_fetch(UA, url):
            code, raw = fetch(url)
            item["status"] = code
            if code in ("403", "429"):
                denied.add(host)
            if code == "200":
                p = Metadata()
                p.feed(raw)
                extras = re.findall(r'"date(Published|Modified)"\s*:\s*"([^"]+)"', raw)
                date = re.findall(r"ga_four_event\('PublishDate','View','([^']+)'", raw)
                item.update(
                    info=p.info,
                    dates=extras,
                    day=date[:1],
                    paras=p.text,
                    sha256=hashlib.sha256(raw.encode()).hexdigest(),
                )
        tmp = path.with_suffix(".part")
        tmp.write_bytes(gzip.compress(json.dumps(item).encode()))
        tmp.replace(path)
        print(name, host, item["status"], bool(item.get("info", {}).get("og:title")), flush=True)


DOMAINS = {
    "nvidianews.nvidia.com",
    "www.reuters.com",
    "www.bbc.com",
    "apnews.com",
    "www.aljazeera.com",
    "edition.cnn.com",
    "www.timesofisrael.com",
    "www.theguardian.com",
    "nos.nl",
    "cnnespanol.cnn.com",
    "timesofindia.indiatimes.com",
    "www.bbc.co.uk",
    "www.shine.cn",
    "menafn.com",
    "support.microsoft.com",
    "www.eluniversal.com.mx",
    "www.ctvnews.ca",
    "www.thehindu.com",
    "thesoufancenter.org",
    "www.dawn.com",
    "www.cbc.ca",
    "www.bnionline.net",
    "www.businessinsider.com",
    "news.sky.com",
    "www.abs-cbn.com",
    "www.rfi.fr",
    "www.channelnewsasia.com",
    "renewablesnow.com",
    "www.rsi.ch",
    "www.iranintl.com",
    "www.newagebd.net",
}
if __name__ == "__main__":
    main()
