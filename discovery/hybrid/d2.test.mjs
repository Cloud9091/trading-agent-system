import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { opportunities } from "./dashboard/opportunities.mjs";
import { init } from "./experts/db.mjs";
import { register } from "./experts/follow.mjs";
import { enrich, scanContext, selectCompanies } from "./market/discovery.mjs";
import { followers, relative } from "./market/followers.mjs";
import { questions } from "./market/questions.mjs";
import { selectLeads } from "./market/signals.mjs";
import { filterNews } from "./market/view.mjs";
import { asOf, importLegacy, registerCase, rememberFact } from "./memory/cases.mjs";
import { commit, delivered, releaseFor } from "./memory/delivery.mjs";
import { journal } from "./memory/journal.mjs";
import { profile } from "./strategies/index.mjs";
import { swing } from "./strategies/swing.mjs";

const cut = "2026-01-04T12:00:00.000Z",
  later = "2026-01-05T13:00:00.000Z";
function dbFor(t) {
  const db = journal(":memory:");
  t.after(() => db.close());
  return db;
}
const event = {
  headline: "chip",
  fact: "first adoption",
  url: "https://example.org/news",
  symbols: [],
  date: "2026-01-03",
  eventKey: "new",
};
const view = { news: [event], calendar: [], id: "v", cut, recorded: cut, receipt: { experiment: "test" } };
const fixed = {
  view: "v",
  cut,
  received: cut,
  questions: [],
  gaps: [],
  findings: [],
  excluded: [],
  cases: [],
};
const make = (symbol, extras = {}) => ({
  symbol,
  leader: "XYZ",
  route: "follower",
  sourceUrl: event.url,
  origin: "new",
  theme: "services",
  customer: "end user",
  product: "meter",
  change: "paid launch",
  chain: "buyer and adoption",
  remaining: "second order",
  next: "certification",
  due: "2026-02-02",
  invalid: "delay",
  advantage: "test",
  attention: "early",
  business: "trial",
  counter: "substitute",
  fragility: "loss",
  prior: "",
  renewed: false,
  rotation: "first order",
  growth: "margin",
  progress: "trial",
  shortState: "conditional",
  longState: "conditional",
  price: { 5: { spy: 0 }, 21: { spy: -2, group: -4 }, 63: {}, around: {} },
  evidence: [
    {
      day: "2026-01-02",
      url: "https://example.org/facts",
      quote: "verified quote in this article",
      fact: "buyer confirmed",
      proof: { status: "match" },
    },
  ],
  ...extras,
});
const buy = (db, rows, v = view) =>
  commit(db, v, { ...fixed, cases: rows, view: v.id }, profile(), v.recorded);
test("D0 provider manifest combines optional strategies, freezes inputs, preserves surviving arm", () => {
  const p = profile(
    { strategies: ["fail", "swing"], routes: ["event"] },
    {
      fail: (x) => {
        x.cases.push(0);
      },
      swing,
    },
  );
  assert.equal(p.plan.order.at(-1), "combine");
  const d = p.decide({ cases: [make("AAA")], cut });
  assert.deepEqual(d.top, []);
  assert.deepEqual(d.failures, ["fail"]);
  assert.throws(() => profile({ strategies: ["a/b"] }));
  assert.throws(() => profile({ strategies: ["swing", "swing"] }));
  assert.equal(profile().plan.optional.expertReview, false);
});
test("D1 v4 with and without optional expert tables migrates once without invented delivery", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "d1-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const experts of [true, false]) {
    const path = join(dir, String(experts));
    const old = new DatabaseSync(path);
    for (let i = 1; i <= 4; i++)
      old.exec(readFileSync(new URL("./memory/00" + i + ".sql", import.meta.url), "utf8"));
    const p = {
      id: "a",
      symbol: "AAA",
      product: "p",
      issuer: "i",
      event,
      rotation: "first",
      growth: "later",
    };
    old.prepare("INSERT INTO paths VALUES(?,?,?,?,?,?)").run("a", "AAA", "i", "p", cut, JSON.stringify(p));
    old
      .prepare("INSERT INTO revisions(path,job,recorded,snapshot) VALUES(?,?,?,?)")
      .run("a", "seed", cut, "{}");
    if (experts) {
      old.exec("CREATE TABLE expert_cases(id TEXT PRIMARY KEY,created TEXT,body TEXT)");
      old
        .prepare("INSERT INTO expert_cases VALUES(?,?,?)")
        .run("old", cut, JSON.stringify({ kind: "combined", sector: "s", symbols: ["BBB"] }));
    }
    old.close();
    const migrated = journal(path);
    migrated.close();
    const d = journal(path);
    assert.equal(importLegacy(d), 0);
    assert.equal(asOf(d, "watch", cut).length, 2);
    assert.equal(asOf(d, "private/combined", cut).length, experts ? 2 : 0);
    assert.equal(d.all("SELECT * FROM deliveries").length, 0);
    assert.equal(d.get("select count(*) n from revisions").n, 1);
    assert.deepEqual(d.all("PRAGMA foreign_key_check"), []);
    d.close();
  }
});
test("D1 revised catalyst, reordered symbols, legacy basket and private boundary", (t) => {
  const d = dbFor(t);
  init(d);
  function round(n, symbols, catalyst, issued) {
    register(d, {
      id: String(n),
      cut: issued,
      issued,
      input: {},
      answer: { paths: [{ sector: "A", path: "fixed", symbols, catalyst }] },
    });
  }
  round(1, ["AAA", "BBB"], "one", cut);
  round(2, ["BBB", "AAA"], "two", later);
  round(3, ["AAA", "BBB"], "two", later);
  assert.equal(d.all("SELECT * FROM expert_cases").length, 1);
  assert.equal(d.all("SELECT * FROM case_versions").length, 8);
  assert.equal(asOf(d, "private/combined", cut)[0].body.next, "one");
  assert.equal(asOf(d, "private/combined", later)[0].body.next, "two");
  assert.deepEqual(asOf(d, "I", later), []);
});
test("D1 changed source is linked, observation time fixed, counters stay separate", (t) => {
  const d = dbFor(t);
  const old = rememberFact(d, "I", "url", { value: 1 }, cut);
  const correction = rememberFact(d, "I", "url", { value: 2 }, later);
  assert.equal(d.get("select prior from fact_versions where id=?", correction).prior, old);
  assert.equal(rememberFact(d, "I", "url", { value: 2 }, later), correction);
  const a = {
    origin: "new",
    symbol: "AAA",
    product: "test",
    rotation: { state: "valid" },
    growth: { state: "valid" },
  };
  const x = registerCase(d, "I", a, cut);
  registerCase(d, "I", { ...a, rotation: { state: "weak" } }, later);
  assert.equal(d.all("select * from case_versions").length, 3);
  assert.equal(asOf(d, "I", cut).find((v) => v.horizon === "rotation").body.state, "valid");
  assert.throws(() => registerCase(d, "I", a, cut), /late/);
  const b = registerCase(d, "I", { ...a, origin: "new-client", prior: x.link, renewed: true }, later);
  assert.equal(d.get("SELECT parent FROM cycles WHERE id=?", b.cycle).parent, x.cycle);
});
test("D1 separate internal and visible starts, failed and repeated delivery, individual maturities", (t) => {
  const d = dbFor(t),
    r = buy(d, [make("AAA"), make("BBB")]);
  assert.equal(r.top.length, 1);
  assert.equal(r.ranked.length, 2);
  assert.equal(d.all("select * from observations").length, 10);
  delivered(d, r, "", "failed", cut);
  delivered(d, r, "body", "ok", later);
  delivered(d, r, "body", "ok", later);
  assert.equal(d.all("select * from observations").length, 15);
  assert.equal(d.get("select start from observations where basis='local'").start, later);
  assert.equal(buy(d, [make("BBB")]).id, r.id);
  assert.equal(d.get("select count(*) n from decisions").n, 1);
});
test("D1 hypothesis updates preserve growth and show previous top deterioration", (t) => {
  const db = dbFor(t),
    prev = buy(db, [make("AAA")]);
  const r = buy(db, [make("AAA", { shortState: "weak", prior: prev.top[0].link })], {
    ...view,
    id: "w",
    prior: "v",
    recorded: later,
  });
  assert.equal(r.alerts.length, 1);
  assert.equal(r.top.length, 0);
  assert.equal(db.get("select count(*) n from case_versions").n, 3);
  assert.equal(releaseFor(db, "v").top[0].symbol, "AAA");
});
test("D1 reject time travel, rollback partial writes, empty round survives", (t) => {
  const db = dbFor(t);
  assert.throws(() => commit(db, view, { ...fixed, received: later }, profile(), cut), /cutoff/);
  assert.throws(() => buy(db, [make("ZZZ", { sourceUrl: "missing" })]));
  assert.equal(db.get("SELECT count(*) n FROM input_sets").n, 0);
  const r = buy(db, []);
  assert.equal(r.top.length, 0);
  assert.match(opportunities(r), /선정한 기업이 없습니다/);
});
test("D2 news display limit does not truncate company analysis, post-cut claims removed", async () => {
  const news = Array.from({ length: 8 }, (_, i) => ({ ...event, url: event.url + i }));
  assert.equal(filterNews(news, cut).length, 6);
  const x = make("AAA", { sourceUrl: news[7].url });
  delete x.origin;
  delete x.price;
  delete x.evidence[0].proof;
  x.evidence.push({ ...x.evidence[0], day: "2026-01-06" });
  const input = await enrich(
    { ...view, news: news.slice(0, 6) },
    { news, companies: [x], findings: [] },
    { groups: [], prices: {}, articles: [] },
    {
      prices: async () => ({}),
      verify: async () => ({ status: "match" }),
      finance: async () => ({ status: "unknown" }),
    },
  );
  assert.equal(input.cases.length, 1);
  assert.equal(input.cases[0].evidence.length, 1);
  assert.equal(input.cases[0].price[21].spy, null);
  assert.equal(selectCompanies([make("AAA", { sourceUrl: "https://x.com/user" })], view).accepted.length, 0);
});
test("D2 discovery spans leaders, turnarounds and unprofitable small caps, no sector or risk veto", (t) => {
  const d = dbFor(t);
  const r = buy(d, [
    make("TINY", { finance: { values: null }, price: { 5: { spy: null }, 21: { spy: null } } }),
    make("BIG", { price: { 5: { spy: 8 }, 21: { spy: 14 } } }),
    make("OLD", { route: "revival", origin: "return" }),
    make("NONE", { evidence: [] }),
    make("BAD", { shortState: "withdrawn" }),
  ]);
  assert.deepEqual(new Set(r.top.map((x) => x.symbol)), new Set(["TINY", "OLD"]));
  assert.ok(r.ranked.find((x) => x.symbol === "BIG").reason.includes("강한"));
  assert.equal(r.top.find((x) => x.symbol === "TINY").state, "판정 자료 부족");
});
test("D2 full ranking, deterministic ties, same event alternatives and no repeated names", (t) => {
  const names = "ABCDEFGHIJKLM".split("").map((n, i) => make(n, { origin: i < 2 ? "same" : n }));
  names.push(make("B", { product: "second", origin: "other" }));
  const l = buy(dbFor(t), names),
    r = buy(dbFor(t), names.reverse());
  assert.equal(l.ranked.length, 14);
  assert.equal(l.top.length, 3);
  assert.equal(new Set(l.top.map((x) => x.cycle)).size, 3);
  assert.equal(new Set(l.ranked.filter((x) => x.rank).map((x) => x.symbol)).size, 10);
  assert.deepEqual(l.top, r.top);
});
test("D2 follower basket excludes self, no future price or missing-data edge", () => {
  const t0 = Date.parse("2025-08-01"),
    prices = { SPY: {}, A: {}, B: {} };
  for (let i = 0; i < 75; i++) {
    const k = new Date(t0 + i * 86400000).toISOString().slice(0, 10);
    prices.SPY[k] = 100;
    prices.A[k] = 100 + i;
    prices.B[k] = 100;
  }
  prices.A["2027-01-01"] = 900;
  const g = [{ members: ["A", "B"], group: "theme", name: "tech" }];
  const a = relative(prices, cut, "A", "B", ["A", "B"]);
  assert.equal(a[21].valid, 1);
  assert.equal(a[21].group, a[21].ret);
  assert.equal(a.end, "2025-10-14");
  assert.equal(followers(prices, cut, g)[0].follower, "B");
  assert.equal(relative(prices, cut, "C", "A")[21].ret, null);
});
test("D2 uncategorized leads remain separate, reprints merge, input cannot include private memory", (t) => {
  const item = { incident: {}, topic: "기타", source: "feed" };
  assert.equal(
    selectLeads([
      { ...item, title: "Launch alpha" },
      { ...item, title: "New factory project" },
    ]).length,
    2,
  );
  const q = { title: "Firm wins contract from agency to supply new factory", symbols: ["ABC"] };
  const input = { prices: {}, groups: [], routes: [], articles: [], meta: { received: cut } };
  assert.equal(questions([q, { ...q, symbols: ["DEF"] }], input, cut).queue.length, 1);
  const d = dbFor(t);
  registerCase(
    d,
    "private/test",
    { origin: "news", symbol: "HID", product: "secret", growth: { state: "watch" } },
    cut,
  );
  assert.equal(JSON.stringify(scanContext(d, input, cut, profile().plan)).includes("secret"), false);
});

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { orderQuestions, turn } from "./market/questions.mjs";
import { activeSignals, storeSignals } from "./market/signals.mjs";

test("D0 offline process refuses external network and Pages, regardless of credentials", () => {
  const script = `import {publishPages} from './discovery/hybrid/dashboard/pages.mjs';
 import {root} from './discovery/hybrid/store.mjs';
 import {configPath} from './discovery/hybrid/experts/db.mjs';
 import {radarURL} from './discovery/hybrid/runtime/paths.mjs';
 import assert from 'node:assert/strict';
 assert.throws(()=>fetch('https://invalid.example'),/offline replay/);
 await assert.rejects(publishPages(null,null,{}),/disabled/);
 for(const u of [root,configPath,radarURL])assert(u.pathname.includes('/evaluation/d2/'));
 `;
  const c = spawnSync(
    process.execPath,
    [
      "--experimental-strip-types",
      "--import",
      "./discovery/hybrid/runtime/isolated.mjs",
      "--input-type=module",
      "-e",
      script,
    ],
    {
      cwd: fileURLToPath(new URL("../../", import.meta.url)),
      env: { DISCOVERY_LAB: "replay", HOME: tmpdir() },
      encoding: "utf8",
    },
  );
  assert.equal(c.status, 0, c.stderr);
});
test("D2 multiple event lanes, weakened and expired companies, no arbitrary exposure count", (t) => {
  const d = dbFor(t);
  const a = make("XYZ", { route: "event", origin: "adoption" }),
    b = make("XYZ", { route: "revival", origin: "other" });
  const r = buy(d, [a, b]);
  assert.equal(r.top.length, 1);
  const previous = r.top[0];
  const v = {
    ...view,
    prior: "v",
    id: "later",
    cut: "2026-06-15T10:00:00.000Z",
    recorded: "2026-06-15T11:00:00.000Z",
  };
  const updated = commit(
    d,
    v,
    {
      ...fixed,
      view: v.id,
      cut: v.cut,
      received: v.recorded,
      cases: [{ ...previous, prior: previous.link, renewed: true }],
    },
    profile(),
    v.recorded,
  );
  assert.equal(updated.ranked[0].shortState, "expired");
  assert.equal(updated.ranked[0].longState, "conditional");
  assert.equal(updated.top.length, 0);
});
test("D2 already stored signals link a later path without rewriting source", (t) => {
  const db = dbFor(t);
  storeSignals(
    db,
    [
      {
        source: "feed",
        title: "ABC launches new meter",
        articleId: "test",
        url: event.url,
        time: cut,
        available: cut,
        symbols: ["ABC"],
      },
    ],
    cut,
  );
  const before = db.get("select body from signals").body;
  db.run("insert into paths values(?,?,?,?,?,?)", "new", "ABC", "id", "meter", later, "{}");
  assert.equal(activeSignals(db)[0].links[0].path, "new");
  assert.equal(db.get("select body from signals").body, before);
});
test("D2 short reversal changes the research queue only, stale or missing series are not laggards", () => {
  const a = { clues: [{ relative21: null, relative5: 12 }] },
    b = { clues: [{ relative21: -3, relative5: 1 }] };
  assert.equal(turn(a.clues[0]), false);
  assert.equal(orderQuestions([a, b])[0], b);
  assert.equal(swing({ cut, cases: [] }).top.length, 0);
});
