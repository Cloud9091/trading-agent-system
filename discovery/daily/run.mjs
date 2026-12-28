import { brief } from "./brief.mjs";
import { open } from "./db.mjs";
import { again, explore, leads, observe, register, snapshot, standing, tell, trace } from "./lanes.mjs";
import { gain, usage, write } from "./page.mjs";

process.umask(0o077);
const [command, value, ...rest] = process.argv.slice(2);
const db = open();
const log = (...x) => console.log(new Date().toISOString().slice(11, 19), ...x);

// `day` starts a round now. `day <round>` continues an interrupted one from what was saved.
// `trial` also asks the blank question a second time and writes the briefing without the market lane.
async function day(round = new Date().toISOString(), trial = false) {
  const cut = round;
  if (Number.isNaN(Date.parse(cut)) || Date.parse(cut) > Date.now()) throw Error("invalid round");
  log("round", round);
  const gaps = [];
  const step = (name, work) =>
    work.then(
      (x) => {
        log(name, "ok");
        return x;
      },
      (e) => {
        log(name, "failed", e.message);
        gaps.push(`${name} 실패`);
        return null;
      },
    );
  const listed = step("명부", snapshot(db, cut));
  const watched = listed.then(() => step("시장 관측", observe(db, round, cut)));
  watched.then((seen) => {
    if (!seen) return;
    const { asked, priced, forecasts: f, clues } = seen;
    log("단서", `무리 ${clues.groups.length} 개별 ${clues.alone.length} 괴리 ${clues.apart.length}`);
    if (priced < asked * 0.9) gaps.push(`시세 ${asked}곳 중 ${priced}곳만 확인`);
    if (f.got < f.asked * 0.7) gaps.push(`이익 전망 ${f.asked}곳 중 ${f.got}곳만 확인`);
  });
  const [explored, told, traced, repeated] = await Promise.all([
    step("백지 탐색", explore(db, round, cut)),
    step("이야기 갈래", tell(db, round, cut)),
    watched.then((seen) => seen && step("시장 역추적", trace(db, round, cut))),
    trial ? step("백지 탐색 한 번 더", again(db, round, cut)) : null,
  ]);
  if (!explored && !told && !traced) throw Error("every lane failed");
  const rows = await register(db, round, cut, {
    explore: explored,
    story: told,
    market: traced,
    again: repeated,
  });
  log("후보", new Set(rows.filter((r) => r.body.role === "candidate").map((r) => r.symbol)).size);
  const pick = (keys) => (x) => Object.fromEntries(keys.split(" ").map((k) => [k, x[k]]));
  const context = {
    changes: (explored?.changes ?? []).map(pick("what before next evidence")),
    stories: standing(db, round, told?.unchanged).map(
      pick("title belief stage change bottlenecks today why evidence"),
    ),
    ...(traced && {
      moves: traced.causes.map(pick("clues kind what spreads next evidence")),
    }),
  };
  const result = await brief(db, round, cut, rows, context, { trial });
  const named = (b) => b?.briefs.map((x) => x.symbol).join(" ") || "0건";
  log("브리핑", named(result), ...(trial ? ["| 시장 역추적 없이", named(result.base)] : []));
  log(...gaps, ...result.gaps, write(db, round, gaps));
}

try {
  if (command === "day" || command === "trial") await day(value, command === "trial");
  else if (command === "page") log(write(db, value ?? db.get("SELECT MAX(round) r FROM briefs").r));
  else if (command === "usage") console.table(usage(db, value ?? db.get("SELECT MAX(round) r FROM calls").r));
  else if (command === "gain") console.table(gain(db, value));
  else if (command === "react" && ["interested", "known", "unconvinced"].includes(rest[0])) {
    const { r } = db.get("SELECT MAX(round) r FROM briefs");
    if (!leads(db, r).some((x) => x.symbol === value)) throw Error("not in the latest round");
    db.run("INSERT INTO reactions VALUES(?,?,?,?)", r, value, new Date().toISOString(), rest[0]);
  } else
    throw Error(
      "run.mjs day|trial [round] | page [round] | usage [round] | gain [round] | react SYMBOL interested|known|unconvinced",
    );
} finally {
  db.close();
}
