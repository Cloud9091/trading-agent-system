"""Import only dated filing pointers from a read-only local archive. Never expose the latest name/ticker."""

import csv
import gzip
import json
import os
import sqlite3
import sys
import time
from pathlib import Path

os.umask(0o077)


def export(home):
    db = sqlite3.connect((home / "hub.sqlite3").resolve().as_uri() + "?mode=ro", uri=True)
    db.executescript("PRAGMA query_only=ON;PRAGMA cache_size=-5000;PRAGMA temp_store=FILE")
    output = Path("data/filings.csv.gz")
    tmp = output.with_suffix(".part")
    count = errors = 0
    with gzip.open(tmp, "wt", compresslevel=2) as f:
        w = csv.writer(f)
        seen = set()
        for n, (ref,) in enumerate(
            db.execute(
                "SELECT DISTINCT submissions_ref FROM issuer_captures WHERE submissions_ref IS NOT NULL ORDER BY submissions_ref"
            )
        ):
            try:
                src = (home / ref).resolve()
                if not src.is_relative_to(home.resolve()):
                    raise ValueError("invalid reference")
                with gzip.open(src) as stream:
                    j = json.load(stream)
                cik = str(int(j["cik"]))
                r = j["filings"]["recent"]
                for i, t in enumerate(r["acceptanceDateTime"]):
                    if not t or not "2024-12-24" <= t[:10] <= "2026-12-25":
                        continue
                    acc = r["accessionNumber"][i]
                    if acc in seen:
                        continue
                    seen.add(acc)
                    w.writerow(
                        [
                            t,
                            r["filingDate"][i],
                            cik,
                            acc,
                            r["form"][i],
                            r["items"][i],
                            r["primaryDocument"][i],
                        ]
                    )
                    count += 1
            except (ValueError, KeyError, OSError, IndexError, EOFError):
                errors += 1
            if n % 100 == 0:
                print(n, count, errors, flush=True)
                time.sleep(0.20)
    print("complete", count, errors, flush=True)
    tmp.replace(output)


if __name__ == "__main__":
    export(Path(sys.argv[1]))
