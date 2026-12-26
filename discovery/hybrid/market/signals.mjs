import { incident } from "../contracts.ts";
import { hash } from "../store.mjs";
import { samePublisher } from "./calendar.mjs";
import { et } from "./prices.mjs";

// Triage only. Topic matches are never used as evidence of revenue.
const topics = [
  [
    "금리·물가",
    /inflation|interest rates?|rate (?:cut|hike)|central bank|\b(?:fed|cpi|ppi|pce)\b|금리|물가|연준/i,
    "할인율과 차입 비용이 달라지는가",
  ],
  [
    "의약·의료",
    /\b(?:fda|drug|medic\w*|trial|biotech|therapy)\b|치료제|신약/i,
    "심사 단계가 승인·보험 적용과 처방으로 이어지는가",
  ],
  [
    "배터리·전력",
    /batter(?:y|ies)|lithium|power grid|electricity|solar|nuclear|전력|태양광|배터리/i,
    "상용 공급과 증설에 필요한 부품은 무엇인가",
  ],
  [
    "연산 인프라",
    /data cent(?:er|re)|datacenter|optical fiber|transceiver|\b(?:gpu|hbm\d*|chips?|semiconductor\w*)\b|데이터센터|반도체|광섬유|칩\s/i,
    "설비투자가 통신·냉각·전력 발주까지 이어지는가",
  ],
  [
    "에너지·원자재",
    /\b(?:oil|crude|gas|gold|copper|mining|fertilizer)\b|원유|석유|광물/i,
    "공급 변화와 수입 원가가 어느 산업으로 번지는가",
  ],
  [
    "소프트웨어",
    /software|ai agent|agentic|agentforce|소프트웨어|에이전트/i,
    "도입이 유료 사용과 반복 매출로 연결되는가",
  ],
  [
    "우주·항공",
    /space economy|satellite|rocket|spacecraft|aerospace|우주|위성/i,
    "발사 빈도와 부품 조달이 실제로 늘어나는가",
  ],
  [
    "신용·금융",
    /\b(?:banks?|credit|liquidity|debt)\b|신용|유동성/i,
    "자금 조달과 대출 공급에 제약이 생기는가",
  ],
];
export const topicsFor = (title) => topics.filter(([, re]) => re.test(title)).map(([name]) => name);
export const topicOf = (title) => topics.find(([, re]) => re.test(title))?.[0];
const shock =
  /\b(?:default(?:s|ed)?|bankrupt\w*|plung\w*|crash(?:es|ed)?|emergency|halts?|blackout|shutdown|outage|attack|shortage|collapse[sd]?|suspends?(?! (?:the )?waiting period)|surges?|breakthrough)\b|급락|비상|파산|부도|중단|돌파구/i;
const surprise = /\b(?:surprise|unexpected(?:ly)?)\b/i;
function urgent(text) {
  return (
    shock.test(text) ||
    (surprise.test(text) &&
      /rates?|inflation|guidance|earnings|tariffs?|exports?|defaults?|unemployment|bankrupt|cut|hike|ban|shutdown/i.test(
        text,
      ))
  );
}
const pressure =
  /restrict|export control|curbs?|retaliat|downgrade|higher than expected|below expectations|warns?|slump|delay|tariff|sanction|recall|수출.*규제|제한|관세|지연|둔화|제재/i;
const catalyst =
  /acceptance|acqui\w+|approval|commercializ|\b(?:launch\w*|approv\w*|contract\w*|opens?|expan\w*|breakthrough|orders|purchase order|invests?|partnership|rollout|capacity)\b|상용화|승인|수주|신기술|출시|증설|투자 확대/i;
const canonical = (url) => {
  try {
    const u = new URL(url);
    u.hash = "";
    for (const key of [...u.searchParams.keys()])
      if (/^(utm_|fbclid|gclid)/i.test(key)) u.searchParams.delete(key);
    return u.protocol === "https:" && !u.username && !u.password ? u.href : "";
  } catch {
    return "";
  }
};
export function assess(x) {
  const text = x.title;
  const topic = topicOf(text) ?? x.category ?? "기타";
  const question =
    topics.find(([name]) => name === topic)?.[2] ?? "새 수요의 규모와 실제 수혜 기업은 어디인가";
  const risk =
    x.level ??
    (urgent(text)
      ? 2
      : surprise.test(text) || x.route === "risk" || pressure.test(text) || topic === "금리·물가"
        ? 1
        : 0);
  const candidate = x.route === "discovery" || catalyst.test(text);
  const id = hash([x.url, x.articleId]).slice(0, 18);
  const request =
    candidate &&
    canonical(x.url) &&
    incident.safeParse({
      id: `pulse-${id}`,
      event: text.slice(0, 700),
      url: canonical(x.url),
      day: x.date || et(x.time).slice(0, 10),
    });
  return { ...x, risk, topic, question, incident: request?.success ? request.data : null };
}
export function exposure(x, path) {
  const direct =
    x.symbols?.includes(path.symbol) && x.title.toLowerCase().includes(path.product.toLowerCase());
  const infrastructure =
    !/lawsuits|protests|year in review/i.test(x.title) &&
    topicOf(path.product) === "연산 인프라" &&
    /data cent(?:er|re)|optical fiber|transceiver|데이터센터|광섬유/i.test(x.title) &&
    (catalyst.test(x.title) ||
      pressure.test(x.title) ||
      shock.test(x.title) ||
      /capex|guidance|demand|spending|수요/i.test(x.title));
  const credit =
    x.risk === 2 && x.topic === "금리·물가" && /financing|debt|차입|조달금리/i.test(path.seed ?? "");
  if (!direct && !infrastructure && !credit) return null;
  const reason = direct ? "기업·제품 직접 언급" : credit ? "차입 비용 노출" : "데이터센터 투자 공통 전제";
  return {
    path: path.id,
    symbol: path.symbol,
    reason,
    rotation: credit ? "단기 조달 만기와 금리 재설정" : "발주와 납기 변경 여부",
    growth: credit ? "이자 부담과 현금흐름" : "증설과 반복 수주 여부",
    invalid: credit ? "고정금리·만기 구조가 영향 차단" : "해당 제품과 고객의 투자 계획이 무관한 경우",
  };
}

export function fromDaily(view) {
  return (
    view?.news.map((n) => ({
      ...n,
      title: n.headline,
      time: n.time || null,
      available: view.recorded,
      source: "daily",
    })) ?? []
  );
}
export function storeSignals(db, items, cut) {
  const added = [];
  db.tx(() => {
    for (const x of items) {
      if (!x.title || [x.time, x.available].some((t) => t && !(Date.parse(t) <= Date.parse(cut)))) continue;
      const url = canonical(x.url);
      const revision = x.revision ?? "new";
      const target = canonical(x.replacesUrl);
      const editing = revision !== "new";
      let origin = x.origin ?? (url || x.articleId);
      const verified = editing && target && samePublisher(target, url) && x.proof?.status === "match";
      if (editing) {
        const root =
          verified &&
          db.get(
            "SELECT origin FROM latest_signals WHERE origin=? OR json_extract(body,'$.url')=? LIMIT 1",
            target,
            x.replacesUrl,
          );
        origin = root?.origin ?? `unconfirmed:${hash([target, url, x.quote])}`;
      }
      if (!origin) continue;
      const last = db.get("SELECT * FROM latest_signals WHERE origin=?", origin);
      const prev = last && JSON.parse(last.body);
      if (editing && prev?.unconfirmed) continue;
      const digest = hash([
        origin,
        revision,
        editing ? [url, x.quote] : x.source === "daily" ? x.date : x.title,
      ]);
      if (db.get("SELECT 1 FROM signals WHERE id=?", digest)) continue;
      // A rephrased model summary, stale article, or third-party correction cannot replace a source.
      if (
        prev &&
        !verified &&
        (editing ||
          x.source === "daily" ||
          prev.source === "daily" ||
          prev.closed ||
          Date.parse(x.available) < Date.parse(prev.available))
      )
        continue;
      const signal = assess(x);
      if (editing && (!verified || !prev)) {
        signal.risk = 1;
        signal.unconfirmed = true;
        signal.incident = null;
      }
      if (verified && prev) {
        signal.previous = prev.title;
        signal.closed = ["withdrawal", "resolution"].includes(revision);
        if (signal.closed) {
          signal.risk = 0;
          signal.incident = null;
        }
      }
      if (prev && !verified && prev.risk) signal.risk = Math.max(signal.risk, prev.risk);
      signal.links =
        signal.closed || signal.unconfirmed
          ? []
          : db
              .all("SELECT * FROM paths")
              .map((p) => exposure(signal, p))
              .filter(Boolean);
      db.run(
        "INSERT INTO signals VALUES(?,?,?,?,?,?)",
        digest,
        origin,
        last?.id ?? null,
        cut,
        signal.risk,
        JSON.stringify(signal),
      );
      if (last) {
        db.run(
          "UPDATE jobs SET status='superseded',lease=NULL WHERE json_extract(input,'$.signal')=? AND status IN ('ready','budget','running')",
          last.id,
        );
        db.run(
          "UPDATE market_actions SET status='superseded' WHERE json_extract(payload,'$.source')=? AND status='ready'",
          prev.url ?? null,
        );
      }
      added.push(digest);
    }
  });
  return added;
}
export function activeSignals(db) {
  const active = db
    .all("SELECT * FROM latest_signals ORDER BY observed DESC")
    .map((row) => ({ ...JSON.parse(row.body), id: row.id, observed: row.observed }));
  // Preserve the original observation and past briefings when triage changes.
  const paths = db.all("SELECT * FROM paths");
  for (const x of active) {
    if (!x.closed && !x.unconfirmed) {
      const linked = new Set((x.links ?? []).map((l) => l.path));
      x.links = [
        ...(x.links ?? []),
        ...paths
          .filter((p) => !linked.has(p.id))
          .map((p) => exposure(x, p))
          .filter(Boolean),
      ];
    }
    if (x.source === "feed" && x.risk === 2 && surprise.test(x.title) && !urgent(x.title)) {
      x.risk = 1;
      x.note = "단독 수식어 · 관찰로 하향";
    }
  }
  const resolved = new Set(
    active.filter((x) => x.previous).map((x) => hash([x.url, x.replacesUrl, x.quote])),
  );
  return active.filter((x) => !x.unconfirmed || !resolved.has(hash([x.url, x.replacesUrl, x.quote])));
}
export function routeReviews(db, signals) {
  let jobs = 0;
  db.tx(() => {
    for (const x of signals) {
      if (!x.links.length || !db.get("SELECT 1 FROM latest_signals WHERE id=?", x.id)) continue;
      for (const link of x.links) {
        const prior = db.get("SELECT job FROM revisions WHERE path=? ORDER BY seq DESC LIMIT 1", link.path);
        if (!prior) continue;
        jobs += db.queue(
          hash(["signal", x.id, link.path]),
          link.path,
          "deep",
          {
            job: prior.job,
            signal: x.id,
            market: { topic: x.topic, question: x.question, reason: link.reason, headline: x.title },
          },
          x.risk ? 90 : 30,
        );
      }
    }
  });
  return jobs;
}
// A syndicated title may be filed under both an industry and an event type.
function similar(a, b) {
  const words = (t) => new Set(t.toLowerCase().match(/[a-z0-9가-힣]{3,}/g) ?? []);
  const left = words(a),
    right = words(b);
  const shared = [...left].filter((w) => right.has(w)).length;
  return shared >= 4 && shared >= 0.6 * Math.min(left.size, right.size);
}
export function selectLeads(rows) {
  const leads = [];
  const preferred = (x) => Number(!!topicOf(x.title)) + Number(!!x.links?.length);
  const ranked = rows
    .filter((x) => x.incident && x.source !== "daily")
    .sort((a, b) => preferred(b) - preferred(a));
  for (const x of ranked) {
    if (leads.some((y) => (y.topic === x.topic && !!topicOf(x.title)) || similar(x.title, y.title))) continue;
    leads.push(x);
  }
  return leads;
}
