"""Compare same-day breadth on known cases, wholly outside the evaluation inventory."""

import datetime as dt
from pathlib import Path

import collect_gkg as g

g.ROOT = Path("case-only")
g.ROOT.mkdir(exist_ok=True)
for day in ["2025-05-21", "2025-05-15"]:
    t = dt.datetime.fromisoformat(day).replace(tzinfo=g.ET).astimezone(dt.UTC)
    for slot in range(96):
        stamp = (t + dt.timedelta(minutes=15 * slot)).strftime("%Y%m%d%H%M%S")
        if not Path("observations", stamp + ".csv.gz").exists():
            print(*g.get(stamp), flush=True)
