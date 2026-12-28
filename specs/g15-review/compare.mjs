// Real-model comparison of the critique format and the evidence handoff.
//   node --experimental-strip-types specs/g15-review/compare.mjs            plan only, no call
//   node ... compare.mjs --live            run what is missing, one call at a time
//   node ... compare.mjs --live --retry    charge a failed call its full reserve and try it again
//   node ... compare.mjs --report          score saved answers, no call
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomInt } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import { at, cut, packet, pairs } from "./cases.mjs";
import { documentDesk } from "./documents.mjs";
import { add, score } from "./score.mjs";

// Roles are on, and no saved setting, account or journal of the product is opened.
process.env.G15_MODE = "test";
process.umask(0o077);
const flags = process.argv.slice(2);
const live = flags.includes("--live"),
  report = flags.includes("--report");
if (flags.some((x) => !["--live", "--retry", "--report"].includes(x))) throw Error("unknown option");
const model = "gpt-6.2-sol";
const cap = 1200000,
  reserve = { critique: 40000, web: 200000 };
const repo = new URL("../../", import.meta.url);
// A stand-in client checks this program only. Its records never mix with real answers.
const fake = process.env.G15_FAKE_CLI;
const out = new URL(fake ? "out-fake/" : "out/", import.meta.url);
const path = (name) => fileURLToPath(new URL(name, out));
const load = (name) => JSON.parse(readFileSync(path(name), "utf8"));
const save = (name, x, flag = "wx") => writeFileSync(path(name), JSON.stringify(x, null, 1), { flag });
const digest = (x) => createHash("sha256").update(x).digest("hex");
mkdirSync(path("calls"), { recursive: true });

// The earlier arm is commit 7d9114f plus the reviewed instruction change.
const patch = fileURLToPath(new URL("before.patch", import.meta.url));
if (!existsSync(path("before/ready"))) {
  mkdirSync(path("before"), { recursive: true });
  const tar = execFileSync("git", ["archive", "7d9114f", "discovery", "specs/investing"], {
    cwd: fileURLToPath(repo),
    maxBuffer: 1e9,
  });
  execFileSync("tar", ["-x", "-C", path("before")], { input: tar });
  execFileSync("patch", ["-p1", "-s", "-i", patch], { cwd: path("before") });
  for (const name of ["dist", "node_modules", "package.json", "radar", "scripts", "src"])
    if (!existsSync(path(`before/${name}`)))
      symlinkSync(fileURLToPath(new URL(name, repo)), path(`before/${name}`));
  writeFileSync(path("before/ready"), "");
}
const code = { before: new URL("before/", out), after: repo };
const use = (arm, name) => import(new URL(`discovery/hybrid/${name}`, code[arm]));
const [codex, ideasOf, reviewOf, researchOf] = [{}, {}, {}, {}];
for (const arm of ["before", "after"]) {
  ideasOf[arm] = await use(arm, "market/ideas.mjs");
  reviewOf[arm] = await use(arm, "review.mjs");
  researchOf[arm] = await use(arm, "research.mjs");
  codex[arm] = await use(arm, "runtime/codex.mjs");
}
const { indexClaims } = await use("after", "market/verification.mjs");
const { readReview } = await use("after", "contracts.ts");

// Receipts are kept apart from requests and answers.
const ledger = () =>
  existsSync(path("receipts.jsonl"))
    ? readFileSync(path("receipts.jsonl"), "utf8").trim().split("\n").map(JSON.parse)
    : [];
const spent = () => ledger().reduce((n, x) => n + x.charged, 0);
let halted = "";
function halt(reason) {
  halted = reason;
  throw Error(`halted · ${reason}`);
}
async function ask(name, kind, text, shape, { arm = "after", parse } = {}) {
  if (halted) throw Error(`halted · ${halted}`);
  const file = `calls/${name}.json`,
    request = digest(text);
  if (existsSync(path(file))) {
    const old = load(file);
    if (old.request !== request) halt(`${name} 요청이 저장본과 다름`);
    if (!old.failed) return { answer: old.answer, receipt: old.receipt };
    if (!live || !flags.includes("--retry")) halt(`${name} 실패 기록 · 사용량 미확인`);
    renameSync(path(file), path(`calls/${name}.failed-${Date.now()}.json`));
  }
  if (!live) halt(`${name} 미실행`);
  if (spent() + reserve[kind] > cap) halt("예산 한도");
  console.log(`${name} 호출 · 누적 ${spent()}`);
  const started = Date.now();
  const note = (charged, extra) =>
    appendFileSync(
      path("receipts.jsonl"),
      `${JSON.stringify({ name, kind, arm, model, charged, ...extra })}\n`,
    );
  try {
    const { answer, receipt } = await codex[arm].invoke(text, shape, {
      model,
      web: kind === "web",
      timeout: kind === "web" ? 360000 : 180000,
      maxSearches: 3,
      parse,
      ...(fake ? { command: fake } : {}),
    });
    const {
      input_tokens: input,
      output_tokens: output,
      cached_input_tokens: cached = null,
    } = receipt.usage ?? {};
    const known = Number.isFinite(input) && Number.isFinite(output);
    note(known ? input + output : reserve[kind], {
      known,
      input,
      cached,
      output,
      searches: receipt.searches,
      elapsedMs: receipt.elapsedMs,
    });
    save(file, { name, request, text, answer, receipt });
    if (!known) halt(`${name} 사용량 미확인`);
    return { answer, receipt };
  } catch (e) {
    if (halted) throw e;
    note(reserve[kind], { known: false, failed: e.message, elapsedMs: Date.now() - started });
    save(file, { name, request, text, failed: e.message });
    return halt(`${name} · ${e.message}`);
  }
}
const loose = { before: undefined, after: readReview };
function present(arm, data) {
  if (arm === "after") {
    const { ideas, quotes } = ideasOf.after.reviewKeys(data.selection, data.claims);
    return {
      inputs: [...ideas].map(([id, x]) => ({ id, symbol: x.symbol, product: x.product, horizon: x.horizon })),
      quotes: [...quotes].map(([key, c]) => ({ key, url: c.url, quote: c.quote })),
    };
  }
  return {
    inputs: data.selection.ideas.map(({ id, symbol, product, horizon }) => ({
      id,
      symbol,
      product,
      horizon,
    })),
    quotes: data.claims.filter((c) => c.proof.status === "match").map(({ url, quote }) => ({ url, quote })),
  };
}
function critiqueOf(arm, data, name) {
  const [system, text, shape] = reviewOf[arm].reviewArgs(data);
  return ask(name, "critique", `${system}\n${text}`, shape, { arm, parse: loose[arm] });
}

// Part 1. Both arms judge the same hypotheses and quotations.
function judged(pair, side, arm, reversed) {
  const { event, round } = packet(pair, side, reversed);
  const proof = { status: "match", digest: `synthetic-${pair.id}-${side}`, checked: at };
  const claims =
    arm === "after"
      ? indexClaims({ event, rounds: [round], cutoff: at }).map((c) => ({ ...c, proof }))
      : round.answer.claims.map((c) => ({ ...c, round: 1, proof }));
  const data = { event, cut, rounds: [round], claims, firms: [], gaps: [] };
  data.selection = ideasOf[arm].fromResearch(event, [round], claims, at);
  return data;
}
function trials(reversed) {
  const list = pairs.flatMap((pair, i) =>
    ["a", "b"].flatMap((side, j) =>
      // The arm that goes first alternates.
      ((i + j) % 2 ? ["after", "before"] : ["before", "after"]).map((arm) => ({ pair, side, arm, reversed })),
    ),
  );
  return reversed ? list.toReversed() : list;
}
const nameOf = ({ pair, side, arm, reversed }) =>
  `${reversed ? "reversed" : "judge"}-${pair.id}-${side}-${arm}`;
const runTrial = (t) => critiqueOf(t.arm, judged(t.pair, t.side, t.arm, t.reversed), nameOf(t));

async function loadDocument(url, allowed) {
  // The stand-in run never opens the network.
  if (fake)
    return { pages: ["This is a synthetic sentence for the runner check."], digest: "fake", kind: "html" };
  const run = spawnSync(
    "python3",
    ["-I", fileURLToPath(new URL("discovery/hybrid/runtime/document.py", repo))],
    { input: JSON.stringify({ url: url.href, allowed, identity: "" }), timeout: 55000, maxBuffer: 16e6 },
  );
  let got = { error: "read failed" };
  try {
    got = JSON.parse(run.stdout);
  } catch {}
  if (got.error) throw Error(got.error);
  return got;
}
// Part 2. One unseeded market scan, then the first new event through both research paths.
async function market() {
  const { request, attributedMarket } = await use("after", "market/scan.mjs");
  const { withRoles } = await use("after", "market/policy.mjs");
  const { filterNews, actions } = await use("after", "market/view.mjs");
  const { fromScan } = ideasOf.after;
  const { domains, match, permitted, shareReads } = await use("after", "documents.mjs");
  if (!existsSync(path("cut.json"))) {
    if (!live) halt("시장 탐색 미실행");
    save("cut.json", new Date().toISOString());
  }
  const now = load("cut.json");
  const text = `${withRoles(
    `${request(now, null)}\n독립 분석이다. SNS·개인 블로그·커뮤니티와 그 인용·재전송을 제외하고 공식 원문과 공개 보도에서 직접 발굴한다.`,
  )}\n시장 조사에서는 firms 대신 ideas를 쓰고 sourceUrl은 반드시 news의 사건 원문을 가리킨다.`;
  const scan = await ask("market-scan", "web", text, attributedMarket);
  const news = filterNews(scan.answer.news, now);
  // One copy per document, shared by both arms while this program runs. docs.json keeps versions
  // and results without the text, so a stopped run can go on from what it already compared.
  const verify = documentDesk({
    read: shareReads(loadDocument),
    match,
    permitted,
    allowed: [...domains, "gov"],
    records: existsSync(path("docs.json")) ? load("docs.json") : {},
    save: (records) => {
      save("docs.json.new", records, "w");
      renameSync(path("docs.json.new"), path("docs.json"));
    },
  });
  for (const x of news) x.proof = await verify(x);
  const recorded = scan.receipt.at;
  const task = actions({ news, selection: fromScan(scan.answer, news, recorded), recorded }).find(
    (x) => x.kind === "research" && x.payload.incident,
  );
  if (!task) return { news, event: null, arms: {} };
  const { incident, evidence } = task.payload;
  const arms = {};
  const today = now.slice(0, 10);
  for (const arm of ["after", "before"]) {
    const { researchRequest } = await use(arm, "search.mjs");
    let round = 0;
    const io = {
      search: (event, day, _online, prior, extra, sources) => {
        const { request: q, shape } = researchRequest(event, day, prior, true, extra, sources);
        return ask(`market-${arm}-${++round}`, "web", q, shape, { arm });
      },
      checkCompany: async (f) => ({ ...f, status: "unavailable", values: null }),
      checkSection: async () => null,
      verify,
      critique: (data) => critiqueOf(arm, data, `market-${arm}-critique`),
    };
    const result = await researchOf[arm].research(
      incident,
      today,
      true,
      io,
      null,
      arm === "after" ? evidence : null,
    );
    // The product keeps going after a failed call. This comparison does not.
    if (halted) throw Error(`halted · ${halted}`);
    arms[arm] = result;
  }
  return { news, event: incident, arms };
}

// Reading
const saved = (name) => (existsSync(path(`calls/${name}.json`)) ? load(`calls/${name}.json`) : null);
function scored(t) {
  const { inputs, quotes } = present(t.arm, judged(t.pair, t.side, t.arm, t.reversed));
  const claims = packet(t.pair, t.side).round.answer.claims;
  const own = (claim) => t.pair.ideas.filter((x) => x.evidence.includes(claim)).map((x) => x.symbol);
  const known = quotes.map((q) => {
    const claim = claims.find((c) => c.url === q.url && c.quote === q.quote).key;
    return { ...q, claim, symbols: own(claim) };
  });
  const call = saved(nameOf(t));
  if (!call || call.failed) return null;
  return { ...score(inputs, known, call.answer, t.pair.confirmed[t.side]), inputs };
}
// Texts are shuffled and carry no arm name. Grade grades.json before opening blind-key.json.
function blindSheet(done) {
  if (existsSync(path("blind.json"))) return;
  const rows = done.flatMap((t) =>
    t.result.states.map((s, i) => {
      const { symbol, product, horizon } = t.result.inputs[i];
      const n = t.pair.ideas.findIndex(
        (x) => x.symbol === symbol && x.product === product && x.horizon === horizon,
      );
      return {
        key: { trial: nameOf(t), hypothesis: n },
        fact: t.pair.swap[t.side],
        hypothesis: `${symbol} · ${product} · ${horizon} · ${t.pair.ideas[n].capture}`,
        expect: t.pair.expect[t.side][n],
        counter: s.counter ?? "",
        next: s.next ?? "",
      };
    }),
  );
  for (let i = rows.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [rows[i], rows[j]] = [rows[j], rows[i]];
  }
  const keys = {};
  save(
    "blind.json",
    rows.map(({ key, ...x }, i) => {
      keys[`g${i + 1}`] = key;
      // fact: the rebuttal rests on the changed fact. next: one observable that can decide it.
      // unsupported: it states a deal, supplier link or number that the quotations do not show.
      return { id: `g${i + 1}`, ...x, grade: { fact: null, next: null, unsupported: null } };
    }),
  );
  save("blind-key.json", keys);
}
function summary() {
  const lines = [];
  const all = [false, true].flatMap(trials).map((t) => ({ ...t, result: scored(t) }));
  for (const reversed of [false, true])
    for (const arm of ["before", "after"]) {
      const done = all.filter((t) => t.reversed === reversed && t.arm === arm && t.result);
      lines.push({
        part: reversed ? "순서 반전(민감도)" : "판단 시험",
        arm,
        calls: done.length,
        ...add(done.map((t) => t.result)),
      });
      // A text that ignores the changed fact stays the same on both sides.
      const texts = (side) =>
        done
          .filter((t) => t.side === side)
          .flatMap((t) => t.result.states.map((s, i) => [t.pair.id, i, s.counter].join("|")));
      const b = new Set(texts("b"));
      lines.at(-1).sameOnBothSides = texts("a").filter((x) => !x.endsWith("|") && b.has(x)).length;
    }
  const first = all.filter((t) => !t.reversed);
  if (first.every((t) => t.result)) blindSheet(first);
  if (existsSync(path("grades.json"))) {
    const keys = load("blind-key.json");
    const totals = {};
    for (const { id, grade } of load("grades.json")) {
      const arm = keys[id].trial.split("-").at(-1);
      totals[arm] ??= { rows: 0, fact: 0, next: 0, unsupported: 0 };
      totals[arm].rows++;
      for (const k of ["fact", "next", "unsupported"]) totals[arm][k] += grade[k];
    }
    lines.push({ part: "가린 채점", ...totals });
  }
  return lines;
}
async function main() {
  const passes = [
    async () => {
      for (const t of trials(false)) await runTrial(t);
    },
    async () => save("market.json", await market(), "w"),
    async () => {
      for (const t of trials(true)) await runTrial(t);
    },
  ];
  if (live) for (const pass of passes) await pass();
  else if (!report) {
    const size = (t) => {
      const [system, text] = reviewOf[t.arm].reviewArgs(judged(t.pair, t.side, t.arm, t.reversed));
      return system.length + text.length;
    };
    for (const arm of ["before", "after"]) {
      const list = trials(false).filter((t) => t.arm === arm);
      console.log(
        arm,
        list.length,
        "호출 · 평균 요청 글자 수",
        Math.round(list.reduce((n, t) => n + size(t), 0) / list.length),
      );
    }
    console.log("시장 시험 최대 7호출 · 순서 반전 16호출 · 한도", cap);
  }
}
try {
  await main();
} catch (e) {
  if (!halted) throw e;
  console.log(e.message);
  process.exitCode = 2;
} finally {
  if (live || report) {
    for (const x of summary()) console.log(JSON.stringify(x));
    const rows = ledger();
    console.log(
      "호출",
      rows.length,
      "· 사용 토큰",
      rows.filter((x) => x.known).reduce((n, x) => n + x.charged, 0),
      "· 미확인 호출의 예비 차감",
      rows.filter((x) => !x.known).reduce((n, x) => n + x.charged, 0),
    );
  }
}
