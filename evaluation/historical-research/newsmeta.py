"""Restore headline descriptions only to the optional unversioned research arm."""

import gzip
import json

import duckdb

from stage import AUD, DATA


def run():
    q = duckdb.connect(config={"threads": 1, "memory_limit": "240MB"})
    q.execute("SET TimeZone='UTC'")
    p = DATA / "metadata.ndjson.gz"
    temp = p.with_suffix(".part")
    q.execute(
        "SELECT ts, title, link, source_id, description FROM read_parquet(?)",
        [str(AUD / "news.parquet")],
    )
    with gzip.open(temp, "wt", compresslevel=2) as f:
        while batch := q.fetchmany(1000):
            for t, h, u, src, b in batch:
                if not t or not h:
                    continue
                f.write(
                    json.dumps([t.isoformat(), h, u, src, (b or "")[:1200]], ensure_ascii=False) + "\n"
                )
    q.close()
    temp.replace(p)


if __name__ == "__main__":
    run()
