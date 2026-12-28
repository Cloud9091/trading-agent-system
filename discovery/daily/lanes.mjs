import { ask, prompt } from "./ask.mjs";
import {
  board,
  clean,
  closes,
  controls,
  facts,
  names,
  returns,
  series,
  ticker,
  traded,
  trends,
  universe,
} from "./market.mjs";
import { apart, moves } from "./moves.mjs";
import { explored, told, traced } from "./shape.mjs";

const social =
  /(^|\.)(x|twitter|threads|reddit|facebook|instagram|tiktok|youtube|stocktwits|substack|medium|tumblr|telegram|t|discord|quora|blogspot|wordpress)\.(com|net|me|org)$|(^|\.)(youtu\.be|blog\.naver\.com|cafe\.naver\.com|tistory\.com|seekingalpha\.com)$/;
export const allowed = (url) => {
  if (!URL.canParse(url)) return false;
  const u = new URL(url);
  return u.protocol === "https:" && !social.test(u.hostname);
};

// Lane 1 receives the clock and the question. Nothing the system already believes is passed in.
export const exploreText = (cut) =>
  prompt("explore", { common: prompt("common", { cut }), idea: prompt("idea") });
export const explore = (db, round, cut, options) =>
  ask(db, round, "explore", exploreText(cut), explored, options);

// The same blank question asked once more. It shows what a second look finds without market data.
export const again = (db, round, cut, options) =>
  ask(db, round, "again", exploreText(cut), explored, options);

// The current map is the newest version of each story that is still alive before this round.
export const map = (db, round) =>
  db
    .all(
      "SELECT s.* FROM stories s WHERE s.round<? AND s.round=(SELECT MAX(round) FROM stories WHERE key=s.key AND round<?) ORDER BY s.key",
      round,
      round,
    )
    .filter((s) => s.status !== "dormant")
    .map((s) => ({ ...JSON.parse(s.body), since: s.round }));

// What stands today: this round's revisions plus the stories it left as they were.
export function standing(db, round, unchanged = []) {
  const why = new Map(unchanged.map((u) => [u.key, u.why]));
  const today = db.all("SELECT * FROM stories WHERE round=? ORDER BY key", round).map((s) => ({
    ...JSON.parse(s.body),
    today: s.status,
  }));
  const kept = map(db, round)
    .filter((s) => !today.some((t) => t.key === s.key))
    .map((s) => ({ ...s, today: "unchanged", why: why.get(s.key) ?? "" }));
  return [...today, ...kept];
}

export async function ledger(db, round, cut, price = facts) {
  const rows = db.all(
    "SELECT * FROM leads WHERE lane='story' AND round<? AND json_extract(body,'$.role')='candidate' ORDER BY id",
    round,
  );
  const first = new Map();
  for (const r of rows) {
    const b = JSON.parse(r.body);
    const k = `${r.symbol}/${b.horizon}`;
    first.set(k, {
      ...(first.get(k) ?? { at: r.at, start: JSON.parse(r.facts)?.close ?? null }),
      body: b,
      symbol: r.symbol,
    });
  }
  const now = await price(
    [...first.values()].map((x) => x.symbol),
    cut,
  ).catch(() => ({}));
  return [...first.values()].map(({ symbol, at, start, body }) => ({
    symbol,
    firstSeen: at,
    link: body.link,
    product: body.product,
    horizon: body.horizon,
    shift: body.shift,
    invalid: body.invalid,
    priceThen: start,
    priceNow: now[symbol]?.close ?? null,
    changePct: start && now[symbol] ? Number((100 * (now[symbol].close / start - 1)).toFixed(1)) : null,
    d5VsSpy: now[symbol]?.d5VsSpy ?? null,
    turnoverRatio: now[symbol]?.turnoverRatio ?? null,
  }));
}

export async function tell(db, round, cut, options = {}) {
  const before = map(db, round);
  const text = prompt("story", {
    common: prompt("common", { cut }),
    idea: prompt("idea"),
    board: await (options.board ?? board)(cut).catch(() => []),
    map: before.length ? before : "비어 있음. 오늘 처음 만든다.",
    ledger: before.length ? await ledger(db, round, cut, options.price) : "없음",
  });
  const answer = await ask(db, round, "story", text, told, options);
  keepStories(db, round, before, answer);
  return answer;
}
// Every revision is a new row. A story the answer forgot stays alive and is reported.
export function keepStories(db, round, before, answer) {
  const at = new Date().toISOString();
  for (const s of answer.stories)
    db.run("INSERT OR IGNORE INTO stories VALUES(?,?,?,?,?)", s.key, round, at, s.status, JSON.stringify(s));
  const named = new Set([...answer.stories, ...answer.unchanged].map((s) => s.key));
  return before.filter((s) => !named.has(s.key)).map((s) => s.key);
}

const universeRows = (db) =>
  JSON.parse(db.get("SELECT body FROM universe ORDER BY day DESC LIMIT 1")?.body ?? "{}").rows ?? [];

// Lane 3, first half: code reads the whole market once and keeps what it saw.
export async function observe(db, round, cut, io = {}) {
  const saved = db.get("SELECT body FROM observations WHERE round=?", round);
  if (saved) return JSON.parse(saved.body);
  const get = { closes, series, trends, names, rows: universeRows(db), ...io };
  const list = get.rows.filter((r) => r.p >= 1 && r.p * (r.v ?? 0) >= 2e6);
  if (!list.length) throw Error("listing missing");
  const spy = (await get.series(["SPY"], cut)).SPY ?? [];
  const all = await get.closes(
    list.map((r) => r.s),
    cut,
  );
  const seen = moves(all, spy);
  const d63 = Object.fromEntries([...seen.by.keys()].map((s) => [s, returns(all[s]).d63]));
  // A move of the whole market's mood ties hundreds together. It is noted, not investigated.
  const groups = seen.groups
    .filter((g) => g.length <= 60)
    .slice(0, 12)
    .map((members) => {
      const quiet = members.filter((s) => seen.by.get(s).z10 < 0.25).slice(0, 5);
      return { members, quiet, moved: members.filter((s) => !quiet.includes(s)).slice(0, 10) };
    });
  const fallen = list.filter((r) => r.eps > 0 && r.p * r.v >= 1e7 && d63[r.s] <= -10).map((r) => r.s);
  const trend = await get.trends(fallen);
  const gap = apart(trend, d63);

  // Trading is read only where it matters, and against a sample, because a holiday thins every company.
  const past = earlier(db, round);
  const loud = seen.loud.filter((s) => list.find((r) => r.s === s).p * list.find((r) => r.s === s).v >= 5e6);
  const sample = list.filter((_, i) => i % Math.ceil(list.length / 80) === 0).map((r) => r.s);
  const named = [...groups.flatMap((g) => [...g.moved, ...g.quiet]), ...loud, ...gap.map((x) => x.symbol)];
  const full = await get.series(
    [...named, ...sample, ...past.keys()].filter((s) => seen.by.has(s)),
    cut,
  );
  const trade = Object.fromEntries(Object.entries(full).map(([s, bars]) => [s, traded(bars)]));
  const typical = (k) => {
    const xs = sample.flatMap((s) => (trade[s] ? [trade[s][k]] : [])).sort((a, b) => a - b);
    return xs[xs.length >> 1] || 1;
  };
  const usual = { five: typical("five"), ten: typical("ten") };
  const busy = (s, k) => (trade[s] ? Number((trade[s][k] / usual[k]).toFixed(1)) : null);
  const alone = loud.filter((s) => trade[s]?.usual >= 5e6 && busy(s, "five") >= 1.5).slice(0, 10);

  const label = await get.names([
    ...new Set([...groups.flatMap((g) => [...g.moved, ...g.quiet]), ...alone, ...gap.map((x) => x.symbol)]),
  ]);
  const line = (s) => {
    const { d5, d21, d63, d63VsSpy, fromHigh } = returns(full[s] ?? all[s], spy);
    const z = Number(seen.by.get(s).z5.toFixed(1));
    return { symbol: s, name: label[s] ?? null, d5, d21, d63, d63VsSpy, fromHigh, z, trade: busy(s, "five") };
  };
  const old = db
    .all("SELECT body FROM observations WHERE round<? ORDER BY round DESC LIMIT 15", round)
    .map((o) => JSON.parse(o.body));
  const since = (members) =>
    old.findLast((o) =>
      o.clues.groups.some((g) => members.filter((s) => g.all.includes(s)).length >= members.length / 2),
    )?.day ?? seen.day;
  const rising = new Set(seen.groups.flat());
  const body = {
    day: seen.day,
    asked: list.length,
    priced: Object.keys(all).length,
    measured: seen.measured,
    forecasts: { asked: fallen.length, got: Object.keys(trend).length },
    broad: seen.groups.filter((g) => g.length > 60).map((g) => ({ size: g.length, some: g.slice(0, 12) })),
    clues: {
      groups: groups.map((g, i) => ({
        id: `g${i + 1}`,
        size: g.members.length,
        since: since(g.members),
        all: g.members,
        moved: g.moved.map(line),
        quiet: g.quiet.map(line),
      })),
      alone: alone.map((s, i) => ({ id: `s${i + 1}`, ...line(s) })),
      apart: gap.map((x, i) => ({ id: `e${i + 1}`, ...line(x.symbol), epsUpPct: x.epsUpPct })),
    },
    // Companies named earlier that the market has started to move since. For the reader, never for lane 3.
    awake: [...past.values()].flatMap((r) => {
      const f = seen.by.get(r.symbol),
        then = JSON.parse(r.facts);
      if (!f || !then || then.day >= seen.day) return [];
      if (!rising.has(r.symbol) && !(f.z10 >= 1 && busy(r.symbol, "ten") >= 1.3)) return [];
      const { shift, path } = JSON.parse(r.body);
      const { d5 } = returns(all[r.symbol]);
      return [
        {
          symbol: r.symbol,
          since: then.day,
          start: then.close,
          d5,
          trade: busy(r.symbol, "five"),
          shift,
          path,
        },
      ];
    }),
  };
  db.run("INSERT INTO observations VALUES(?,?,?)", round, new Date().toISOString(), JSON.stringify(body));
  return body;
}
// The first time each company was named, by any lane that feeds the briefing.
function earlier(db, round) {
  const first = new Map();
  for (const r of db.all(
    "SELECT * FROM leads WHERE lane<>'again' AND round<? AND json_extract(body,'$.role')='candidate' ORDER BY id",
    round,
  ))
    if (!first.has(r.symbol)) first.set(r.symbol, r);
  return first;
}
// Lane 3, second half: one model call asks why, and who comes next. It never sees earlier ideas.
export async function trace(db, round, cut, options = {}) {
  const { day, clues } = await observe(db, round, cut);
  const plain = { ...clues, groups: clues.groups.map(({ all, ...g }) => g) };
  const text = prompt("trace", {
    common: prompt("common", { cut }),
    idea: prompt("idea"),
    day,
    clues: plain,
  });
  return ask(db, round, "market", text, traced, options);
}

// Register every company, chosen or not, with its numbers at this moment.
export async function register(db, round, cut, answers, io = {}) {
  if (db.get("SELECT 1 FROM leads WHERE round=?", round)) return leads(db, round);
  const rows = Object.entries(answers)
    .flatMap(([lane, a]) => (a?.ideas ?? []).map((body) => ({ lane, body, symbol: clean(body.symbol) })))
    .filter((r) => ticker(r.symbol));
  const names = [...new Set(rows.map((r) => r.symbol))];
  const numbers = await (io.facts ?? facts)(names, cut).catch(() => ({}));
  const list = universeRows(db);
  const at = new Date().toISOString();
  for (const r of rows)
    db.run(
      "INSERT INTO leads(round,lane,symbol,at,body,facts,controls) VALUES(?,?,?,?,?,?,?)",
      round,
      r.lane,
      r.symbol,
      at,
      JSON.stringify(r.body),
      JSON.stringify(numbers[r.symbol] ?? null),
      JSON.stringify(controls(r.symbol, list, names)),
    );
  return leads(db, round);
}
export const leads = (db, round) =>
  db.all("SELECT * FROM leads WHERE round=? ORDER BY id", round).map((r) => ({
    ...r,
    body: JSON.parse(r.body),
    facts: JSON.parse(r.facts),
  }));

export async function snapshot(db, cut, load = universe) {
  const day = new Date(cut).toLocaleDateString("sv-SE", { timeZone: "America/New_York" });
  if (db.get("SELECT 1 FROM universe WHERE day=?", day)) return;
  const body = await load();
  if (body.rows.length < 1000) throw Error(`listing incomplete: ${body.rows.length}`);
  db.run("INSERT INTO universe VALUES(?,?,?)", day, new Date().toISOString(), JSON.stringify(body));
}
