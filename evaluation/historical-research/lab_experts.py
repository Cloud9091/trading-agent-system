"""Optional text-only snapshots. The clock is the latest known availability of each revision."""

import json
from bisect import bisect_right

from stage import iso, midnight, timestamp


class Posts:
    def __init__(self, path, start):
        timeline = []
        with path.open() as f:
            for line in f:
                row = json.loads(line)
                observed = timestamp(row["observed"])
                at = max(
                    [observed] + [timestamp(row[k]) for k in ("published", "received") if row.get(k)]
                )
                if at >= midnight(start):
                    if not isinstance(row["text"], str):
                        raise ValueError("expert text")
                    timeline.append((at, row["text"]))
        timeline.sort(key=lambda x: x[0])
        self.times = [r[0] for r in timeline]
        self.items = [
            {"id": f"post-{i}", "at": iso(at), "text": body} for i, (at, body) in enumerate(timeline, 1)
        ]

    def search(self, cut, hours):
        return self.items[bisect_right(self.times, cut - hours * 3600) : bisect_right(self.times, cut)]
