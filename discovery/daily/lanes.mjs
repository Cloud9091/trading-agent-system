import { ask, prompt } from "./ask.mjs";
import { board, clean, controls, facts, ticker, universe } from "./market.mjs";
import { explored, told } from "./shape.mjs";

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

// Register every company, chosen or not, with its numbers at this moment.
export async function register(db, round, cut, answers, io = {}) {
  if (db.get("SELECT 1 FROM leads WHERE round=?", round)) return leads(db, round);
  const rows = Object.entries(answers)
    .flatMap(([lane, a]) => (a?.ideas ?? []).map((body) => ({ lane, body, symbol: clean(body.symbol) })))
    .filter((r) => ticker(r.symbol));
  const names = [...new Set(rows.map((r) => r.symbol))];
  const numbers = await (io.facts ?? facts)(names, cut).catch(() => ({}));
  const list =
    JSON.parse(db.get("SELECT body FROM universe ORDER BY day DESC LIMIT 1")?.body ?? "{}").rows ?? [];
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
