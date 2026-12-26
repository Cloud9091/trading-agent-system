"""Only historical editorial headline blocks, never live sidebars or redirects."""

import datetime as dt
import gzip
import hashlib
import html
import json
import re
import subprocess
import sys
import time

from stage import DATA, DAYS, ET

SITES = ("techmeme", "memeorandum")


def snapshot(text, day):
    when = dt.datetime.fromisoformat(day).replace(hour=18, tzinfo=ET)
    title = re.search("<title>([^<]+)", text, re.IGNORECASE)
    if not title:
        return None
    try:
        actual = dt.datetime.strptime(
            title[1].split("@ ")[-1].strip(), "%I:%M %p ET, %B %d, %Y"
        ).replace(tzinfo=ET)
    except ValueError:
        return None
    return actual.isoformat() if abs((actual - when).total_seconds()) <= 3600 else None


def extract(text, day):
    if not snapshot(text, day):
        return []
    rows = []
    for u, h in re.findall(
        r'<strong class="L\d"><a (?:class="ourh" )?href="(https?://[^"]+)"[^>]*>(.*?)</a></strong>',
        text,
        re.IGNORECASE,
    ):
        title = " ".join(html.unescape(re.sub("<[^>]+>", "", h)).split())
        if len(title) > 8:
            rows.append([html.unescape(u).split("?")[0].split("#")[0], title])
    return rows


def main(site):
    if site not in SITES:
        raise ValueError(site)
    folder = DATA / site
    folder.mkdir(exist_ok=True, parents=True)
    for day in DAYS:
        if len(sys.argv) > 2 and day > sys.argv[2]:
            break
        p = folder / (day + ".json.gz")
        if p.exists():
            continue
        url = "https://www." + site + ".com/" + day[2:].replace("-", "") + "/h1800"
        time.sleep(1.1)
        r = subprocess.run(
            [
                "curl",
                "--compressed",
                "-sS",
                "--max-time",
                "35",
                "--max-filesize",
                "3500000",
                "-w",
                "%{http_code}",
                url,
            ],
            capture_output=True,
            check=False,
        )
        code = r.stdout[-3:]
        if code in (b"429", b"403"):
            raise SystemExit("pause")
        rows = (
            extract(r.stdout[:-3].decode(errors="replace"), day)
            if code == b"200" and not r.returncode
            else []
        )
        if rows:
            tmp = p.with_suffix(".part")
            tmp.write_bytes(
                gzip.compress(
                    json.dumps(
                        {
                            "day": day,
                            "at": snapshot(r.stdout[:-3].decode(errors="replace"), day),
                            "source": site,
                            "ref": url,
                            "sha256": hashlib.sha256(r.stdout[:-3]).hexdigest(),
                            "rows": rows,
                        }
                    ).encode()
                )
            )
            tmp.replace(p)
        print(day, len(rows), code, flush=True)


if __name__ == "__main__":
    main(sys.argv[1])
