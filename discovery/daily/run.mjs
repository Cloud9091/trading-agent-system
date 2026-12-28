import { brief } from "./brief.mjs";
import { open } from "./db.mjs";
import { explore, leads, register, snapshot, tell } from "./lanes.mjs";
import { usage, write } from "./page.mjs";

process.umask(0o077);
const [command, value, ...rest] = process.argv.slice(2);
const db = open();
const log = (...x) => console.log(new Date().toISOString().slice(11, 19), ...x);

// `day` starts a round now. `day <round>` continues an interrupted one from what was saved.
async function day(round = new Date().toISOString()) {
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
  const [, explored, told] = await Promise.all([
    step("명부", snapshot(db, cut)),
    step("백지 탐색", explore(db, round, cut)),
    step("이야기 갈래", tell(db, round, cut)),
  ]);
  if (!explored && !told) throw Error("both lanes failed");
  const rows = await register(db, round, cut, { explore: explored, story: told });
  log("후보", rows.filter((r) => r.body.role === "candidate").length);
  const context = {
    changes: explored?.changes.map(({ what, before, next }) => ({ what, before, next })) ?? [],
    stories:
      told?.stories.map(({ title, belief, stage, change, bottlenecks }) => ({
        title,
        belief,
        stage,
        change,
        bottlenecks,
      })) ?? [],
  };
  const result = await brief(db, round, cut, rows, context);
  log("브리핑", result.briefs.map((b) => b.symbol).join(" ") || "0건", ...gaps, ...result.gaps);
  log(write(db, round, gaps));
}

try {
  if (command === "day") await day(value);
  else if (command === "page") log(write(db, value ?? db.get("SELECT MAX(round) r FROM briefs").r));
  else if (command === "usage") console.table(usage(db, value ?? db.get("SELECT MAX(round) r FROM calls").r));
  else if (command === "react" && ["interested", "known", "unconvinced"].includes(rest[0])) {
    const { r } = db.get("SELECT MAX(round) r FROM briefs");
    if (!leads(db, r).some((x) => x.symbol === value)) throw Error("not in the latest round");
    db.run("INSERT INTO reactions VALUES(?,?,?,?)", r, value, new Date().toISOString(), rest[0]);
  } else
    throw Error(
      "run.mjs day [round] | page [round] | usage [round] | react SYMBOL interested|known|unconvinced",
    );
} finally {
  db.close();
}
