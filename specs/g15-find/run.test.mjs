import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { args as cliArgs } from "../../discovery/hybrid/runtime/codex.mjs";

process.env.G15_MODE = "shadow";
process.env.G15_DISCOVERY = "catalog";
const { market, buyer, select, incident, followups } = await import("./protocol.mjs");
const { addQuestions } = await import("../../discovery/hybrid/market/expand.mjs");
const { tally, validate, blind } = await import("./grading.mjs");
const here = fileURLToPath(new URL(".", import.meta.url));
function fixture(t, name) {
  const id = `${name}-${randomUUID()}`;
  const dir = `${here}out-fake/${id}/`;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const read = (f) => JSON.parse(readFileSync(`${dir + f}.json`, "utf8"));
  const put = (f, x) => writeFileSync(`${dir + f}.json`, JSON.stringify(x), { flag: "wx" });
  const run = (args = [], code = 0) => {
    if (!args.some((x) => x.startsWith("--effort=") || ["--report", "--sheet"].includes(x)))
      args = ["--effort=low", ...args];
    const p = spawnSync(
      process.execPath,
      ["--experimental-strip-types", "run.mjs", `--fake=${id}`, ...args],
      {
        cwd: here,
        env: { PATH: process.env.PATH, HOME: dir, TMPDIR: dir },
        timeout: 30000,
        encoding: "utf8",
      },
    );
    assert.equal(p.status, code, p.stderr + p.stdout);
    return p.stdout.trim().split("\n").filter(Boolean).map(JSON.parse);
  };
  return { dir, read, put, run };
}
test("default argv matches both original byte sequences; high differs in one entry", () => {
  const old = [cliArgs(true, "gpt-6.2-sol"), cliArgs(false)];
  assert.equal(
    createHash("sha256").update(JSON.stringify(old)).digest("hex"),
    "31012e310b05f66dadbbee13e2db704903249beed6f3a3ddc68bb6626eedb419",
  );
  assert.deepEqual(cliArgs(true, "gpt-6.2-sol", "low"), old[0]);
  assert.deepEqual(
    cliArgs(true, "gpt-6.2-sol", "high"),
    old[0].map((x) => x.replace('"low"', '"high"')),
  );
  assert.throws(() => cliArgs(true, "m", "medium"));
});
const high = ["--effort=high"];
test("high needs a finished, unchanged low", (t) => {
  const { dir, run, put, read } = fixture(t, "short");
  run(high, 2);
  run(["--effort=other"], 1);
  run([], 2);
  const summary = read("low/summary");
  renameSync(`${dir}low/summary.json`, `${dir}saved`);
  put("low/summary", { ...summary, version: "changed" });
  run(high, 2);
  assert.ok(!existsSync(`${dir}high`));
});
test("catalog keeps the product instructions, including Monday, and all three exclusions", () => {
  const src = readFileSync(new URL("../../discovery/hybrid/market/scan.mjs", import.meta.url), "utf8");
  const cut = "2026-12-28T12:00:00Z";
  const m = market(cut);
  const additions = m.request
    .split("\n")
    .filter((s) => /^(독립 분석이다|주간 점검일|시장 조사에서는|독립 탐색을 마친 뒤)/.test(s));
  assert.equal(additions.length, 4);
  for (const line of additions) assert.ok(src.includes(line.trim()));
  assert.ok(m.shape.shape.paths && m.shape.shape.ideas && m.shape.shape.comparisons);
  assert.ok(!market("2026-12-29T12:00:00Z").request.includes("주간 점검일"));
  const news = ["VST nuclear", "Gilead 다발골수종", "Mineralys 고혈압", "other", "later", "last"].map(
    (headline, i) => ({
      headline,
      date: "2026-12-27",
      time: "",
      url: `https://example.org/${i}`,
      symbols: [],
      eventKey: "",
      revision: "new",
      route: i < 4 ? "discovery" : "monitor",
    }),
  );
  const s = select({ news }, cut);
  assert.deepEqual(
    s.excluded.map((x) => x.reason),
    ["Vistra", "Gilead", "Mineralys"],
  );
  assert.deepEqual(
    s.weak.map((x) => x.headline),
    ["later"],
  );
  assert.deepEqual(
    s.main.map((x) => x.headline),
    ["other"],
  );
});

test("normal CLI run, clean resume, alternating questions, blind grading and separate weak case", (t) => {
  const { dir, read, put, run } = fixture(t, "normal");
  assert.equal(run(["--report"])[0].calls, 0);
  assert.deepEqual(readdirSync(dir), []);
  put("call-1", { reserve: 1 });
  put("cut", "legacy");
  assert.equal(run(["--step"])[0].calls, 1);
  run(high, 2);
  const saved = read("low/result-1");
  const [summary] = run();
  assert.deepEqual(read("low/result-1"), saved);
  assert.deepEqual(
    [summary.status, summary.calls, summary.tokens, summary.searches, summary.empty],
    ["완료", 13, 1170000, 13, 1],
  );
  const { cut } = read("low/cut");
  const { main, weak } = read("low/sample");
  for (const [i, row] of [...main, ...weak].entries()) {
    const first = read(`low/result-${2 + i * 3}`);
    const { A, B, questions } = followups(saved.answer, row, incident(row, i), first, cut);
    const aExtra = addQuestions(first.answer, { questions, pending: [] }).question.slice(
      first.answer.question.length,
    );
    assert.ok(B.request.includes(buyer) && A.request.includes(aExtra));
    assert.equal(A.request.replace(aExtra, ""), B.request.replace(`\n${buyer}`, ""));
    assert.deepEqual(z.toJSONSchema(A.shape), z.toJSONSchema(B.shape));
    assert.ok(
      A.request.includes("prior question?") && A.request.includes("r1.c1") && A.request.includes("FIRM"),
    );
    assert.equal(questions.length, i === 3 ? 0 : 1);
    const actual = [3, 4].map((k) => read(`low/call-${i * 3 + k}`).request);
    assert.deepEqual(actual, i % 2 ? [B.request, A.request] : [A.request, B.request]);
  }
  run(["--sheet"], 2);
  assert.ok(!existsSync(`${dir}sheet.json`));
  // Low responses must not be needed to start or finish high.
  for (let i = 1; i <= 13; i++) renameSync(`${dir}low/result-${i}.json`, `${dir}saved-${i}`);
  const [second] = run(high);
  for (let i = 1; i <= 13; i++) renameSync(`${dir}saved-${i}`, `${dir}low/result-${i}.json`);
  assert.equal(second.calls, 13);
  assert.equal(second.tokens, 1430000);
  assert.ok(second.elapsedMs > 0);
  assert.equal(read("low/call-1").request, read("high/call-1").request);
  assert.notEqual(read("low/call-1").fingerprint, read("high/call-1").fingerprint);
  assert.equal(read("high/cut").cut, cut);
  for (const [effort, timeout, scan, search] of [
    ["low", 360000, 300000, 120000],
    ["high", 1800000, 500000, 250000],
  ]) {
    for (let i = 1; i <= 13; i++) {
      const x = read(`${effort}/call-${i}`);
      assert.deepEqual([x.effort, x.timeout, x.reserve], [effort, timeout, i === 1 ? scan : search]);
    }
    assert.ok(!existsSync(`${dir}${effort}/sheet.json`));
  }
  run(["--sheet"]);
  run(["--sheet"], 2);
  const sheet = read("sheet");
  assert.equal(sheet.length, 12);
  renameSync(`${dir}key.json`, `${dir}sealed`);
  const before = run(["--report"]);
  renameSync(`${dir}sealed`, `${dir}key.json`);
  assert.deepEqual(before, [summary, second]);
  assert.doesNotMatch(JSON.stringify(before), /"[AB]"|arm|qualified|outsidePaths|stages|decision/);
  assert.doesNotMatch(
    JSON.stringify(sheet),
    /"[AB]"|arm|condition|경로는|선택 조건|question|key.json|effort|low|high|outsidePaths/,
  );
  assert.deepEqual(read("call-1"), { reserve: 1 });
  assert.equal(read("cut"), "legacy");
  assert.ok(sheet.every((x) => x.citations.map((c) => c.locator).join() === "p2,p1"));
  assert.deepEqual([...new Set(sheet.map((x) => x.symbol))].sort(), ["FOUR", "NEXT", "ONE", "THREE", "TWO"]);
  assert.deepEqual(read("low/summary").emptyEvents, ["market-4"]);
  const grades = sheet.map(({ id, symbol }) => ({ id, grades: [symbol === "NEXT" ? 1 : 3, 1] }));
  assert.equal(validate(sheet, grades.slice(1)), null);
  put("grades", grades);
  const [, , { runs, common }] = run(["--report"]);
  const result = runs.low;
  assert.equal(result.outsidePaths, 3);
  assert.equal(result.tokensPerCompany, 390000);
  assert.equal(runs.high.tokensPerCompany, null);
  assert.equal(runs.high.decision, "이 질문은 폐기");
  assert.equal(common.length, 4);
  assert.equal(common.find((x) => x.url.endsWith("/0")).low[0].B.qualified, 1);
  assert.equal(common.find((x) => x.url.endsWith("/0")).high[0].B.qualified, 0);
  assert.equal(runs.high.discovery.B.qualified, 0);
  assert.equal(result.decision, "다음 표본으로 진행");
  assert.deepEqual(result.discovery.B.stages, [0, 0, 0, 3]);
  assert.deepEqual(result.discovery.A.stages, [0, 1, 0, 0]);
  assert.equal(result.weak.B.qualified, 1);
  assert.deepEqual(run(), [summary]);
  assert.deepEqual(read("sheet"), sheet);
});
test("too few discoveries are terminal, even after another run", (t) => {
  const { run, dir } = fixture(t, "short");
  for (let i = 0; i < 2; i++) {
    const [x] = run([], 2);
    assert.equal(x.calls, 1);
    assert.equal(x.status, "탐색 실패");
  }
  assert.ok(!existsSync(`${dir}sheet.json`));
  assert.equal(run(high, 2)[0].status, "탐색 실패");
});
test("repeat is recorded and skipped without a second scan", (t) => {
  const { run, read } = fixture(t, "repeat");
  const [x] = run();
  assert.equal(x.calls, 13);
  assert.equal(x.excluded, 1);
  assert.equal(read("low/sample").excluded[0].reason, "Vistra");
  run(high);
  run(["--sheet"]);
  assert.ok(read("sheet").every((r) => !r.event.url.includes("repeat")));
});
for (const [name, status] of [
  ["fail", "호출 실패"],
  ["login", "로그인 오류"],
  ["quota", "사용 한도 소진"],
  ["unknown", "사용량 미확인"],
]) {
  test(`${name} stops and stays stopped`, (t) => {
    const { run } = fixture(t, name);
    const [x] = run([], 2);
    assert.deepEqual([x.status, x.calls, x.reserved, x.unknown], [status, 2, 120000, 1]);
    assert.deepEqual(run([], 2), [x]);
    if (["login", "quota"].includes(name)) {
      assert.deepEqual(run(high, 2), []);
      run(["--sheet"]);
    } else assert.equal(run(high, 2)[0].status, status);
  });
}
test("late quota keeps completed low pairs for a single blind sheet", (t) => {
  const { run, read, put } = fixture(t, "late");
  const [x] = run([], 2);
  assert.deepEqual([x.status, x.main, x.calls], ["사용 한도 소진", 1, 5]);
  assert.deepEqual(run(high, 2), []);
  run(["--sheet"]);
  const rows = read("sheet");
  assert.equal(rows.length, 2);
  put(
    "grades",
    rows.map(({ id }) => ({ id, grades: [2, 1] })),
  );
  const [, , report] = run(["--report"]);
  assert.deepEqual(Object.keys(report.runs), ["low"]);
  assert.equal(report.runs.low.qualified, 2);
  assert.equal(report.runs.low.tokensPerCompany, null);
  assert.equal(report.runs.low.outsidePaths, 1);
  assert.equal(report.runs.low.decision, "판단 보류");
});
test("reserve stops an incomplete pair and incomplete grades cannot reveal counts", (t) => {
  const { run, put, read, dir } = fixture(t, "cap");
  const [x] = run([], 2);
  assert.deepEqual([x.status, x.calls, x.tokens, x.main], ["예산 한도", 6, 1950000, 1]);
  const [y] = run(high, 2);
  assert.deepEqual([y.status, y.calls, y.tokens, y.main], ["예산 한도", 6, 3800000, 1]);
  run(["--sheet"]);
  assert.ok(read("sheet").every((r) => r.event.url.endsWith("/0")));
  renameSync(`${dir}key.json`, `${dir}sealed`);
  put("grades", []);
  assert.deepEqual(run(["--report"], 2), [x, y]);
});
test("in-flight call is not repeated", (t) => {
  const { run, dir } = fixture(t, "normal");
  run(["--step"]);
  run(["--step"]);
  renameSync(`${dir}low/result-2.json`, `${dir}interrupted`);
  run([], 2);
  assert.ok(!existsSync(`${dir}low/result-2.json`));
  assert.equal(run(["--report"])[0].reserved, 120000);
});
test("no citation, duplicate hypotheses, inaccessible sources and blind exclusions", () => {
  const first = { answer: { claims: [] }, receipt: { at: "" } };
  const idea = { symbol: "NEW", product: "p", capture: "c", surprise: "s", evidence: [] };
  const reply = { ...first, answer: { ideas: [idea, idea], claims: [] } };
  const { sheet, key } = blind([
    {
      effort: "low",
      paths: new Set(["NEW"]),
      event: { id: "one" },
      weak: false,
      known: [],
      first,
      replies: { A: reply, B: reply },
    },
  ]);
  assert.equal(sheet.length, 1);
  const summary = { main: 2, weak: 0, tokens: 200 };
  const id = sheet[0].id;
  const check = (g) => tally(sheet, key, validate(sheet, [{ id, ...g }]), summary);
  assert.equal(check({ grades: [] }).discovery.B.noCitation, 1);
  assert.equal(check({ grades: [] }).decision, "이 질문은 폐기");
  assert.equal(check({ exclude: "known", reason: "name in headline" }).discovery.A.excluded, 1);
  sheet[0].citations.push({});
  const duplicate = check({ grades: [2] });
  assert.equal(duplicate.tokensPerCompany, 200);
  assert.equal(duplicate.outsidePaths, 0);
  assert.equal(check({ grades: ["unavailable"] }).decision, "판단 보류");
  assert.equal(check({ grades: ["missing"] }).discovery.B.missing, 1);
});
