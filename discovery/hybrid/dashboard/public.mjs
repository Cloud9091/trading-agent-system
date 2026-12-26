import { sensitive } from "../../../radar/pages.mjs";
import { pct, pulse } from "../market/brief.mjs";
import { et } from "../market/prices.mjs";
import { subject } from "../market/pulse-brief.mjs";
import { label } from "../memory/watch.mjs";
import { esc as e, link } from "../report.mjs";

export function source(url, title) {
  try {
    const u = new URL(url);
    if (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      /\.[a-z]{2,}$/i.test(u.hostname) &&
      !/(?:\.local|\.internal|\.localhost)$/i.test(u.hostname)
    ) {
      u.search = "";
      u.hash = "";
      if (!sensitive(u.href)) return link(u.href, title);
    }
  } catch {}
  return e(title);
}
const list = (xs, f) => (xs ?? []).map((x) => `<div class="item">${f(x)}</div>`).join("");
const line = (label, value) => (value ? `<p><b>${label}</b>　${e(value)}</p>` : "");
const stamp = (x) => (x.time ? `${et(x.time)} ET` : x.day || x.date || "미정");

// Only market summaries and selected public evidence. No raw HTML, usage or local job payloads.
export function publicSections({ m, p, quote, leads, urgent, other, run, cases, next }) {
  const o = m?.opportunity;
  const news = (x) => `${source(x.url, x.title)}<small>${e(subject(x))} · ${e(stamp(x))}</small>`;
  const cal = m && (!p || m.cut > p.cut) ? m.calendar : p?.calendar;
  return {
    market:
      line("기대", m?.expectation) +
      line("우려", m?.concern) +
      line("다른 설명", m?.alternative) +
      list(m?.news, (x) => source(x.url, x.headline) + line("해석", x.impact)) +
      pulse({ market: { summary: quote } }),
    idea:
      (o
        ? `<h3>${source(o.sourceUrl, o.lead)}</h3>${line("수혜 경로", o.chain)}${line("1~3개월", o.rotation)}${line("3~12개월", o.growth)}${line("기각 조건", o.invalid)}`
        : "") +
      "<h3>산업 조사 요약</h3>" +
      list(
        run?.cases,
        (c) => line("판단", c.critic?.answer?.verdict) + line("다음 확인", c.critic?.answer?.next),
      ) +
      "<h3>추가 조사 후보</h3>" +
      list(leads, (x) => news(x) + line("확인할 점", x.question)),
    risk:
      "<p>제목과 가격으로 분류한 잠정 신호입니다. 원인과 영향은 추가 확인이 필요합니다.</p>" +
      (list(urgent, (x) => (x.source === "price" ? e(`${x.title} ${pct(x.value)}`) : news(x))) ||
        "긴급 분류 없음") +
      "<details><summary>관찰 중인 신호</summary>" +
      list(other, news) +
      "</details>",
    watch:
      list(cases, (c) => {
        const v = c.versions.at(-1);
        return `<h3>${e(c.p.symbol)} · ${e(c.p.product)}</h3>${line("1~3개월", label[v.edges.rotation.state])}${line("3~12개월", label[v.edges.growth.state])}${line("다음 확인", v.next)}`;
      }) || "추적 기업 없음",
    date:
      list(cal, (x) => source(x.url, x.title) + line(e(stamp(x)), x.status) + line("판단 조건", x.watch)) +
      list(m?.reviews, (x) => source(x.url, x.title) + line("발표 결과", x.actual)) +
      "<h3>기업 실적 예정일</h3>" +
      list(p?.companies, (x) => e(`${x.symbol}　${x.day}${x.due ? "　결과 확인 대기" : "　잠정"}`)),
    ops:
      line("다음 피드 · 한국 시각", next("pulse")) +
      line("최근 조회", p ? `${p.feedCount}건` : "대기") +
      line("수집 상태", p?.gaps?.length ? "일부 자료 미확인" : p ? "수집 완료" : "수집 대기"),
  };
}
