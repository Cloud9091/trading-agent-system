import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { dashboard } from "./dashboard/view.mjs";
import { activeSignals, storeSignals } from "./market/signals.mjs";
import { journal } from "./memory/journal.mjs";
import { hash } from "./store.mjs";

const now = "2026-12-23T15:00:00.000Z";

test("one private page renders without earlier data or calls and starts collapsed", () => {
  const db = journal(":memory:");
  const html = dashboard(db, now, { run: null });
  assert.match(html, /일일 시장 분석을 기다리고/);
  assert.match(html, /속보 수집 대기/);
  assert.equal((html.match(/class="fold"/g) ?? []).length, 6);
  assert.doesNotMatch(html, /<details[^>]*\bopen\b|<iframe|href="[^"]+\.html"|<script src/);
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  assert.ok(html.includes(`sha256-${createHash("sha256").update(script).digest("base64")}`));
  assert.equal(db.get("SELECT count(*) n FROM calls").n, 0);
  db.close();
});

test("daily judgment, provisional cues, source corrections and feed failures stay separate", () => {
  const db = journal(":memory:");
  const m = {
    cut: now,
    recorded: now,
    thesis: "새 판단 <script>alert(1)</script>",
    news: [],
    opportunity: { lead: "새로운 매출 경로", sourceUrl: "javascript:bad()" },
    market: { summary: null, series: {} },
    calendar: [],
    reviews: [],
    gaps: [],
  };
  db.run(
    "INSERT INTO market_views VALUES(?,?,?,?,?,?)",
    hash(m),
    now.slice(0, 10),
    now,
    now,
    null,
    JSON.stringify(m),
  );
  const x = {
    source: "feed",
    title: "Oil surges <img src=x>",
    available: now,
    time: now,
    url: "https://example.org/a",
    symbols: [],
  };
  storeSignals(db, [x], now);
  const p = {
    cut: now,
    risks: activeSignals(db),
    leads: [],
    gaps: ["중요 기사 수집 실패"],
    linked: [],
    calendar: [],
    recent: [],
    corrections: [],
  };
  db.run("INSERT INTO pulses VALUES(?,?)", now, JSON.stringify(p));
  const first = dashboard(db, now, { run: null });
  assert.match(first, /새로운 매출 경로/);
  assert.match(first, /유가 급등/);
  assert.match(first, /수집 공백/);
  assert.doesNotMatch(first, /<script>alert|<img src|javascript:bad/);
  storeSignals(
    db,
    [
      {
        ...x,
        revision: "withdrawal",
        proof: { status: "match" },
        quote: "retracted",
        replacesUrl: x.url,
        title: "Withdrawn",
        url: `${x.url}2`,
      },
    ],
    now,
  );
  assert.doesNotMatch(dashboard(db, now, { run: null }), /유가 급등/);
  db.close();
});
