"""Time-bounded multi-strategy runner. Only trusted drivers should be installed."""

import argparse
import datetime as dt
import hashlib
import json
import os
import select
import selectors
import subprocess
import sys
import tempfile
import time
from contextlib import ExitStack, closing
from pathlib import Path

from lab_experts import Posts
from lab_market import CALENDAR, HISTORY, REGIMES, RESULTS, Market, close, sha, table
from player import Player, et, schedule
from stage import DATA, DAYS, FEEDS, iso

HOME = Path(__file__).resolve().parent
RUNS = DATA / "experiments"


def encode(x):
    return json.dumps(x, sort_keys=True, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def digest(x):
    return hashlib.sha256(encode(x).encode()).hexdigest()


def cuts(sessions, start, end, cadence):
    weekly = set(sorted(sessions)[::5])
    for d, slots in schedule(sessions):
        if not start <= d <= end:
            continue
        if cadence == "operations":
            yield from slots
        elif cadence == "daily":
            yield et(d, 1005)
        elif d in sessions:
            if cadence == "twice":
                yield et(d, 495)
            if cadence != "weekly" or d in weekly:
                yield close(d) + 2700


def archive_id(start, end):
    frozen = json.loads((DATA / "frozen.json").read_text())
    index = {r["day"]: r["sha256"] for r in frozen}
    used = {}
    for d in DAYS:
        if not start <= d <= end:
            continue
        used[d] = {}
        for feed in FEEDS:
            p = DATA / "shards" / feed / (d + ".gz")
            expected = index[d].get(feed)
            if expected:
                if not p.exists() or sha(p) != expected:
                    raise ValueError(f"changed source {feed} {d}")
                used[d][feed] = expected
            elif p.exists():
                raise ValueError(f"unfrozen source {feed} {d}")
    return digest(used)


class Driver:
    def __init__(self, info, folder):
        argv = [s.replace("$LAB", str(HOME)) for s in info["command"]]
        self.timeout = info.get("timeout_seconds", 120)
        env = {
            "PATH": os.environ["PATH"],
            "HOME": str(folder),
            "DISCOVERY_LAB": "test",
            "PYTHONDONTWRITEBYTECODE": "1",
            "LANG": "en_US.UTF-8",
            "TZ": "UTC",
        }
        self.proc = subprocess.Popen(
            argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE, cwd=folder, env=env, bufsize=0
        )
        self.sel = selectors.DefaultSelector()
        self.sel.register(self.proc.stdout, selectors.EVENT_READ)
        self.buf = b""
        os.set_blocking(self.proc.stdin.fileno(), False)

    def send(self, x, end):
        raw = memoryview((encode(x) + "\n").encode())
        while raw:
            if (
                time.monotonic() >= end
                or not select.select([], [self.proc.stdin], [], max(0, end - time.monotonic()))[1]
            ):
                raise TimeoutError("driver not reading")
            try:
                n = self.proc.stdin.write(raw)
            except BrokenPipeError as exc:
                raise RuntimeError("driver ended before decision") from exc
            if n:
                raw = raw[n:]

    def receive(self, end):
        while b"\n" not in self.buf:
            if not self.sel.select(max(0, end - time.monotonic())):
                raise TimeoutError("driver timeout")
            block = os.read(self.proc.stdout.fileno(), 65536)
            if not block:
                raise RuntimeError("driver ended before decision")
            self.buf += block
        line, self.buf = self.buf.split(b"\n", 1)
        return json.loads(line)

    def close(self):
        self.sel.close()
        self.proc.stdin.close()
        try:
            self.proc.wait(timeout=3)
        except subprocess.TimeoutExpired:
            self.proc.kill()
            self.proc.wait()
        self.proc.stdout.close()


class Received:
    """Use a byte per article instead of retaining millions of identifier strings."""

    def __init__(self, scope):
        self.prefix = scope + "-D"
        self.got = bytearray()
        self.posts = set()

    def add(self, tag):
        n = int(tag[len(self.prefix) :])
        if n >= len(self.got):
            self.got.extend(bytes(n + 65536 - len(self.got)))
        self.got[n] = 1

    def __contains__(self, tag):
        if isinstance(tag, str) and tag in self.posts:
            return True
        if not isinstance(tag, str) or not tag.startswith(self.prefix):
            return False
        suffix = tag[len(self.prefix) :]
        if not suffix.isascii() or not suffix.isdigit() or len(suffix) > 9 or suffix.startswith("0"):
            return False
        n = int(suffix)
        return n < len(self.got) and self.got[n] == 1


def validate(result, seen):
    if not isinstance(result, dict) or not ("picks" in result or "fields" in result):
        raise ValueError("bad response")
    for name, key, cap in [("picks", "symbol", 10), ("fields", "field", 2)]:
        items = result.get(name, [])
        if not isinstance(items, list) or len(items) > cap:
            raise ValueError("wrong number of " + name)
        values = set()
        for item in items:
            v = item[key]
            if not isinstance(v, str) or not v.strip() or v in values:
                raise ValueError("invalid or duplicate " + key)
            values.add(v)
            if not isinstance(item.get("evidence", []), list) or not all(
                i in seen for i in item.get("evidence", [])
            ):
                raise ValueError("unseen evidence ID")
    return result


def consult(worker, frame, player, market, seen, log, posts=None):
    start = time.monotonic()
    worker.send(frame, start + worker.timeout)
    count = 0
    while True:
        msg = worker.receive(start + worker.timeout)
        if msg.get("type") == "decision":
            answer = validate(msg["result"], seen)
            return {
                "answer": answer,
                "calls": count,
                "elapsed_ms": round(1000 * (time.monotonic() - start)),
            }
        if msg.get("type") != "ask":
            raise ValueError("expected ask or decision")
        query = msg["request"]
        if query == {"op": "market"} and market is not None:
            result = market.snapshot()
        elif (
            query.get("op") == "experts"
            and set(query) == {"op", "hours"}
            and type(query["hours"]) is int
            and 1 <= query["hours"] <= 168
        ):
            hits = posts.search(player.now, query["hours"]) if posts is not None else []
            seen.posts.update(row["id"] for row in hits)
            result = {"enabled": posts is not None, "hits": hits}
        elif (
            query.get("op") == "titles"
            and set(query) == {"op", "hours"}
            and type(query["hours"]) is int
            and 1 <= query["hours"] <= 168
        ):
            hits = []
            for n, t, h, u, src, k in player.db.execute(
                "SELECT id,t,h,u,src,k FROM doc WHERE t>? AND src!='sec' ORDER BY t,id",
                (player.now - query["hours"] * 3600,),
            ):
                if src == "wiki" and json.loads(k)["action"] == "removed":
                    continue
                hits.append([player.tag(n), t, h, u, src])
                seen.add(player.tag(n))
            result = {"rows": hits}
        else:
            result = player.ask(query)
            hits = result.get("hits", []) + result.get("same_path", [])
            if result.get("document"):
                hits.append(result["document"])
            for x in hits:
                seen.add(x["id"])
        count += 1
        print(encode([frame["cut"], query, digest(result)]), file=log)
        worker.send({"type": "answer", "result": result}, start + worker.timeout)


def run(config, run_id):
    if not run_id or not run_id.replace("-", "").replace("_", "").isalnum():
        raise ValueError("run id")
    os.umask(0o077)
    root = RUNS / run_id
    if root.exists():
        raise FileExistsError("choose a new run id")
    start, end = config["start"], config["end"]
    warm = config.get("history_start", start)
    if any(x not in DAYS for x in [warm, start, end]) or not warm <= start <= end:
        raise ValueError("date range")
    cadence = config["cadence"]
    if cadence not in ["operations", "weekly", "daily", "session", "twice"]:
        raise ValueError(cadence)
    arms = config["arms"]
    if not arms or not all(k.isidentifier() for k in arms):
        raise ValueError("arm names")
    timeline = list(cuts({r["day"] for r in table(CALENDAR)}, start, end, cadence))
    if not timeline:
        raise ValueError("no scheduled cuts")
    prices = config.get("market", True)
    post_file = DATA / "benchmark/experts.jsonl"
    posts = Posts(post_file, warm) if any(a.get("experts") is True for a in arms.values()) else None
    manifest = {
        "experts": sha(post_file) if posts is not None else None,
        "protocol": 1,
        "plan": config,
        "news": archive_id(warm, end),
        "calendar": sha(CALENDAR),
        "prices": sha(HISTORY) if prices else None,
        "outcomes": sha(RESULTS) if prices else None,
        "regimes": sha(REGIMES) if prices and REGIMES.exists() else None,
        "hybrid": digest(
            {
                str(p.relative_to(HOME.parents[1])): sha(p)
                for p in sorted((HOME.parents[1] / "discovery/hybrid").rglob("*"))
                if p.suffix in (".ts", ".mjs") and "node_modules" not in p.parts
            }
        ),
        "schedule": digest(timeline),
        "files": {p.name: sha(p) for p in sorted(HOME.iterdir()) if p.suffix in (".py", ".mjs")},
        "drivers": {
            k: [
                sha(Path(s.replace("$LAB", str(HOME))))
                for s in v["command"]
                if s.startswith(("$LAB/", "/")) and Path(s.replace("$LAB", str(HOME))).is_file()
            ]
            for k, v in arms.items()
        },
    }
    root.mkdir(parents=True)
    (root / "plan.json").write_text(encode(manifest))
    out = root / "decisions.jsonl"
    with ExitStack() as stack:
        file = stack.enter_context(out.open("x"))
        player = stack.enter_context(Player(config["track"], warm))
        market = stack.enter_context(closing(Market())) if prices else None
        workers = {}
        for k, v in arms.items():
            folder = stack.enter_context(tempfile.TemporaryDirectory())
            workers[k] = (
                stack.enter_context(closing(Driver(v, folder))),
                Received(player.scope),
                stack.enter_context((root / (k + ".calls")).open("x")),
            )
        for i, cut in enumerate(timeline):
            added = player.advance(cut)
            price_day = market.advance(cut) if market else None
            shared = {
                "type": "step",
                "cut": iso(cut),
                "track": config["track"],
                "price_day": price_day,
                "new": added,
            }
            answers = {}
            for k, (worker, seen, log) in workers.items():
                answers[k] = consult(
                    worker,
                    {**shared, "options": arms[k].get("options", {})},
                    player,
                    market,
                    seen,
                    log,
                    posts if arms[k].get("experts") is True else None,
                )
            print(encode({"step": shared, "arms": answers}), file=file, flush=True)
            if i % 20 == 0:
                print(i + 1, len(timeline), iso(cut), flush=True)
    (root / "sealed.json").write_text(
        encode({"plan": sha(root / "plan.json"), "predictions": sha(out), "count": len(timeline)})
    )
    return root


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("config", type=Path)
    parser.add_argument("run_id", nargs="?", default=dt.datetime.now().strftime("run-%Y%m%d-%H%M%S"))
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--predict-only", action="store_true")
    mode.add_argument("--baseline", help="compare this run with a previous sealed run")
    args = parser.parse_args()
    config = json.loads(args.config.read_text())
    os.chdir(HOME)
    baseline = []
    if args.baseline:
        if (
            not config.get("market", True)
            or not args.baseline.replace("-", "").replace("_", "").isalnum()
            or not (RUNS / args.baseline / "sealed.json").exists()
        ):
            parser.error("baseline requires an existing sealed run and market data")
        baseline = [args.baseline]
    root = run(config, args.run_id)
    print(root, flush=True)
    if not args.predict_only and config.get("market", True):
        subprocess.run([sys.executable, "-B", "lab_score.py", *baseline, root.name], check=True)


if __name__ == "__main__":
    main()
