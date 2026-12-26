"""One-time import from the pre-existing price archive, then independent date-bound reads."""

import csv
import gzip
import hashlib
import io
import json
import sys
from collections import deque
from contextlib import contextmanager
from pathlib import Path

from player import EARLY, et
from stage import AUD, DATA, DAYS

ROOT = DATA / "benchmark"
CALENDAR = ROOT / "calendar.csv"
HISTORY = ROOT / "visible.gz"
RESULTS = ROOT / "outcomes.gz"
REGIMES = ROOT / "regimes.json"


def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def table(p):
    with p.open() as f:
        return list(csv.DictReader(f))


def import_regimes(path):
    # Historical point-in-time classifier, used by the scorer only.
    with path.open() as f:
        values = {r["day"]: r["market"] for r in map(json.loads, f)}
    REGIMES.write_text(json.dumps(values, sort_keys=True))


@contextmanager
def compressed(path):
    with (
        gzip.GzipFile(filename=path, mode="wb", compresslevel=2, mtime=0) as raw,
        io.TextIOWrapper(raw, encoding="utf-8") as text,
    ):
        yield text


def prepare(base):
    ROOT.mkdir(exist_ok=True)
    meta = {r["id"]: r for r in table(base / "coverage.csv")}
    names = {r["Symbol"].replace(".", "-"): r["Security"] for r in table(base / "data/large.csv")}
    for f in ["other.csv", "extra.csv"]:
        names.update({r["symbol"]: r["name"] for r in table(base / f)})
    sessions = [r["day_et"] for r in table(AUD / "daily.csv") if int(r["session"])]
    if len(sessions) != 501:
        raise ValueError("calendar mismatch")
    calendar = "day\n" + "".join(d + "\n" for d in sessions)
    levels = {}
    actual = []

    def code(i):
        return "SPY" if i == "M" else meta[i]["symbol"]

    with (
        gzip.open(base / "tape.gz", "rt") as inp,
        compressed(ROOT / "visible.tmp") as visible,
        compressed(ROOT / "outcomes.tmp") as outcomes,
    ):
        for line in inp:
            day, packet, execution = json.loads(line)
            if not packet["spy"]:
                continue
            # Reconstruction uses ratios, never a currently adjusted dollar price.
            prices = {
                code(i): [levels.get(i, 1) * gap, levels.get(i, 1) * k]
                for i, (k, gap) in execution.items()
            }
            for i in execution:
                levels[i] = prices[code(i)][1]
            if day >= DAYS[0]:
                actual.append(day)
            active = {"SPY": [levels["M"], 0, "", "", "benchmark"]}
            for i, _, _, _, _, _, v in packet["rows"]:
                row = meta[i]
                s = code(i)
                active[s] = [levels[i], v, row["industry"], names.get(s, ""), row["class"]]
            print(json.dumps([day, active], separators=(",", ":")), file=visible)
            print(json.dumps([day, prices], separators=(",", ":")), file=outcomes)
    if actual != sessions:
        raise ValueError("calendar and market tape disagree")
    for p in [HISTORY, RESULTS]:
        pending = ROOT / (p.stem + ".tmp")
        # A reimport of the same series must not invalidate a previously sealed benchmark.
        if p.exists():
            with gzip.open(p, "rb") as old, gzip.open(pending, "rb") as new:
                if (
                    hashlib.file_digest(old, "sha256").digest()
                    == hashlib.file_digest(new, "sha256").digest()
                ):
                    pending.unlink()
                    continue
        pending.replace(p)
    CALENDAR.write_text(calendar)
    print("sessions", len(actual), "identifiers", len(meta))


def close(day):
    return et(day, 780 if day in EARLY else 960)


class Market:
    def __init__(self):
        self.f = gzip.open(HISTORY, "rt")  # noqa: SIM115 - owned until Market.close
        self.stream = map(json.loads, self.f)
        self.pending = next(self.stream, None)
        self.history = deque(maxlen=64)
        self.cache = None

    def advance(self, cut):
        while self.pending:
            day = self.pending[0]
            if close(day) > cut:
                break
            self.history.append(self.pending)
            self.pending = next(self.stream, None)
            self.cache = None
        return self.history[-1][0] if self.history else None

    def snapshot(self):
        if self.cache is None:
            history = list(self.history)
            if not history:
                raise ValueError("no price history")
            self.cache = {
                "days": [d for d, _ in history],
                "symbols": {
                    s: {
                        "industry": item[2],
                        "name": item[3],
                        "size": item[4],
                        "levels": [p[s][0] if s in p else None for _, p in history],
                        "turnover": [p[s][1] if s in p else None for _, p in history[-25:]],
                    }
                    for s, item in history[-1][1].items()
                },
            }
        return self.cache

    def close(self):
        self.f.close()


if __name__ == "__main__":
    prepare(Path(sys.argv[1]))
    if len(sys.argv) > 2:
        import_regimes(Path(sys.argv[2]))
