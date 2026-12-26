import { readFileSync } from "node:fs";
import { z } from "zod";
import { hash, type Source, source } from "../domain.ts";
import { dir, policy } from "../read.ts";
import { checks } from "./examples.ts";
import { files, load } from "./io.ts";
import { type Observation, observation } from "./types.ts";

const industries: Record<string, string> = {
  MSFT: "기업용 소프트웨어와 클라우드",
  ORCL: "데이터베이스와 클라우드",
  ADBE: "창작 소프트웨어",
  CRM: "고객관계 소프트웨어",
  NOW: "기업 업무 자동화",
  FCX: "구리 광산",
  NEM: "금 광산",
  NUE: "철강 생산",
  CAT: "건설·광산 장비",
  ETN: "전력 관리 장비",
  AMZN: "온라인 유통과 클라우드",
  AVGO: "통신 반도체와 인프라 소프트웨어",
};
const line = z.object({
  line: z.string(),
  unit: z.string().nullable(),
  value: z.number().nullable(),
  start: z.string().nullish(),
  sources: z.array(
    z.object({
      accepted_at: z.string().nullable(),
      form: z.string(),
      cik: z.string(),
      accession: z.string(),
    }),
  ),
});
const statement = z.object({
  symbol: z.string(),
  cut: z.iso.date(),
  known_at: z.iso.datetime({ offset: true }),
  basis: z.object({ facts: z.literal("as_of_known_at") }),
  observed: z.string(),
  periods: z.array(z.object({ end: z.iso.date(), lines: z.array(z.unknown()) })).min(2),
});
const ny = (ts: string) => new Date(ts).toLocaleDateString("sv-SE", { timeZone: "America/New_York" });
export function financial(raw: unknown): Observation {
  const r = statement.parse(raw);
  if (r.known_at.slice(0, 10) !== r.cut) throw Error("wrong cutoff");
  const [current, previous] = r.periods.slice(0, 2).map((p) => {
    const cells = ["Revenue", "Net Income (Loss)"].map((n) =>
      line.parse(p.lines.find((l) => (l as { line?: string }).line === n)),
    );
    const refs = cells
      .flatMap((l) => l.sources)
      .sort((a, b) => String(b.accepted_at).localeCompare(String(a.accepted_at)));
    if (
      !refs[0] ||
      cells.some(
        (l) =>
          l.unit !== "USD" ||
          l.value == null ||
          !l.sources.length ||
          !l.start ||
          !Number.isFinite(Date.parse(l.start)) ||
          Date.parse(p.end) - Date.parse(l.start) > 105 * 86400000 ||
          Date.parse(p.end) - Date.parse(l.start) < 76 * 86400000,
      ) ||
      refs.some(
        (x) =>
          !x.accepted_at ||
          !(Date.parse(x.accepted_at) <= Date.parse(r.known_at)) ||
          !/^10-(K|Q)$/.test(x.form) ||
          x.cik !== refs[0]?.cik,
      )
    )
      throw Error("non-comparable or amended");
    const [sales, profit] = cells.map((l) => Number(l.value));
    if (!sales || profit === undefined) throw Error("missing line");
    return {
      sales,
      profit,
      margin: (100 * profit) / sales,
      ref: refs[0],
      day: ny(String(refs[0].accepted_at)),
      end: p.end,
    };
  });
  if (
    !previous ||
    !current ||
    previous.ref.cik !== current.ref.cik ||
    previous.day >= current.day ||
    !(current.end > previous.end) ||
    Date.parse(current.end) - Date.parse(previous.end) > 105 * 86400000
  )
    throw Error("no prior");
  return observation.parse({
    id: `${r.symbol}-${current.end}`,
    group: industries[r.symbol],
    feed: "SEC",
    origin: current.ref.accession,
    observed: r.observed,
    day: current.day,
    issuer: r.symbol,
    digest: hash(raw),
    rights: "derived",
    supersedes: null,
    baselineSource: previous.ref.accession,
    url: `https://www.sec.gov/Archives/edgar/data/${Number(current.ref.cik)}/${current.ref.accession.replaceAll("-", "")}/${current.ref.accession}-index.html`,
    tags: ["상장사 분기 실적", "직전분기 비교", "계절성 미조정"],
    facts: (["sales", "profit", "margin"] as const).map((k, i) => ({
      metric: ["매출", "순이익", "순이익률"][i],
      axis: "earnings",
      unit: k === "margin" ? "%" : "USD",
      basis: "previous",
      now: current[k],
      prior: previous[k],
      baselineAsOf: previous.day,
    })),
  });
}
const g17 = z.object({
  header_verified: z.literal(true),
  day: z.iso.date(),
  url: z.url(),
  observed: z.string(),
  digest: z.string(),
  series: z.record(z.string(), z.tuple([z.number(), z.number(), z.number()])),
});
function industrial(raw: unknown) {
  const x = g17.parse(raw);
  const facts = Object.entries({
    "Business equipment": "기업용 장비",
    "Consumer goods": "소비재",
    Materials: "소재",
    Mining: "광업",
  }).map(([key, name]) => ({
    metric: `${name} 생산량 전월비`,
    axis: "market",
    unit: "%",
    basis: "previous",
    prior: null,
    baselineAsOf: null,
    now: x.series[key]?.[1],
  }));
  return observation.parse({
    id: `ip-${x.day}`,
    group: "미국 산업 생산",
    feed: "G17",
    origin: x.url,
    observed: x.observed,
    day: x.day,
    issuer: null,
    rights: "derived",
    digest: x.digest,
    url: x.url,
    supersedes: null,
    baselineSource: null,
    tags: ["수요 간접 지표", "지출 미확인"],
    facts,
  });
}
const categories: [RegExp, string][] = [
  [/quantum/i, "양자컴퓨팅"],
  [/drug|pharma|medical|healthcare/i, "의료·신약"],
  [/robot|humanoid/i, "로봇"],
  [/autonomous|self.driving/i, "자율주행"],
  [/agentic|ai agents?/i, "업무용 에이전트"],
  [/optics|optical/i, "광통신"],
  [/satellite/i, "위성통신"],
  [/launch service|spacecraft|moon base/i, "우주 발사"],
  [/manufactur|factory automation/i, "첨단 제조"],
  [/wireless|6g|5g/i, "무선통신"],
  [/cloud|data center|ai factor/i, "클라우드 설비"],
];
const actions: [RegExp, string][] = [
  [/awards?|contract|selected/i, "계약 또는 선정"],
  [/adopt|deploy|implementation|rollout/i, "채택 또는 배치 언급"],
  [/launch|introduce|release|unveil/i, "출시 언급"],
  [/partner|collaborat/i, "제휴"],
  [/expan/i, "확장 계획"],
  [/open.source|open (?:ai )?models?/i, "공개 모델 또는 오픈 소스"],
  [/multiyear|multi.year|long.term/i, "장기 협력 언급"],
  [/simulation tools|datasets/i, "시뮬레이션 또는 데이터셋"],
  [/AI factories/i, "AI 인프라 언급"],
  [/inference/i, "추론용 기술 언급"],
];
export function product(a: Source) {
  if (
    a.source === "nasa" &&
    (!/\b(?:awards?|selects|launch|launches|lands|arrives|completes|deploys|returns|achieves)\b/i.test(
      a.title,
    ) ||
      /to cover|media|coverage|briefing|teleconference|to (?:host|discuss|preview)|sets? (?:live|broadcast)/i.test(
        a.title,
      ))
  )
    return null;
  const s = `${a.title} ${a.summary}`;
  if (
    /editor.s note|correction|invites? media|media accreditation|sets coverage|coverage for|financial results/i.test(
      s,
    )
  )
    return null;
  const group = categories.find(([re]) => re.test(s))?.[1];
  const tags = actions.filter(([re]) => re.test(s)).map(([, tag]) => tag);
  if (!group || !tags.length) return null;
  return observation.parse({
    id: a.id,
    origin: a.url,
    group,
    tags: [...tags, "유료 전환 미확인"],
    feed: "product",
    issuer: null,
    rights: "derived",
    observed: a.observed,
    day: a.availableDay ?? a.day,
    digest: a.digest,
    url: a.url,
    supersedes: null,
    facts: [],
    baselineSource: null,
  });
}
export function gather() {
  const obs: Observation[] = [...checks],
    gaps: string[] = [];
  for (const folder of ["financials", "production"]) {
    for (const f of files(folder)) {
      try {
        let raw = load(`${folder}/${f}`);
        if (folder === "financials" && f === "MSFT-2026-03-31.json" && !Object.hasOwn(Object(raw), "basis")) {
          const receipt = statement.parse(load("pilot-receipt.json"));
          const original = statement.omit({ basis: true }).parse(raw);
          if (
            hash(original) !==
            hash(statement.omit({ basis: true }).parse({ ...receipt, observed: original.observed }))
          )
            throw Error("pilot mismatch");
          raw = load("pilot-receipt.json");
        }
        obs.push(folder === "financials" ? financial(raw) : industrial(raw));
      } catch (e) {
        gaps.push(`${f} ${e instanceof z.ZodError ? e.issues[0]?.path.join(".") : String(e)}`);
      }
    }
  }
  for (const f of files("inbox")) obs.push(observation.parse(load(`inbox/${f}`)));
  const original = readFileSync(new URL("sources.json", dir), "utf8");
  if (hash(original) !== policy.news) throw Error("G1 source mismatch");
  const old = source.array().parse(JSON.parse(original).rows);
  const used = new Map<string, number>();
  for (const a of old) {
    const item = product(a);
    if (!item) continue;
    const count = used.get(item.group) ?? 0;
    if (count < 2) {
      used.set(item.group, count + 1);
      obs.push(item);
    }
  }
  const unique = new Map<string, Observation>();
  for (const x of obs) {
    const old = unique.get(x.id);
    if (old && hash(old) !== hash(x)) throw Error(`conflicting event ${x.id}`);
    unique.set(x.id, x);
  }
  return {
    obs: [...unique.values()].sort((a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id)),
    gaps,
    old,
  };
}
