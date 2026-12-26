import { blocked } from "../experts/analysis.mjs";
import { settings } from "../experts/db.mjs";
import { budget } from "../ops/plan.mjs";
import { selection } from "../runtime/config.mjs";
import { hash } from "../store.mjs";
import { evidence } from "./evidence.mjs";
import { observed } from "./inputs.mjs";
import { closed, combine, comparison, memory, rank, readLatest, screen } from "./rank.mjs";
import { regime, trackIncidents } from "./regime.mjs";
import { cleanSources, compareQuestion, publicPrompt, request } from "./research.mjs";
import { refresh, settled } from "./tape.mjs";

export function remember(db, arm, cut) {
  return memory(db, arm, cut)
    .sort(
      (a, b) =>
        Number(closed(a)) - Number(closed(b)) ||
        Number(a.checkDay > cut.slice(0, 10)) - Number(b.checkDay > cut.slice(0, 10)),
    )
    .slice(0, 14)
    .map(({ symbol, driver, cycle, theme, status, catalyst, invalidate, checkDay, rotation, growth }) => ({
      symbol,
      driver,
      cycle,
      theme,
      status,
      catalyst,
      invalidate,
      checkDay,
      rotation,
      growth,
    }));
}
export function storeArm(db, arm, slate, issued) {
  const before = new Map(memory(db, arm, issued).map((x) => [x.identity, x]));
  for (const x of slate.all) {
    const old = before.get(x.identity);
    const version = hash([
      x.status,
      x.mechanism,
      x.change,
      x.catalyst,
      x.checkDay,
      x.rotation,
      x.growth,
      x.invalidate,
      x.sourceKeys,
      x.whyBehind,
      x.whyNow,
      x.uncertainty,
      x.alternative,
    ]);
    x.first = old?.first ?? issued;
    if (old)
      x.original = old.original ?? {
        change: old.change,
        catalyst: old.catalyst,
        invalidate: old.invalidate,
        status: old.status,
      };
    x.firstShown = old?.firstShown ?? (slate.top.includes(x.identity) ? issued : null);
    x.revision = version;
    x.last = old?.revision === version ? old.last : issued;
    if (old?.revision === version && old.firstShown === x.firstShown) continue;
    db.run(
      "INSERT OR IGNORE INTO swing_revisions VALUES(?,?,?,?,?)",
      hash([arm, x.identity, issued, version]),
      arm,
      x.identity,
      issued,
      JSON.stringify(x),
    );
  }
}
function tagged(slate, refs) {
  for (const x of slate.all)
    x.sourceKeys = x.reasons
      .map((id) => {
        const r = refs.find((s) => s.id === id);
        return r?.revision || hash([r?.url, r?.fact]);
      })
      .sort();
  return slate;
}
export function reserve(db, id, arm, slate) {
  for (const x of slate.all)
    for (const n of [5, 21, 63, 126, 252])
      db.run("INSERT OR IGNORE INTO swing_marks VALUES(?,?,?,?,'waiting','{}')", id, arm, x.symbol, n);
}
function evidenceForRisks(rows, refs) {
  return rows.map((x) => ({
    ...x,
    reasons: x.reasons.filter((k) => refs.some((y) => y.id === k)),
    links: refs.filter((y) => x.reasons.includes(y.id)).map((y) => y.url),
    checked: refs.some((y) => x.reasons.includes(y.id) && y.proof?.status === "match"),
  }));
}
export async function investigate(db, cut, opts = {}) {
  const old = readLatest(db, cut);
  const day = settled(cut);
  if (!day) throw Error("unknown trading calendar");
  const candidates = screen(db, day);
  const question =
    publicPrompt(cut, remember(db, "I", cut)) +
    (candidates.followers.length
      ? "\n전체 시장 조사 뒤에만 대조할 보조 단서다. 테마 표본에서 상대적으로 뒤처진 기업이며 실제 사업 관계는 반드시 조사하라. 가격만으로 기업을 선정하지 말라. " +
        JSON.stringify(
          candidates.followers.map(({ symbol, group, leader, gap }) => ({
            symbol,
            group,
            leader,
            gap: +gap.toFixed(3),
          })),
        )
      : "") +
    (old?.incidents?.length
      ? "\n직전 공개 위험 중 변화가 있는지 별도 확인하라. " +
        JSON.stringify(old.incidents.map(({ key, cause, subject }) => ({ key, cause, subject })).slice(-6))
      : "") +
    (opts.focus ? `\n가장 중요한 미해결 공개 질문을 조사하라. ${JSON.stringify(opts.focus)}` : "");
  return request(db, opts.focus ? "search" : "market", cut, question, opts.run);
}
export async function publishIndependent(
  db,
  cut,
  result,
  {
    online = false,
    clock = () => new Date().toISOString(),
    verified,
    load,
    config = settings(),
    kind = "market",
    wide = false,
  } = {},
) {
  const { answer, receipt } = result;
  const id = hash(["v1", cut, receipt.experiment, kind]);
  const saved = db.get("SELECT body FROM swing_runs WHERE id=?", id);
  if (saved) return JSON.parse(saved.body);
  if (blocked([answer.headline, answer.expectation, answer.challenge, answer.gaps], config))
    throw Error("Private source in public analysis");
  const day = settled(cut);
  if (!day) throw Error("unknown trading calendar");
  const old = readLatest(db, cut);
  const refs = verified ?? (await evidence(answer, cut, online));
  const ids = new Set(cleanSources(answer, cut, config).map((x) => x.id));
  const sources = refs.filter((x) => ids.has(x.id));
  const ideas = answer.ideas.filter((x) => !blocked(x, config));
  const news = answer.risks.filter((x) => !blocked(x, config));
  const symbols = [...ideas.flatMap((x) => [x.symbol, x.leader]), ...news.flatMap((x) => x.symbols)];
  const fetched = online ? await refresh(db, cut, symbols, wide, load) : null;
  const m = regime(db, day),
    s = screen(db, day);
  const I = tagged(rank(db, ideas, sources, day, "I", config, s.strong), sources);
  const incidents = trackIncidents(old?.incidents || [], evidenceForRisks(news, sources), db, day);
  const issued = clock();
  const card = {
    id,
    kind,
    cut,
    issued,
    localDelivery: online,
    day,
    receipt,
    headline: answer.headline,
    expectation: answer.expectation,
    challenge: answer.challenge,
    sources,
    calendar: answer.calendar.filter((x) => sources.some((y) => y.id === x.source) && !blocked(x, config)),
    gaps: answer.gaps,
    fetched,
    market: m,
    priorMarket: old?.market?.state,
    incidents,
    arms: { I },
    screen: { ...s, strong: [...s.strong] },
    previous: old?.id,
  };
  db.tx(() => {
    storeArm(db, "I", I, issued);
    db.run(
      "INSERT INTO swing_runs VALUES(?,?,?,?,?)",
      id,
      cut,
      issued,
      receipt.experiment,
      JSON.stringify(card),
    );
    reserve(db, id, "I", I);
  });
  return card;
}
export function skipped(card, reason) {
  return { ...card, comparisonStatus: reason };
}
export async function augment(
  db,
  card,
  {
    input = observed(card.cut),
    paired = false,
    run,
    clock = () => new Date().toISOString(),
    config = settings(),
  } = {},
) {
  if (card.arms.S) return card;
  if (card.receipt.experiment !== selection().experiment) return skipped(card, "실험 설정이 달라 비교 보류");
  const { cut, day, sources } = card;
  const send = (prompt) => request(db, "insight", cut, prompt, run);
  const claims = input.claims;
  const prior = readLatest(db, cut);
  const applied = new Set(
    db
      .all("SELECT value FROM swing_runs,json_each(swing_runs.body,'$.used') WHERE issued<=?", cut)
      .map((x) => x.value),
  );
  const fresh = claims.filter((x) => !applied.has(x.revision));
  if (!fresh.length) return skipped(card, "새 전문가 단서 없음");
  if (budget(db, clock()).hold) return skipped(card, "사용량 확인 또는 일일 예산 대기");
  const packet = {
    sources,
    market: card.market,
    prior: remember(db, "I", cut),
    followers: card.screen.followers,
  };
  const extra = [...sources, ...fresh];
  const arms = { ...card.arms };
  if (paired) {
    const blind = await send(compareQuestion(cut, packet));
    arms.B = tagged(rank(db, blind.answer.ideas, sources, day, "I", config, card.screen.strong), sources);
  }
  const withPosts = await send(compareQuestion(cut, packet, fresh));
  arms.P = tagged(rank(db, withPosts.answer.ideas, extra, day, "P", config, card.screen.strong), extra);
  const base = arms.B ?? arms.I;
  const combined = combine(card.arms.I.all, arms.P.all);
  const personal = remember(db, "S", cut);
  const priorRefs = prior?.used || [];
  const updates = fresh.filter((x) => x.prior && priorRefs.includes(x.prior));
  let merged = combined;
  let commentary = withPosts.answer.headline;
  if ((personal.length || paired) && !budget(db, clock()).hold) {
    const judge = await send(
      compareQuestion(
        cut,
        {
          ...packet,
          privatePrior: personal,
          combined,
          updates,
          task: "두 판단을 종합하라. 기존 반증과 철회를 우선 검토하고 달라진 이유를 명시한다.",
        },
        fresh,
      ),
    );
    merged = combine(combined, judge.answer.ideas);
    commentary = judge.answer.headline;
  }
  arms.S = tagged(rank(db, merged, extra, day, "S", config, card.screen.strong), extra);
  const at = clock();
  const next = {
    ...card,
    arms,
    used: fresh.map((x) => x.revision),
    paired,
    comparison: comparison(base.all, arms.P.all),
    comparisonStatus: paired ? "동일 입력 짝 비교" : "일반 결합 · 인과 비교 제외",
    personalAt: at,
    commentary,
    privateRisks: withPosts.answer.risks.filter((x) => x.reasons.some((k) => fresh.some((y) => y.id === k))),
  };
  db.tx(() => {
    for (const [k, s] of Object.entries(arms))
      if (k !== "I") {
        storeArm(db, k, s, at);
        reserve(db, card.id, k, s);
      }
    db.run("UPDATE swing_runs SET body=? WHERE id=?", JSON.stringify(next), card.id);
  });
  return next;
}
