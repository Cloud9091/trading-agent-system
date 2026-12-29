import assert from "node:assert/strict";
import test from "node:test";
import { checkBriefing } from "../../radar/pages.mjs";
import { source } from "./dashboard/public.mjs";
import { dashboard } from "./dashboard/view.mjs";
import { journal } from "./memory/journal.mjs";
import { operations } from "./ops/brief.mjs";

test("only explicitly public views pass and secrets fail closed", () => {
  const db = journal(":memory:"),
    now = "2026-12-24T14:30:00.000Z";
  const model = operations(db, now);
  const render = (publicPage) => dashboard(db, now, { run: null, model, publicPage });
  model.b.hold = "private diagnostic";
  model.p = {
    cut: now,
    risks: [],
    linked: [],
    calendar: [],
    companies: [],
    leads: [],
    recent: [],
    gaps: ["raw internal error"],
    corrections: [],
    feedCount: 4,
  };
  assert.throws(() => checkBriefing(render(false)));
  const page = render(true);
  assert.equal(checkBriefing(page), now);
  assert.doesNotMatch(page, /private diagnostic|raw internal error|토큰|비공개|사용량|로그인/);
  for (const s of [
    `sk-${"a".repeat(45)}`,
    `github_pat_${"abc".repeat(12)}`,
    "/Users/test/file",
    "api_key=example",
    "test@example.com",
    `Bearer ${"a".repeat(24)}`,
    '<a href="https://example.org/news?auth=123">',
    "file:///var/log/auth",
    "/home/test",
    "%2FUsers%2Ftest",
    "sample-secret-value",
    "password=hunter",
    "client_secret = abc",
    '{"password":"hunter"}',
    "&quot;secret&quot;:&quot;abc&quot;",
    "secret%3Dabc",
    "Password: abc123",
    "Authorization: Basic dXNlcjpwYXNz1",
    "로그인: user01",
    "opaque-local-value",
  ]) {
    assert.throws(() => checkBriefing(page + s, ["opaque-local-value"]));
  }
  // A headline must not hold back the whole briefing.
  for (const s of [
    "Secret RAND study warns Iran air war exposed US gaps",
    "Secret: Pentagon reviews 2027 chip supply",
    "FDA grants emergency use authorization for a new test",
    "Microsoft ends password logins, stolen credentials fall",
    "Top-secret files prompt review",
    "네이버, 로그인 장애 복구",
  ])
    assert.equal(checkBriefing(page + s), now);
  db.close();
});

test("suspicious source links are omitted without suppressing safe headlines", () => {
  for (const slug of [
    "risk-management-in-markets",
    "sandisk-quarterly-update",
    "sk-1234567890123",
    "%73k-abcdefghijk",
  ]) {
    assert.equal(source(`https://example.org/${slug}`, "뉴스"), "뉴스");
  }
  assert.match(source("https://example.org/news?token=hidden", "뉴스"), /href="https:\/\/example.org\/news"/);
});
