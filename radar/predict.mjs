import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { budgeted, routing, weekOf } from "./control.mjs";
import { horizons } from "./layers/forecast.mjs";
import { ny } from "./prices.mjs";
import { research } from "./research.mjs";
import { history, record } from "./store.mjs";
export const version = "2.0.0";
const hash = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
export function snapshot(cfg, forecast, universe) {
  const input = { forecast, universe };
  return { version, dataHash: hash(input), configHash: hash(cfg), input, settings: cfg };
}
export function question(f, options) {
  const table = f.rows.map((r) => [
    r.id,
    r.name,
    ...[r.rs, r.short, r.acc, r.leadership, r.emergence, r.opportunity].map((x) => +x.toFixed(1)),
  ]);
  return `미국 시장 미래 예측 실험. run_agent로 ${options.agents.join(", ")} 각각 정확히 1회 병렬 위임. 요약한 동일 자료를 전달하고 각자 2회 이내 조회, 짧은 독립 반론 포함. risk에는 다른 분석가 결론을 주지 마라. ${f.date} 미국 종가까지만 알려진 정보 사용. 이후 가격과 뉴스 금지. 공통 자료 [티커,이름,20일 SPY대비%p,5일 SPY대비%p,20일 상대강도 변화%p,현재 주도력,부상,가격기반 매력도] 섹터 11개 이후는 테마. 점수는 확률 아님. ${JSON.stringify(table)}
발행한 뉴욕 날짜 다음 거래일 종가부터 각각 5,20,60거래일 뒤까지 SPY 대비 상위로 예상하는 섹터 3개와 테마 1개, 종목 1개를 매 기간 선택. 섹터는 첫 11개 중 선택, 테마는 나머지 중 선택, 기업은 ${f.stocks.join(",")} 중 선택. 현재 20일 상위 ${f.baseline.join(",")} 외의 후보를 검토하되 억지로 넣지 마라. 근거는 공통 자료 티커와 지표로 명시. 근거 없는 미래 촉매는 조건부로만. 매매 지시 금지. 진입일은 거래일 데이터로 정하므로 날짜를 추정하거나 명시하지 마라. 3개 기간을 모두 포함하는 JSON 배열만 답하라. 각 객체는 {"h":5,"sector":["XLC","XLK","XLI"],"theme":"SMH","stock":"MSFT","thesis":"한국어 핵심 전망","reason":"근거와 반론","catalyst":"조건부 촉매","invalidation":"측정 가능한 무효화 조건"} 형식. 예시 티커를 실제 선택으로 대체하고 각 문구 100자 이내. 코드블록이나 부가 설명 금지.`;
}
export function parse(text, f) {
  const line = z.string().trim().min(2).max(400);
  const data = z
    .array(
      z.object({
        h: z.number(),
        sector: z.array(z.string()).length(3),
        theme: z.string(),
        stock: z.string(),
        thesis: line,
        reason: line,
        catalyst: line,
        invalidation: line,
      }),
    )
    .length(3)
    .parse(
      JSON.parse(
        text
          .trim()
          .replace(/^\x60{3}(?:json)?/, "")
          .replace(/\x60{3}$/, ""),
      ),
    );
  return horizons.map((h) => {
    const row = data.find((x) => x.h === h);
    const valid = (id, g) => f.rows.some((r) => r.id === id && r.group === g);
    if (
      !row ||
      new Set(row.sector).size !== 3 ||
      !row.sector.every((id) => valid(id, "sector")) ||
      !valid(row.theme, "theme") ||
      !f.stocks.includes(row.stock)
    )
      throw Error("invalid pick " + h);
    return row;
  });
}
export async function issue(db, id, cfg, results, universe, manual = false, invoke = research) {
  const f = results.forecast;
  if (!f || !cfg.v2?.enabled) return;
  const week = weekOf(ny());
  const old = history(db, id, "v2").find((c) => c.date === f.date);
  if (old) return old;
  const recent = history(db, id, "v2").find((c) => c.ai && c.date >= results.changes?.from);
  const route = routing(
    results.changes,
    manual || !history(db, id, "v2").some((c) => c.week === week && c.route.name === "forecast"),
    recent?.signals,
  );
  const options = cfg.v2.routes[route.name];
  const snap = snapshot(cfg, f, universe);
  const call = {
    date: f.date,
    week,
    route,
    version,
    dataHash: snap.dataHash,
    configHash: snap.configHash,
    signals: results.changes?.events.map((e) => e.id + "-" + e.phase) ?? [],
    quant: f.quant,
    baseline: f.baseline,
    opportunity: f.opportunity,
    universe: f.rows.map((r) => [r.id, r.group]),
  };
  if (!record(db, id, "v2-input", f.date, snap))
    throw Error("이미 진행 중이거나 중단된 전망입니다. v2-input 확인 필요");
  if (options) {
    const plan = { ...options, skills: cfg.v2.skills, agents: [...new Set(options.agents)] };
    try {
      if (plan.agents.length > 3 || !plan.agents.length) throw Error("route size");
      const prompt = question(f, plan);
      const result = await budgeted(
        db,
        { id, route: route.name, date: f.date, limits: cfg.v2.limits, options: plan },
        () => invoke(prompt, plan),
      );
      record(db, id, "v2-response", f.date, { prompt, result });
      if (!result.complete) throw Error("incomplete");
      call.ai = parse(result.answer, f);
      call.model = result.model;
      call.agents = plan.agents;
      call.sources = result.sources;
    } catch (e) {
      call.failure = /^(budget |incomplete|duplicate|route size)/.test(e.message)
        ? e.message
        : "invalid or unavailable";
      console.error("v2", call.failure);
    }
  }
  record(db, id, "v2", f.date, call);
  return call;
}
