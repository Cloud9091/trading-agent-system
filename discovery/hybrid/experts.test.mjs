import assert from "node:assert/strict";
import test from "node:test";
import { dashboard } from "./dashboard/view.mjs";
import { analyze, blocked, publicSnapshot } from "./experts/analysis.mjs";
import { privateBrief } from "./experts/brief.mjs";
import { init, latestRound, posts, put, remember, saveRound } from "./experts/db.mjs";
import { deepen, nextQuestion } from "./experts/deep.mjs";
import { judge, outcomes } from "./experts/follow.mjs";
import { dueSources } from "./experts/operation.mjs";
import { exposure, markPaper, recover, riskState } from "./experts/paper.mjs";
import { collectSources, imported, rss } from "./experts/sources.mjs";
import { headlines } from "./market/live.mjs";
import { journal } from "./memory/journal.mjs";
import { prioritize } from "./ops/plan.mjs";
import { hash } from "./store.mjs";

const t = "2026-12-22T15:10:00.000Z",
  t1 = "2026-12-23T15:10:00.000Z",
  t2 = "2026-12-24T15:10:00.000Z";
const config = { sources: ["threads:privateAuthor"] };
const source = config.sources[0];
function open() {
  const db = journal(":memory:");
  init(db);
  return db;
}
const post = { text: "HIDDENPROFIT", id: "abc", published: t };
const path = {
  event: "solar",
  sector: "GRID",
  symbols: ["GGG"],
  sources: ["E0"],
  chain: "supply",
  priority: 89,
  expertClaim: "PRIVATECLAIM",
  publicEvidence: [],
  change: "신규",
  parent: "",
};
const fake = (answer) => ({
  answer,
  receipt: { usage: { input_tokens: 100, output_tokens: 30 }, searches: 0 },
});
test("RSS, arrival, publication, revised content, withdrawal and replay", () => {
  assert.equal(
    rss(
      "<item><link>https://blog.naver.com/user/1234?ref=rss</link><pubDate>Fri, 25 Dec 2026 00:10:00 +0900</pubDate><description><![CDATA[hello]]></description></item>",
      "user",
    )[0].published,
    "2026-12-24T15:10:00.000Z",
  );
  const db = open();
  assert.equal(put(db, source, post, t1), 1);
  assert.equal(put(db, source, post, t1), 0);
  assert.equal(posts(db, t).length, 0);
  put(db, source, { ...post, text: "new" }, t2);
  assert.equal(posts(db, t1)[0].text, post.text);
  assert.ok(posts(db, t2)[0].prior);
  assert.equal(put(db, source, { ...post, published: "2030-01-01" }, t2), 0);
  put(db, source, { ...post, text: "", withdrawn: true }, t2);
  assert.ok(posts(db, t2)[0].withdrawn);
  db.close();
});
test("blind, paired, combined remain separate through the next observation; private data never reaches Pages", async () => {
  const db = open();
  put(db, source, post, t);
  const qs = [];
  const run = async (q, _s, options) => {
    assert.equal(options.web, false);
    qs.push(q);
    return fake(
      qs.length === 3
        ? { paths: [path], thesis: "PRIVATETHESIS", lesson: "LESSON" }
        : { thesis: qs.length === 1 ? "blind only" : "augmented only", ideas: [] },
    );
  };
  const result = await analyze(db, { paired: true, cut: t1, config, run });
  assert.equal(result.posts, 1);
  assert.doesNotMatch(qs[0], /HIDDEN|privateAuthor|GGG|LESSON/);
  assert.match(qs[1], /HIDDEN/);
  assert.doesNotMatch(qs[1], /blind only|privateAuthor/);
  assert.match(qs[2], /blind only/);
  assert.equal(db.get("select count(*) n from market_views").n, 0);
  assert.equal(db.get("select count(*) n from paths").n, 0);
  assert.doesNotMatch(JSON.stringify(publicSnapshot(db, t2, config)), /PRIVATE|GGG/);
  assert.equal(latestRound(db).answer.paths[0].change, "신규");
  const now = latestRound(db).issued;
  const html = dashboard(db, now, { run: null });
  assert.match(html, /PRIVATECLAIM/);
  assert.match(html, /PRIVATETHESIS/);
  assert.doesNotMatch(
    dashboard(db, now, { run: null, publicPage: true }),
    /PRIVATE|LESSON|privateAuthor|HIDDEN|전문가 글/,
  );
  assert.equal((await analyze(db, { paired: true, cut: now, config, run })).status, "새 자료 없음");
  assert.equal(qs.length, 3);
  db.charge("normal", "market", "market");
  db.close();
});
test("X quotes remain separate, private, deduplicated and limited to active accounts", async () => {
  const db = open();
  const config = { sources: ["x:watcher"] };
  const quote = {
    handle: "external",
    text: "CITED <script> @external",
    published: t,
    attachments: 1,
    media: [{ file: "photo" }],
    url: "https://x.com/external/status/12345678901",
  };
  const own = { ...post, text: "✅", transport: "x-chrome" };
  const save = (quote) => put(db, config.sources[0], { ...own, quote }, t);
  try {
    assert.equal(save(), 1);
    assert.equal(save(quote), 1);
    assert.equal(save(quote), 0);
    assert.equal(save(), 0);
    assert.equal(save({ ...quote, text: "CIT…", preview: true }), 0);
    remember(db, "ocr/photo", JSON.stringify("CHART"));
    put(db, "x:inactive", { ...own, text: "급락", quote: { ...quote, text: "INACTIVE" } }, t);
    db.run("INSERT INTO expert_health VALUES(?,?,?,?,?)", "x:inactive", t, "old", 1, t);
    const html = privateBrief(db, t, config).html;
    assert.match(html, /CITED &lt;script&gt;/);
    assert.match(html, /CHART/);
    assert.doesNotMatch(html, /INACTIVE|inactive|급락/);
    const qs = [];
    await analyze(db, {
      paired: true,
      cut: t1,
      config,
      run: async (question) => {
        qs.push(question);
        return fake(qs.length === 3 ? { paths: [] } : { ideas: [] });
      },
    });
    assert.doesNotMatch(qs[0], /CITED|CHART/);
    for (const q of qs.slice(1)) {
      assert.match(q, /동의·추천을 추정하지 않는다/);
      assert.doesNotMatch(q, /INACTIVE|external|watcher/);
      const [claim] = JSON.parse(q.split("\n").at(-1)).claims;
      assert.equal(claim.text, "✅");
      assert.equal(claim.ocr, "");
      assert.match(claim.quote.text, /CITED/);
      assert.equal(claim.quote.ocr, "CHART");
    }
    assert.doesNotMatch(dashboard(db, t1, { run: null, publicPage: true }), /CITED|CHART|external/);
  } finally {
    db.close();
  }
});
test("a re-quote, new expert-only lead, or unavailable expert does not determine the independent view", async () => {
  const db = open();
  assert.ok(blocked({ url: "https://x.com/other/status/4" }, config));
  db.run(
    "insert into pulses values(?,?)",
    t,
    JSON.stringify({ cut: t, recent: [{ title: "quoted privateAuthor" }, { title: "unrelated" }] }),
  );
  assert.deepEqual(
    publicSnapshot(db, t1, config).news.map((x) => x.title),
    ["unrelated"],
  );
  put(db, source, { ...post, restricted: true }, t);
  assert.equal(
    (await analyze(db, { paired: true, cut: t1, config, run: () => assert.fail() })).status,
    "새 자료 없음",
  );
  db.close();
});
test("a second public update revises only the linked private path, preserving old snapshots", async () => {
  const db = open();
  saveRound(
    db,
    "combined",
    t,
    { revisions: [], claims: [] },
    { answer: { paths: [{ ...path, path: "r1" }], lesson: "old question" } },
    t,
  );
  put(db, source, { ...post, text: "order canceled" }, t1);
  const run = async (q) => {
    assert.match(q, /old question/);
    return fake({ paths: [{ ...path, parent: "r1", change: "약화" }] });
  };
  await analyze(db, { config, cut: t2, run });
  assert.equal(latestRound(db).answer.paths[0].path, "r1");
  assert.equal(latestRound(db).answer.paths[0].change, "약화");
  assert.equal(latestRound(db, "combined", t1).answer.paths[0].change, "신규");
  db.close();
});
test("SEC investigation passes only public facts to P1 and seeds a separate P2 journal", async () => {
  const db = open(),
    side = open();
  const round = saveRound(
    db,
    "combined",
    t,
    { revisions: [] },
    { answer: { paths: [{ ...path, path: "p" }] } },
    t,
  );
  db.run(
    "insert into expert_follow values('a','x',?)",
    JSON.stringify({
      round,
      firms: [
        {
          symbol: "GGG",
          values: { current: { url: "https://www.sec.gov/Archives/abc", end: "2026-09-30", available: t } },
        },
      ],
    }),
  );
  const task = nextQuestion(db);
  assert.doesNotMatch(JSON.stringify(task.event), /PRIVATE|GRID/);
  await deepen(
    db,
    task,
    async (event) => ({
      event,
      claims: [],
      rounds: [{ answer: { thesis: "ok" } }],
      firms: [{ symbol: "GGG", keyword: "Grid" }],
      critic: { answer: { verdict: "checked" } },
    }),
    side,
  );
  assert.equal(db.get("select count(*) n from paths").n, 0);
  assert.equal(side.get("select count(*) n from paths").n, 1);
  assert.equal(nextQuestion(db), undefined);
  db.close();
  side.close();
});
test("fresh high impact and unfiltered cursors resume after 16 pages without hiding backlog", async () => {
  const seen = [];
  const api = {
    news: async (q) => {
      seen.push(q);
      const i = Number(q.after || 0);
      return {
        data: [{ id: `i${i}`, title: "test", available_at: t, article_time: t }],
        next_cursor: i < 17 ? String(i + 1) : null,
      };
    },
  };
  const r = await headlines(api, t1, () => {}, { lastGood: t });
  assert.equal(Date.parse(r.start), Date.parse(t) - 300000);
  assert.equal(r.pending.length, 2);
  const s = await headlines(api, t2, () => {}, r);
  assert.ok(seen.some((x) => x.after === "16" && x.end === t1));
  assert.ok(s.entries.some((x) => x.articleId === "i17"));
  assert.equal((await headlines(null, t2)).pending.length, 2);
});
test("a catalyst can outrank the first available URL; group repeated events", () => {
  const rows = [
    { id: "a", incident: { url: "1", event: "Story" } },
    { id: "b", incident: { url: "2", event: "contract" }, proof: "match", eventKey: "p" },
    { id: "c", incident: { url: "3", event: "contract" }, eventKey: "p" },
  ];
  assert.deepEqual(
    prioritize(rows, new Set(), t).map((x) => x.id),
    ["b", "a"],
  );
});
test("A-D marks never use pre-decision closes; a price rebound cannot clear a shock", () => {
  const p = {
    cut: t,
    risks: [],
    changes: [],
    market: { date: t.slice(0, 10), indices: [{ change: -4 }], sectors: Array(11).fill({ change: -1 }) },
  };
  const risk = riskState({}, p);
  assert.equal(risk.phase, "제한 관찰");
  assert.equal(riskState({}, { ...p, market: { ...p.market, stale: true } }).shock, undefined);
  assert.equal(
    recover(risk, { date: "2026-12-23", complete: true, breadth: 6, lowHeld: true }).phase,
    "제한 관찰",
  );
  let stable = { ...risk, resolved: t, last: "2026-12-22", breadth: 4 };
  for (const [prev, date] of [
    ["2026-12-22", "2026-12-23"],
    ["2026-12-23", "2026-12-24"],
  ])
    stable = recover(stable, { prev, date, breadth: 6, complete: true, lowHeld: true });
  assert.equal(stable.phase, "시험 복귀 검토");
  assert.deepEqual(
    [..."ABCD"].map((a) => exposure(a, { valid: true, limited: true, recovering: true })),
    [1, 0.25, 0, 0],
  );
  const db = open();
  const round = saveRound(db, "combined", t, {}, { answer: { paths: [path] } }, t);
  const quote = (day, close) =>
    db.run(
      "insert into expert_follow values(?,?,?)",
      day,
      day,
      JSON.stringify({
        round,
        quotes: { SPY: { date: day }, GGG: { date: day, volume: 1000, close } },
        scores: [],
      }),
    );
  quote("2026-12-21", 50);
  assert.equal(markPaper(db, t), undefined);
  quote("2026-12-22", 100);
  const day = "2026-12-22T22:00:00Z";
  assert.equal(markPaper(db, day).A.value, 100);
  remember(db, "risk", JSON.stringify(risk));
  quote("2026-12-23", 110);
  const m = markPaper(db, "2026-12-23T22:00:00Z");
  assert.ok(Math.abs(m.A.value - 100.5) < 1e-9);
  assert.equal(m.C.value, 100);
  assert.deepEqual(m.B.holdings, {});
  db.close();
});
test("five-day first leadership entry, persistence and horizon returns use only future observations", () => {
  const groups = Array.from({ length: 10 }, (_, i) => ({ group: "theme", id: `T${i}`, members: [`S${i}`] }));
  const prices = { SPY: {} };
  for (let i = 0; i < 47; i++) {
    const day = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
    prices.SPY[day] = 100;
    for (let n = 0; n < 10; n++) {
      prices[`S${n}`] ??= {};
      prices[`S${n}`][day] = i >= 25 && n === 4 ? 121 : 100;
    }
  }
  const issued = "2026-01-21T23:00:00Z";
  assert.equal(judge(groups, "T4", prices, issued), "진입 유지");
  const r = outcomes(["S4"], prices, issued);
  assert.equal(Math.round(r[0].excess), 21);
  assert.equal(r[1].status, "만기 전");
  delete prices.S4["2026-01-26"];
  assert.equal(judge(groups, "T4", prices, issued), "시세 미확인");
  assert.ok(hash(groups));
});

test("expert posts remain private when a public timer runs during collection gaps", async () => {
  const db = open();
  init(db);
  const when = "2026-12-23T15:12:00.000Z";
  put(db, source, { ...post, text: "급락 SECRET-TEXT", published: t1 }, t1);
  const visible = dashboard(db, when, { run: null, expertConfig: config });
  assert.match(visible, /SECRET-TEXT/);
  assert.doesNotMatch(
    dashboard(db, when, { run: null, publicPage: true, expertConfig: config }),
    /SECRET-TEXT|계정 위험 단서/,
  );
  assert.doesNotMatch(dashboard(db, t, { run: null, expertConfig: config }), /SECRET-TEXT/);
  db.close();
});

test("X exclusions cover aliases, scheduled and manual collection, and imports", async () => {
  const db = open();
  const x = { excludedHandles: ["old", "new"], handles: { alias: "@NEW" } };
  const sources = ["x:Old", "x:new", "x:alias"];
  try {
    const mixed = { x, sources: [...sources, "x:keep", "threads:old"] };
    assert.deepEqual(dueSources(db, mixed, t), ["x:keep", "threads:old"]);
    assert.deepEqual([...imported(mixed, t).keys()], ["x:keep", "threads:old"]);
    let opened = false;
    const result = await collectSources(
      db,
      { x, sources },
      {
        onlyX: true,
        openProfile: () => {
          opened = true;
          throw Error("excluded");
        },
      },
    );
    assert.equal(opened, false);
    assert.deepEqual(result, []);
  } finally {
    db.close();
  }
});
