const priority = { order: 4, adoption: 3, trial: 2, interest: 1, unknown: 0 };
const known = (s) =>
  typeof s === "string" && !!s.trim() && !/^(미상|미확인|없음|모름|unknown|n\/a|확인 불가)[. ]*$/i.test(s);
export function priceState(x) {
  const p = x.price;
  if (!p || p[21].spy == null || p[5].spy == null || p.stale) return "판정 자료 부족";
  const lag = p[21].leader ?? p[21].group ?? p[21].spy;
  if (p[21].spy > 5 && p[5].spy > 2 && lag >= 0) return "기존 강세";
  if (p[21].spy < 0 && p[5].spy > 0 && x.route === "revival") return "조정 후 재점화 후보";
  if (lag < 0) return "비교 대상 대비 소외";
  return "소외 불명확";
}
export function assess(x, cut) {
  const state = priceState(x);
  const weak = ["weak", "withdrawn", "conflict", "expired"];
  const changed = weak.includes(x.shortState) || weak.includes(x.longState);
  const invalidated = weak.includes(x.shortState) && weak.includes(x.longState);
  const needs = [
    ["chain", "사업 연결"],
    ["change", "바뀐 사실"],
    ["next", "확인 사건"],
    ["invalid", "반증"],
    ["remaining", "남은 기대"],
    ["product", "제품"],
  ];
  const missing = needs.filter(([k]) => !known(x[k])).map(([, n]) => n);
  const direct = x.evidence.some((e) => e.proof?.status === "match");
  const corroborated = x.evidence.some((e) => e.proof?.status === "headline");
  const near = Date.parse(x.due + "T23:59:59Z") - Date.parse(cut);
  const sources = new Set(x.evidence.map((e) => new URL(e.url).hostname.replace(/^www\./, "")));
  const why = invalidated
    ? "두 기간 모두 약화 또는 종료"
    : weak.includes(x.shortState)
      ? "단기 전제 재검토"
      : missing.length
        ? "미확인 · " + missing.join(", ")
        : !x.evidence.length
          ? "기업 연결 자료 없음"
          : x.route === "follower" && x.symbol === x.leader
            ? "후발 기업 확인 필요"
            : state === "기존 강세" && !(x.renewed && x.prior)
              ? "이미 강한 종목 · 추가 촉매 확인 대기"
              : near < 0
                ? "촉매 기한 경과"
                : x.price?.stale
                  ? "시세 기준일 경과"
                  : "";
  const grades = [
    Number(!why),
    Number(known(x.change) && known(x.remaining)),
    Number(state === "비교 대상 대비 소외" || state === "조정 후 재점화 후보"),
    Number(near >= 0 && near <= 93 * 86400000),
    Number(known(x.advantage)),
    Number(direct || corroborated),
    priority[x.progress] ?? 0,
    Number(sources.size > 1),
  ];
  return {
    ...x,
    state,
    changed,
    reason: why,
    grades,
    proof: direct ? "본문 문구 일치" : corroborated ? "수집 제목 일치" : "원문 대조 대기",
    conditional:
      !direct || x.progress === "unknown" || state === "판정 자료 부족" || x.shortState === "watch",
  };
}
const axes = [
  "검토 가능 여부",
  "전파와 남은 기대",
  "선두 대비 여지",
  "확인 시점",
  "대안 비교",
  "근거 대조",
  "사업 진척",
  "출처 다양성",
];
function gap(a, b) {
  const i = a.grades.findIndex((v, n) => v !== b.grades[n]);
  return axes[i] ?? "주제·고객 분산과 최초 관측 순서";
}
export function swing({ cases, cut, previous = [] }) {
  const pool = cases.map((x) => assess(x, cut)),
    ranked = [],
    alerts = [];
  const top = [],
    ids = new Set(),
    events = new Set(),
    themes = new Set(),
    customers = new Set();
  const overlap = (x) =>
    Number(themes.has(x.theme)) + Number((x.customer && customers.has(x.customer)) || false);
  while (pool.length) {
    pool.sort((a, b) => {
      for (let i = 0; i < a.grades.length; i++)
        if (a.grades[i] !== b.grades[i]) return b.grades[i] - a.grades[i];
      return overlap(a) - overlap(b) || a.opened.localeCompare(b.opened) || a.link.localeCompare(b.link);
    });
    const x = pool.shift();
    if (x.changed && previous.includes(x.link)) alerts.push(x);
    if (ids.has(x.symbol)) x.reason ||= "동일 기업의 다른 가설";
    if (!x.reason && ids.size < 10) {
      ids.add(x.symbol);
      x.rank = ids.size;
      if (!events.has(x.cycle) && top.length < 3) {
        top.push(x);
        events.add(x.cycle);
        themes.add(x.theme);
        if (x.customer) customers.add(x.customer);
      } else x.reason = events.has(x.cycle) ? "같은 사건의 대안" : "상단 세 자리 밖";
    } else x.reason ||= "내부 열 자리 밖";
    ranked.push(x);
  }
  const next = ranked.find((x) => x.reason);
  const compare =
    next && top.length
      ? top.at(-1).symbol + " / " + next.symbol + " · " + next.reason + " · " + gap(top.at(-1), next)
      : "";
  return { top, ranked, alerts, compare };
}
