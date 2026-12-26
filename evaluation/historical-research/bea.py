"""Walk the official historical releases by year. Preserve embargo clock and later page update."""

import datetime as dt
import gzip
import hashlib
import html
import json
import re

from primary import field, read
from stage import DATA, END, ET, START

base = "https://www.bea.gov"


def clean(txt):
    return " ".join(html.unescape(re.sub("<[^>]*>", " ", txt)).split())


def index(year, tag):
    queue = {0}
    seen = set()
    urls = set()
    while queue:
        i = min(queue)
        queue.remove(i)
        seen.add(i)
        raw = read(base + "/news/archive?created_1=" + tag + "&page=" + str(i), 1.25)
        if not raw:
            raise ValueError(("index", tag, i))
        urls.update(re.findall(r'href="(/news/' + str(year) + r'/[a-z0-9-]+)"', raw))
        queue.update(
            int(n) for n in re.findall(r"created_1=\d+&amp;page=(\d+)", raw) if int(n) not in seen
        )
    if not urls:
        raise ValueError("check year selector")
    return sorted(urls)


def parse(raw, url):
    title = clean(field(raw, r"<title>([^|<]+)"))
    embargo = clean(field(raw, r'class="field field--name-field-release-date[^>]*>(.*?)</div>'))
    match = re.search(
        r"(\d{1,2}:\d\d)\s*([ap])\.?m\.?\s+E[SD]?T.*?([A-Za-z]+ \d{1,2}, 20\d\d)", embargo, re.IGNORECASE
    )
    modified = field(raw, r"Page last modified on\s*(\d+/\d+/\d+)")
    if not match or not title:
        return
    clock = dt.datetime.strptime(
        match[3] + " " + match[1] + match[2].upper() + "M", "%B %d, %Y %I:%M%p"
    ).replace(tzinfo=ET)
    if not START <= str(clock.date()) <= END:
        return
    body = raw.split('col-md-12 release-body">', 1)[-1].split("Next release:", 1)[0]
    parts = (
        [clean(p) for p in re.findall(r"<p\b[^>]*>(.*?)</p>", body, re.DOTALL | re.IGNORECASE)]
        if "release-body" in raw
        else []
    )
    return {
        "title": title,
        "at": clock.isoformat(),
        "embargo": embargo,
        "modified": modified,
        "url": base + url,
        "excerpt": "\n".join(parts[:9])[:6000],
        "sha256": hashlib.sha256(raw.encode()).hexdigest(),
    }


def main():
    folder = DATA / "bea"
    folder.mkdir(parents=True, exist_ok=True)
    for year, tag in [(2024, "3"), (2025, "2"), (2026, "1")]:
        links = index(year, tag)
        print(year, len(links), flush=True)
        for path in links:
            name = folder / (str(year) + "-" + path.split("/")[-1] + ".json.gz")
            if name.exists():
                continue
            raw = read(base + path, 1.1)
            record = parse(raw, path)
            if record:
                temp = name.with_suffix(".part")
                temp.write_bytes(gzip.compress(json.dumps(record).encode()))
                temp.replace(name)
                print(record["at"], record["modified"], len(record["excerpt"]), flush=True)
            else:
                print("excluded", path, flush=True)


if __name__ == "__main__":
    main()
