"""Read only completed runs. Compare identical replay clocks without rerunning discovery."""

import argparse
import gzip
import json
import os
import sys
from array import array
from bisect import bisect_right
from collections import Counter, defaultdict
from contextlib import ExitStack
from functools import lru_cache
from itertools import combinations
from pathlib import Path
from statistics import fmean, median

from lab import HOME, RUNS, digest, encode
from lab_market import HISTORY, REGIMES, RESULTS, close, sha
from player import et
from stage import timestamp

PERIODS = (5, 21, 63, 126, 252)


def verify(directory):
    seal = json.loads((directory / "sealed.json").read_text())
    if (
        sha(directory / "plan.json") != seal["plan"]
        or sha(directory / "decisions.jsonl") != seal["predictions"]
    ):
        raise ValueError("changed plan or decisions")
    plan = json.loads((directory / "plan.json").read_text())
    if plan["protocol"] != 1 or not plan["prices"]:
        raise ValueError("requires market-enabled protocol 1")
    with (directory / "decisions.jsonl").open() as inp:
        clock = [timestamp(json.loads(line)["step"]["cut"]) for line in inp]
    if len(clock) != seal["count"] or digest(clock) != plan["schedule"]:
        raise ValueError("timeline mismatch")
    return plan


def condition(plan):
    return digest(
        {
            k: plan[k]
            for k in ("protocol", "news", "calendar", "schedule", "prices", "regimes", "outcomes")
        }
        | {"track": plan["plan"]["track"]}
    )


def ranks(values):
    return {s: i for i, s in enumerate(sorted(values, key=lambda k: (-values[k], k)), 1)}


class Tape:
    def __init__(self):
        self.before = lru_cache(maxsize=2)(self.before)
        self.forward = lru_cache(maxsize=10)(self.forward)
        self.leaders = lru_cache(maxsize=2)(self.leaders)
        self.days = []
        self.members = []
        self.opend, self.closed, self.turn, self.missing = ({} for _ in range(4))
        with gzip.open(HISTORY, "rt") as a, gzip.open(RESULTS, "rt") as b:
            for i, ((d, shown), (other, quotes)) in enumerate(
                zip(map(json.loads, a), map(json.loads, b), strict=True)
            ):
                if d != other:
                    raise ValueError("calendar mismatch")
                self.days.append(d)
                self.members.append(
                    {sys.intern(s): sys.intern(row[2]) for s, row in shown.items() if s != "SPY"}
                )
                for s in quotes:
                    if s in self.opend:
                        continue
                    for column in (self.opend, self.closed, self.turn, self.missing):
                        column[s] = array("d", [0]) * i
                for s in self.opend:
                    op, cl = quotes.get(s, (0, 0))
                    v = shown[s][1] if s in shown else None
                    self.opend[s].append(op)
                    self.closed[s].append(cl)
                    self.turn[s].append((self.turn[s][-1] if i else 0) + (v or 0))
                    self.missing[s].append(
                        (self.missing[s][-1] if i else 0) + int(not op or not cl or v is None)
                    )
        self.bells = [et(d, 570) for d in self.days]
        self.closes = [close(d) for d in self.days]

    def indices(self, step):
        cut = timestamp(step["cut"])
        i = bisect_right(self.closes, cut) - 1
        if i < 0 or step["price_day"] != self.days[i]:
            raise ValueError("unexpected price day")
        return i, bisect_right(self.bells, cut)

    def before(self, i):
        if i < 21:
            return {}
        return ranks(
            {
                s: self.closed[s][i] / self.closed[s][i - 21] - 1
                for s in self.members[i]
                if self.missing[s][i] == self.missing[s][i - 21]
                and s in self.members[i - 21]
                and self.turn[s][i] > self.turn[s][i - 20]
            }
        )

    def forward(self, i, entry, n):
        end = entry + n - 1
        if end >= len(self.days):
            return None
        prior = self.before(i)
        benchmark = self.closed["SPY"][end] / self.opend["SPY"][entry] - 1
        fwd, rel = {}, {}
        for s in prior:
            if self.missing[s][end] != self.missing[s][entry - 1]:
                continue
            v = self.turn[s]
            rel[s] = (v[end] - v[entry - 1]) / n / ((v[i] - v[i - 20]) / 20)
            fwd[s] = self.closed[s][end] / self.opend[s][entry] - 1
        rank = ranks(fwd)
        threshold = median(rel.values()) * 1.25 if rel else None
        return {
            s: {
                "prior": prior[s],
                "rank": rank[s],
                "eligible": len(rank),
                "change": r,
                "excess": r - benchmark,
                "turnover_ratio": rel[s],
                "threshold": threshold,
                "already": prior[s] <= len(prior) // 5,
                "hit": prior[s] > len(prior) // 5
                and rank[s] <= len(rank) // 5
                and r > max(benchmark, 0)
                and rel[s] >= threshold,
            }
            for s, r in fwd.items()
        }

    def grade(self, i, entry, n, s):
        grid = self.forward(i, entry, n)
        if grid is None:
            return {"status": "pending"}
        if s not in grid:
            return {"status": "missing" if s in self.before(i) else "ineligible"}
        low = min(self.closed[s][entry : entry + n]) / self.opend[s][entry] - 1
        return {"status": "ok", "low": low, **grid[s]}

    def leaders(self, i):
        if i + 6 >= len(self.days):
            return None
        by = defaultdict(list)
        for s in self.before(i):
            if self.members[i][s]:
                by[self.members[i][s]].append(s)
        groups = {k: v for k, v in by.items() if len(v) >= 4}
        if len(groups) < 10:
            return {}
        seq = []
        for j in range(i, i + 7):

            def ret(s, j=j):
                return self.closed[s][j] / self.closed[s][j - 20] - 1

            values = {
                k: fmean(ret(s) for s in v)
                for k, v in groups.items()
                if all(self.closed[s][j] for s in v)
            }
            if len(values) < 10:
                return {}
            seq.append(
                {k: r <= len(values) // 5 and values[k] > ret("SPY") for k, r in ranks(values).items()}
            )
        return {k: field_grade([day.get(k) for day in seq]) for k in groups}


def field_grade(flags):
    if flags[0]:
        return "existing"
    for j in range(1, 6):
        if flags[j] is None:
            return "missing"
        if flags[j]:
            if flags[j + 1] is None:
                return "missing"
            return "confirmed" if flags[j + 1] else "temporary"
    return "miss"


def window(grades):
    if any(x.get("hit") for x in grades):
        return "hit"
    if any(x["status"] != "ok" for x in grades):
        return "unknown"
    return "miss" if grades else "empty"


def paired(a, b):
    if "unknown" in (a, b):
        return "unknown"
    if (a == "hit") == (b == "hit"):
        return "both" if a == "hit" else "neither"
    return "left" if a == "hit" else "right"


def compare(paths, output):
    plans = [verify(p) for p in paths]
    if len({condition(x) for x in plans}) != 1:
        raise ValueError("different inputs, schedule or track")
    if len({x.get("experts") for x in plans if x.get("experts")}) > 1:
        raise ValueError("different expert snapshots")
    plan = plans[0]
    for key, path in [("prices", HISTORY), ("outcomes", RESULTS), ("regimes", REGIMES)]:
        if plan[key] is not None and sha(path) != plan[key]:
            raise ValueError("changed " + key)
    regimes = json.loads(REGIMES.read_text()) if plan["regimes"] else {}
    tape = Tape()
    result = {
        "condition": condition(plan),
        "scorer": sha(Path(__file__)),
        "runs": {p.name: sha(p / "sealed.json") for p in paths},
        "usage": defaultdict(Counter),
        "expert_arms": [
            f"{p.name}/{k}"
            for p, meta in zip(paths, plans)
            for k, v in meta["plan"]["arms"].items()
            if v.get("experts") is True
        ],
        "groups": {},
    }
    seen = defaultdict(set)
    output.mkdir(parents=True, exist_ok=True)
    with ExitStack() as stack:
        records = [map(json.loads, stack.enter_context((p / "decisions.jsonl").open())) for p in paths]
        out = stack.enter_context((output / "grades.jsonl").open("w"))
        for rows in zip(*records, strict=True):
            step = rows[0]["step"]
            i, entry = tape.indices(step)
            regime = regimes.get(step["price_day"], "unknown")
            groups = ["all"] + (["bull"] if regime in ("bull", "heat") else [])
            leaders = tape.leaders(i)
            entries = {}
            for p, rec, plan in zip(paths, rows, plans, strict=True):
                if rec["step"] != step or rec["arms"].keys() != plan["plan"]["arms"].keys():
                    raise ValueError("unpaired step")
                for key, raw in rec["arms"].items():
                    k = key if len(paths) == 1 else p.name + "/" + key
                    ans = raw["answer"]
                    picks = [x["symbol"] for x in ans.get("picks", [])]
                    fields = {
                        x["field"]: leaders.get(x["field"], "missing")
                        if leaders is not None
                        else "pending"
                        for x in ans.get("fields", [])
                    }
                    usage = result["usage"][k]
                    usage.update(steps=1, calls=raw["calls"], elapsed_ms=raw["elapsed_ms"])
                    tokens = ans.get("usage", {}).get("tokens")
                    if type(tokens) is int and tokens >= 0:
                        usage.update(tokens=tokens)
                    else:
                        usage.update(unmetered=1)
                    entries[k] = {
                        "fields": fields,
                        "symbols": picks,
                        "fresh": [s not in seen[k] for s in picks],
                        "grades": {},
                    }
                    seen[k].update(picks)
            for n in PERIODS:
                pending = entry + n > len(tape.days)
                for k, x in entries.items():
                    x["grades"][n] = [tape.grade(i, entry, n, s) for s in x["symbols"]]
                for g in groups:
                    section = result["groups"].setdefault(
                        g,
                        {
                            "windows": defaultdict(Counter),
                            "pairs": defaultdict(Counter),
                            "fields": defaultdict(Counter),
                        },
                    )
                    for cap in (3, 10):
                        states = {}
                        for k, x in entries.items():
                            if n == 5 and cap == 3:
                                section["fields"][k].update(x["fields"].values())
                            stats = section["windows"][f"{k}|{cap}|{n}"]
                            if pending:
                                stats.update(pending=1)
                                continue
                            subset = x["grades"][n][:cap]
                            states[k] = window(subset)
                            stats.update([states[k]])
                            stats.update(mature=1, picks=len(subset))
                            for grade, new in zip(subset, x["fresh"]):
                                stats.update([grade["status"]])
                                if grade["status"] != "ok":
                                    continue
                                stats.update(
                                    winners=int(grade["hit"]),
                                    fresh=int(new),
                                    new_winners=int(new and grade["hit"]),
                                    excess=grade["excess"],
                                    already=int(grade["already"]),
                                )
                                stats["worst_close"] = min(stats.get("worst_close", 1e9), grade["low"])
                        for a, b in combinations(sorted(states), 2):
                            section["pairs"][f"{a}|{b}|{cap}|{n}"].update([paired(states[a], states[b])])
            print(
                encode(
                    {
                        "step": step,
                        "market": regime,
                        "entry": tape.days[entry] if entry < len(tape.days) else None,
                        "arms": entries,
                    }
                ),
                file=out,
            )
    for section in result["groups"].values():
        for counts in section["windows"].values():
            if counts["ok"]:
                counts["mean_excess"] = counts.pop("excess") / counts["ok"]
    (output / "scores.json").write_text(json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True))
    (output / "report.md").write_text(report(result))
    print(output / "report.md")
    return result


def report(result):
    lines = [
        "# 선제 발굴 비교",
        "",
        "판정 가능한 시점은 적중, 미적중, 후보 없음의 합이다. 결과 미확정과 시세 부족은 별도 집계한다. 초과 수익은 평가 가능한 후보별 SPY 대비 평균이며 매매 손익과 다르다.",
        "",
    ]
    if result["expert_arms"]:
        lines += ["전문가 자료를 허용한 전략은 " + ", ".join(result["expert_arms"]) + "이다.", ""]
    for g, section in result["groups"].items():
        lines += [
            "## " + ("상승·과열" if g == "bull" else "전체"),
            "",
            "|전략|상위|거래일|적중 시점|판정 가능|빈 응답|판정 불명|미확정|적중 종목 / 평가 종목|초과 수익|",
            "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
        ]
        for key, c in sorted(
            section["windows"].items(),
            key=lambda it: (int(it[0].split("|")[1]), int(it[0].split("|")[2]), it[0]),
        ):
            mean = f"{c['mean_excess'] * 100:+.2f}%p" if c["ok"] else "—"
            lines.append(
                f"|{key}|{c['hit']}|{c['mature'] - c['unknown']}|{c['empty']}|{c['unknown']}|{c['pending']}|{c['winners']} / {c['ok']}|{mean}|"
            )
        lines += [
            "",
            "### 같은 시점의 21거래일 결과",
            "",
            "|왼쪽|오른쪽|상위|왼쪽만 적중|오른쪽만 적중|둘 다 적중|둘 다 미적중|판정 불명|",
            "|---|---|---:|---:|---:|---:|---:|---:|",
        ]
        for key, c in sorted(section["pairs"].items()):
            if key.endswith("|21"):
                lines.append(
                    f"|{key[:-3]}|{c['left']}|{c['right']}|{c['both']}|{c['neither']}|{c['unknown']}|"
                )
        lines += [
            "",
            "### 세부 업종별 5거래일 내 첫 진입",
            "",
            "|전략|이틀 유지|하루만|기존 주도|미진입|자료 부족|기간 부족|",
            "|---|---:|---:|---:|---:|---:|---:|",
        ]
        for k, c in section["fields"].items():
            lines.append(
                f"|{k}|{c['confirmed']}|{c['temporary']}|{c['existing']}|{c['miss']}|{c['missing']}|{c['pending']}|"
            )
        lines += [""]
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("runs", nargs="+")
    args = parser.parse_args()
    os.chdir(HOME)
    os.umask(0o077)
    if len(set(args.runs)) != len(args.runs) or not all(
        x.replace("-", "").replace("_", "").isalnum() for x in args.runs
    ):
        parser.error("unique run identifiers required")
    paths = [RUNS / x for x in args.runs]
    output = paths[0] if len(paths) == 1 else RUNS / ("comparison-" + digest(args.runs)[:12])
    compare(paths, output)


if __name__ == "__main__":
    main()
