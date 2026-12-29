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
  const stuck = (publicPage) =>
    dashboard(db, now, {
      run: null,
      model,
      publicPage,
      halted: { since: "2026-12-24T09:00:00.000Z", stage: "public-content-check" },
    });
  assert.match(stuck(false), /공개 페이지가 12-24 18:00 KST부터 멈춤/);
  assert.equal(stuck(true), render(true));
  assert.doesNotMatch(render(false), /부터 멈춤/);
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
    `sk-proj-${"aB3_".repeat(12)}`,
    `sk-ant-api03-${"Zx9".repeat(20)}`,
    `ghp_${"a1B2".repeat(9)}`,
    `eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.${"x".repeat(30)}`,
    "AKIAIOSFODNN7EXAMPLE",
    "Bearer abc12345",
    "API key: abcd1234",
    "access token = abc",
    '{"refresh_token":"abc"}',
    "-----BEGIN RSA PRIVATE KEY-----",
    // Wording of the private screens.
    "저장 시점의 비공개 관측입니다.",
    "<span>비공개 시험</span>",
    "G1.3　/　비공개 조사 기록",
    "오늘의 모델 사용량 · UTC",
    "<b>12,345 토큰</b>",
    "입력 1,234토큰 (캐시 100)",
    "일일 예산 도달",
    "사용량 미확인",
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
    "AI 토큰 사용량이 늘면 추론 서버 수요가 커진다",
    "토큰증권 법안 통과",
    "100만 토큰을 한 번에 읽는 AI 모델 공개",
    "전력 사용량이 역대 최고",
    "장부가치보다 낮은 주가",
    "비공개 회사 인수",
    "공정위, 비공개 조사 착수",
    "Banks' risk-weighted assets rise",
    "New task-specific AI chips and SK-affiliated suppliers",
    "Bearer securities rule",
    "Nvidia raises API key pricing",
    "Cloudflare says API keys leaked",
    "Private keys stolen in crypto hack",
    "Access token flaw hits Okta",
    "Talks begin key phase",
  ])
    assert.equal(checkBriefing(page + s), now);
  db.close();
});

test("suspicious source links are omitted without suppressing safe headlines", () => {
  for (const slug of ["sk-1234567890123", "%73k-abcdefghijk"])
    assert.equal(source(`https://example.org/${slug}`, "뉴스"), "뉴스");
  for (const slug of ["risk-management-in-markets", "sandisk-quarterly-update", "sk-hynix-raises-2027-capex"])
    assert.match(source(`https://example.org/${slug}`, "뉴스"), /^<a /);
  assert.match(source("https://example.org/news?token=hidden", "뉴스"), /href="https:\/\/example.org\/news"/);
});
