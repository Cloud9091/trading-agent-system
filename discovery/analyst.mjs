// Optional isolated role. Send only an allowlist of derived category labels.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { loadSettings, resolvePaths } from "../dist/config/index.js";
import { research } from "../radar/research.mjs";
import { classify, hash, source } from "./domain.ts";

const root = new URL("../evaluation/g1/", import.meta.url);
const runId = readFileSync(new URL("CURRENT", root), "utf8").trim();
if (!/^[0-9a-f]{64}$/.test(runId)) throw Error("invalid run");
const output = new URL(`${runId}/`, root);
const feed = readFileSync(new URL("sources.json", root), "utf8");
if (hash(feed) !== JSON.parse(readFileSync(new URL("watch.json", output))).policy.news)
  throw Error("freeze before research");
const input = JSON.parse(feed);
const tags = [
  [/gigawatt|\bGW\b/i, "GW 규모 언급"],
  [/contract|awards?/i, "조달"],
  [/inference/i, "추론"],
  [/autonomous/i, "자율화"],
  [/cloud/i, "클라우드"],
  [/production|manufacturing/i, "제조"],
  [/power|energy/i, "전력"],
  [/partnership|collaborat/i, "협업"],
  [/research/i, "연구"],
  [/expand/i, "확장"],
  [/physical/i, "물리"],
  [/commercial/i, "상용"],
  [/launch/i, "출시·발사"],
  [/satellite/i, "위성"],
  [/lunar|moon/i, "달"],
  [/platform/i, "플랫폼"],
];
const seen = new Set();
let rows = [];
const audit = process.argv.includes("--audit");
const productTags = [
  [/agreement|partnership|together|commitment/i, "제휴"],
  [/gigawatt|GW\b/i, "전력 규모"],
  [/optics|optical|fiber/i, "광학"],
  [/off.the.shelf|pluggable/i, "모듈"],
  [/safety/i, "안전"],
  [/opensource|open.source/i, "오픈소스"],
  [/reference design/i, "참조 설계"],
  [/chip|silicon|memory/i, "반도체"],
  [/private mission/i, "민간 임무"],
  [/power grid|grid asset|electricity/i, "전력망"],
  [/robot/i, "로봇"],
  [/contract|award/i, "계약"],
  [/collaborat/i, "협력"],
  [/launch service/i, "발사 서비스"],
  [/toolkit|software/i, "소프트웨어"],
  [/telecom|network/i, "통신"],
  [/satellite data/i, "위성 데이터"],
  [/target range/i, "정책금리"],
  [/lab\b/i, "실험실"],
  [/buildout|build |deploy/i, "구축"],
  [/export control/i, "수출 규제"],
  [/factory|factories/i, "공장"],
  [/accelerat/i, "가속 기술"],
];

for (const raw of input.rows
  .map((r) => source.parse(r))
  .sort((a, b) => hash(a.id).localeCompare(hash(b.id)))) {
  const m = classify(raw).routes.find((r) => !seen.has(r.key));
  if (!m || raw.availableDay > input.end) continue;
  seen.add(m.key);
  rows.push({
    id: raw.id,
    key: m.key,
    fields: [
      raw.source,
      m.event,
      ...tags.filter(([p]) => p.test(`${raw.title} ${raw.summary}`)).map(([, k]) => k),
    ],
  });
}
if (audit) {
  const id = readFileSync(new URL("CURRENT", root), "utf8");
  if (!/^[0-9a-f]{64}$/.test(id)) throw Error("invalid selection");
  const cohort = JSON.parse(readFileSync(new URL(`${id}/audit.json`, root)));
  rows = cohort.map((x) => {
    const raw = input.rows.find((r) => r.id === x.id);
    const rule = classify(raw).routes.find((r) => r.key === x.rule);
    return {
      id: raw.id,
      key: rule.key,
      fields: [
        raw.source,
        rule.event,
        ...[...tags, ...productTags].filter(([p]) => p.test(`${raw.title} ${raw.summary}`)).map(([, k]) => k),
        "검증할 전제",
        rule.demand,
        rule.via,
      ],
    };
  });
}
const open = process.argv.includes("--open");
if (open) {
  const labels = [
    [/optics|optical/i, "광통신"],
    [/fiber/i, "광섬유"],
    [/storage infrastructure/i, "저장 인프라"],
    [/virtual twin/i, "가상 시뮬레이션"],
    [/space weather/i, "우주 기상 관측"],
    [/telecommunications/i, "통신 네트워크"],
    [/manufacturing/i, "제조"],
    [/semiconductor/i, "반도체 생산"],
    [/game[s ]/i, "게임 그래픽"],
    [/energy/i, "에너지"],
    [/export control/i, "수출 통제"],
    [/chip design/i, "칩 설계"],
    [/mars/i, "화성"],
    [/fab[s ]/i, "팹"],
    [/partnership/i, "전략 제휴"],
    [/technology campus/i, "기술 단지"],
    [/power systems/i, "전력 시스템"],
    [/national security/i, "국가안보"],
  ];
  const topics = new Set();
  rows = [];
  for (const raw of input.rows) {
    if (classify(raw).kind !== "unmapped" || raw.availableDay > input.end) continue;
    const terms = labels.filter(([p]) => p.test(raw.title)).map(([, k]) => k);
    if (!terms.length || topics.has(terms.join())) continue;
    topics.add(terms.join());
    rows.push({
      id: raw.id,
      key: "open",
      fields: [raw.source, ...terms, ...tags.filter(([p]) => p.test(raw.summary)).map(([, k]) => k)],
    });
    if (rows.length >= 10) break;
  }
}
const config = await loadSettings(process.env, { paths: resolvePaths() });
if (config.model?.provider !== "chatgpt") throw Error("Requires configured ChatGPT session");
const field = z.string().trim().min(3).max(180);
const shapes = {
  propose: z.strictObject({ n: z.int(), bottleneck: field, check: field }),
  critic: z.strictObject({ n: z.int(), weak: field, disprove: field }),
};
const all = rows;
for (let cursor = 0; cursor < all.length; cursor += 12) {
  rows = all.slice(cursor, cursor + 12);
  for (const role of audit ? ["critic"] : ["propose", "critic"]) {
    const instructions =
      role === "propose"
        ? '각 사건에서 2~3차 수혜로 이어질 수 있는 구체적인 하위 산업과 병목 경로 하나, 확인할 사업 증거를 작성. [{"n":1,"bottleneck":"...","check":"..."}]'
        : '독립 반론 검토자다. 각 사건에서 하류 공급자 매출이 늘지 않을 가장 강한 반론과 빠르게 관찰할 반증을 작성. [{"n":1,"weak":"...","disprove":"..."}]';
    const template = open
      ? instructions
      : instructions.replace(
          "구체적인 하위 산업과 병목 경로 하나, 확인할",
          "구체적 병목 경로 하나와 추가 확인할",
        );
    const prompt =
      "기술·산업 시나리오 점검. 도구·외부정보·에이전트·시세·투자추천 금지. 주어진 추상 분류는 미검증 가설뿐이다. 수치·고유명사를 지어내지 말고 조건부 한국어로 각 필드 65자 이내, 입력 전체를 빠짐없이 순서대로 JSON 배열만 출력. " +
      template +
      "\n" +
      JSON.stringify(rows.map(({ fields }, i) => [i + 1, ...fields]));
    const key = hash([prompt, config.model.model, rows.map((x) => x.id)]);
    const file = new URL(`${(audit ? "audit-" : open ? "open-" : "") + role}-${key}.json`, output);
    if (existsSync(file)) continue;
    if (process.argv.includes("--cache-only")) throw Error(`uncached prompt ${role}`);
    const result = await research(prompt, { agents: [], tokens: 12000, minutes: 1, summary: true });
    if (!result.complete) throw Error(`Model unavailable ${result.status}`);
    const data = z
      .array(shapes[role])
      .length(rows.length)
      .parse(JSON.parse(result.answer.slice(result.answer.indexOf("["), result.answer.lastIndexOf("]") + 1)));
    if (!data.every((x, i) => x.n === i + 1)) throw Error("mismatched role ids");
    const report = {
      runId,
      key,
      role,
      model: result.model,
      usage: result.usage,
      ms: result.ms,
      rows: rows.map((r, i) => ({ ...r, answer: data[i] })),
    };
    writeFileSync(file, JSON.stringify(report, null, 2), { mode: 0o600, flag: "wx" });
    console.log(role, result.model, rows.length, result.ms, result.usage);
  }
}
