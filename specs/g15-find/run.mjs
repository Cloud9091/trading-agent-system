import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { invoke } from "../../discovery/hybrid/runtime/codex.mjs";

process.umask(0o077);
process.env.G15_MODE = "shadow";
process.env.G15_DISCOVERY = "catalog";
const model = "gpt-6.2-sol",
  max = 13;
const limits = {
  low: { cap: 2000000, marketReserve: 300000, researchReserve: 120000, timeout: 360000 },
  high: { cap: 4000000, marketReserve: 500000, researchReserve: 250000, timeout: 1800000 },
};
const flags = process.argv.slice(2);
if (!flags.length) {
  console.log(
    `${model} · 실행마다 시장 탐색 1회, 본 사건 2~3건과 약한 사례 최대 1건, 사건당 첫 조사 1회와 후속 2회(순서 교대) · 최대 ${max}회씩`,
  );
  for (const [name, x] of Object.entries(limits))
    console.log(
      `${name} · 한도 ${x.cap}토큰 · 예비 차감 탐색 ${x.marketReserve}, 조사 ${x.researchReserve} · 호출당 ${x.timeout / 60000}분`,
    );
  console.log(
    "low 후 같은 기준 시각으로 high · 반론·재시도·재탐색 없음 · 통합 가림 채점 · 계획만 표시 · 호출 0회",
  );
  process.exit(0);
}
const fake = flags.find((x) => x.startsWith("--fake="))?.slice(7);
const effort = flags.find((x) => x.startsWith("--effort="))?.slice(9);
const step = flags.includes("--step"),
  report = flags.includes("--report"),
  sheetMode = flags.includes("--sheet");
const expected = fake !== undefined ? [`--fake=${fake}`] : [];
if (report || sheetMode) expected.push(report ? "--report" : "--sheet");
else {
  if (!fake) expected.push("--live");
  if (fake && step) expected.push("--step");
  if (Object.hasOwn(limits, effort)) expected.push(`--effort=${effort}`);
  else expected.push(null);
}
if (
  (fake !== undefined && !/^[a-z0-9-]{1,64}$/.test(fake)) ||
  flags.length !== expected.length ||
  !expected.every((x) => flags.includes(x))
) {
  console.error("실행 인자 오류");
  process.exit(1);
}
const root = new URL(fake ? `out-fake/${fake}/` : "out/", import.meta.url);
function store(dir) {
  function path(name) {
    const url = new URL(name, dir);
    if (lstatSync(url, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error("path");
    return url;
  }
  return {
    dir,
    path,
    has: (name) => existsSync(path(name)),
    load: (name) => JSON.parse(readFileSync(path(name), "utf8")),
    save: (name, obj) => writeFileSync(path(name), JSON.stringify(obj, null, 2), { flag: "wx", mode: 0o600 }),
  };
}
const shared = store(root);
const run = (name) => store(shared.path(`${name}/`));
const blocked = (status) => ["로그인 오류", "사용 한도 소진"].includes(status);
const digest = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
const log = (x) => console.log(JSON.stringify(x));
const order = (i) => (i % 2 ? ["B", "A"] : ["A", "B"]);
const files = (i) => [`call-${i}.json`, `result-${i}.json`];
function usage({ has, load }) {
  const total = { calls: 0, tokens: 0, reserved: 0, unknown: 0, searches: 0, failures: 0, elapsedMs: 0 };
  for (let i = 1; i <= max; i++) {
    const [infile, outfile] = files(i);
    if (!has(infile)) break;
    total.calls++;
    const r = has(outfile) ? load(outfile) : null;
    if (r?.tokens) total.tokens += r.tokens;
    else {
      total.reserved += load(infile).reserve;
      total.unknown++;
    }
    total.elapsedMs += r?.elapsedMs ?? 0;
    if (r?.failed) total.failures++;
    total.searches += r?.receipt?.searches ?? 0;
  }
  return total;
}
function summaryOfLow() {
  const info = summary("low");
  if (info?.effort !== "low" || !info.cut || blocked(info.status)) throw Error("low");
  return info;
}
function version() {
  const modules = [
    "runtime/codex.mjs",
    "runtime/citations.mjs",
    "contracts.ts",
    "search.mjs",
    "documents.mjs",
    "market/scan.mjs",
    "market/view.mjs",
    "market/policy.mjs",
    "market/prices.mjs",
    "market/expand.mjs",
    "market/verification.mjs",
    "prompts/market.ko.md",
    "prompts/roles.ko.md",
  ];
  return digest(
    [
      "run.mjs",
      "protocol.mjs",
      "grading.mjs",
      "../../docs/investing/g15-find/design.ko.md",
      ...modules.map((x) => `../../discovery/hybrid/${x}`),
    ].map((name) => readFileSync(new URL(name, import.meta.url), "utf8")),
  );
}
async function execute(db) {
  const { dir, has, load, save } = db;
  const { cap, marketReserve, researchReserve, timeout } = limits[effort];
  const { market, select, incident, firstRequest, followups } = await import("./protocol.mjs");
  const stamp = version();
  const prior = effort === "high" ? summaryOfLow() : null;
  if (prior && prior.version !== stamp) throw Error("drift");
  const cut = prior?.cut ?? (has("cut.json") ? load("cut.json").cut : new Date().toISOString());
  const initial = market(cut);
  const promptHash = digest([initial.request, z.toJSONSchema(initial.shape)]);
  if (prior && prior.promptHash !== promptHash) throw Error("drift");
  const meta = { cut, version: stamp, promptHash, effort };
  if (has("cut.json")) {
    if (digest(load("cut.json")) !== digest(meta)) throw Error("drift");
  } else {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    save("cut.json", meta);
  }
  const mock = fake ? { command: fileURLToPath(new URL("fake-cli.mjs", import.meta.url)) } : {};
  if (fake) process.env.TMPDIR = fileURLToPath(root);
  let count = 0,
    spent = 0,
    fresh = 0;
  const empty = [];
  let main = 0,
    weak = 0;
  let status = "완료",
    sample;
  async function ask({ request, shape }) {
    const i = ++count,
      scan = i === 1,
      reserve = scan ? marketReserve : researchReserve;
    const [infile, outfile] = files(i);
    const fingerprint = digest([request, z.toJSONSchema(shape), model, cut, effort]);
    if (has(infile)) {
      if (load(infile).fingerprint !== fingerprint) throw Error("drift");
      if (!has(outfile)) throw Error("pending");
    } else {
      if (has(outfile) || has(files(i + 1)[0])) throw Error("gap");
      if (i > max || spent + reserve > cap) {
        status = "예산 한도";
        return;
      }
      if (step && fresh) {
        status = "일시 중지";
        return;
      }
      save(infile, { fingerprint, request, reserve, model, effort, timeout });
      const start = Date.now();
      fresh++;
      let record;
      try {
        const { answer, receipt } = await invoke(request, shape, {
          model,
          web: true,
          timeout,
          effort,
          maxSearches: scan ? 6 : 3,
          ...mock,
        });
        const { input_tokens: a, output_tokens: b } = receipt.usage ?? {};
        const known = [a, b, a + b].every((n) => Number.isSafeInteger(n) && n >= 0) && a + b > 0;
        record = { answer, receipt, tokens: known ? a + b : null };
      } catch (e) {
        const failed =
          {
            "Codex authentication": "로그인 오류",
            "Codex quota": "사용 한도 소진",
            "Codex cancelled": "호출 취소",
          }[e.message] ?? "호출 실패";
        record = { failed };
      }
      save(outfile, { ...record, elapsedMs: Date.now() - start });
    }
    const result = load(outfile);
    if (!result.tokens) {
      status = result.failed ?? "사용량 미확인";
      return;
    }
    spent += result.tokens;
    return result;
  }
  const scan = await ask(initial);
  if (scan) {
    sample = select(scan.answer, cut);
    if (!has("sample.json")) save("sample.json", sample);
    else if (digest(sample) !== digest(load("sample.json"))) throw Error("selection");
    if (sample.main.length < 2) status = "탐색 실패";
    else
      for (const [i, row] of [...sample.main, ...sample.weak].entries()) {
        const event = incident(row, i);
        const first = await ask(firstRequest(event, cut));
        if (!first) break;
        const follow = followups(scan.answer, row, event, first, cut);
        if (!follow.questions.length) empty.push(event.id);
        const replies = {};
        for (const arm of order(i)) {
          const result = await ask(follow[arm]);
          if (!result) break;
          replies[arm] = result;
        }
        if (!replies.A || !replies.B) break;
        if (row.route === "discovery") main++;
        else weak++;
      }
  }
  if (status === "일시 중지") return;
  if (spent > cap) status = "예산 한도";
  const summary = {
    status,
    main,
    weak,
    excluded: sample?.excluded.length ?? 0,
    empty: empty.length,
  };
  save("summary.json", { ...meta, ...summary, ...usage(db), emptyEvents: empty });
}
function summary(name) {
  const db = run(name);
  return db.has("summary.json") ? db.load("summary.json") : null;
}
async function makeSheet() {
  const low = summary("low");
  if (!low || (!blocked(low.status) && !summary("high"))) throw Error("unfinished");
  if (["sheet.json", "key.json", "seal.json", "grades.json"].some(shared.has)) throw Error("exists");
  const { blind } = await import("./grading.mjs");
  const { incident, followups, symbolOf } = await import("./protocol.mjs");
  const pairs = [],
    events = {};
  for (const name of blocked(low.status) ? ["low"] : ["low", "high"]) {
    const { load, has } = run(name);
    const info = summary(name);
    if (info.version !== version() || info.cut !== low.cut) throw Error("drift");
    events[name] = [];
    if (!has("sample.json")) continue;
    const { main, weak } = load("sample.json");
    const scan = load("result-1.json").answer;
    const paths = new Set(
      scan.paths.flatMap((p) => p.branches.flatMap((b) => b.companies.map((c) => symbolOf(c.symbol)))),
    );
    for (const [i, row] of [...main, ...weak].entries()) {
      const event = incident(row, i),
        isWeak = row.route !== "discovery",
        complete = i < info.main + info.weak;
      events[name].push({ id: event.id, url: event.url, weak: isWeak, complete });
      if (!complete) continue;
      const read = (k) => load(files(3 * i + k)[1]);
      const first = read(2),
        replies = Object.fromEntries(order(i).map((arm, k) => [arm, read(3 + k)]));
      const { known } = followups(scan, row, event, first, info.cut);
      pairs.push({ event, weak: isWeak, known, first, replies, effort: name, paths });
    }
  }
  const { sheet, key } = blind(pairs);
  const saved = { key, events };
  shared.save("key.json", saved);
  shared.save("sheet.json", sheet);
  shared.save("seal.json", { sheetHash: digest(sheet), keyHash: digest(saved) });
  log({ status: "통합 채점표 생성 완료" });
}
async function main() {
  if (fake && lstatSync(new URL("out-fake/", import.meta.url), { throwIfNoEntry: false })?.isSymbolicLink())
    throw Error("path");
  if (lstatSync(root, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error("path");
  if (sheetMode) return makeSheet();
  if (!report && !summary(effort)) await execute(run(effort));
  const summaries = {};
  for (const name of report ? ["low", "high"] : [effort]) {
    const db = run(name);
    const info = summary(name) ?? {
      effort: name,
      status: db.has("cut.json") ? "미완료" : "미실행",
      ...usage(db),
    };
    summaries[name] = info;
    const { version, promptHash, emptyEvents, ...visible } = info;
    log(visible);
    if (!report && !["완료", "미완료"].includes(info.status)) process.exitCode = 2;
  }
  if (report && shared.has("grades.json")) {
    const { validate, compare } = await import("./grading.mjs");
    const { sheetHash, keyHash } = shared.load("seal.json");
    const sheet = shared.load("sheet.json"),
      grades = validate(sheet, shared.load("grades.json"));
    if (!grades || digest(sheet) !== sheetHash) throw Error("grades");
    const saved = shared.load("key.json");
    if (digest(saved) !== keyHash) throw Error("key");
    const stamp = version();
    if (Object.keys(saved.events).some((name) => summaries[name].version !== stamp)) throw Error("drift");
    log(compare(sheet, saved, grades, summaries));
  }
}
try {
  await main();
} catch (e) {
  console.error(
    {
      low: "low 완료 기록·종료 사유 확인 필요",
      unfinished: "먼저 필요한 실행을 끝내세요",
      exists: "기존 채점 자료 보존",
      drift: "고정 설계·코드 또는 요청 불일치",
    }[e.message] ??
      (e.message === "pending"
        ? "완료 기록 없는 호출 · 사용량 확인 전 재호출 금지"
        : e.message === "grades"
          ? "채점 누락 또는 형식 불일치"
          : "실행 중단 · 요청 또는 저장 기록 확인 필요"),
  );
  process.exitCode = 2;
}
