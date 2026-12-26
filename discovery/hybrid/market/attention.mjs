import { id } from "../memory/cases.mjs";
import { et } from "./prices.mjs";

const avg = (a) => (a.length ? a.reduce((a, b) => a + b, 0) / a.length : null);
const median = (a) =>
  a.length
    ? avg(a.sort((a, b) => a - b).slice(Math.floor((a.length - 1) / 2), Math.floor(a.length / 2) + 1))
    : null;
const clean = (s) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\d]+/gu, " ")
    .trim();
const negative =
  /\b(miss(?:es)?|cut[s]?|drop[s]?|cancel\w*|fail\w*|recall\w*|lawsuit|halt\w*|delay\w*|lower\w*|loss|warn\w*)\b|취소|철회|실패/i;
export function mapToField(item, field) {
  const title = item.normalized ?? " " + clean(item.title) + " ";
  const match = (field.aliases ?? [])
    .concat(field.name)
    .some((k) => clean(k).length >= 3 && title.includes(" " + clean(k) + " "));
  const single =
    field.group === "industry" && item.symbols?.length === 1 && field.members.includes(item.symbols[0]);
  return match || single ? { negative: negative.test(item.title), basis: match ? "term" : "issuer" } : null;
}
export function panelFor(input, cut, graph) {
  const t = et(cut);
  const days = Object.keys(input.prices.SPY ?? {})
    .filter((d) => d < t.slice(0, 10) || (d === t.slice(0, 10) && t.slice(11) >= "16:00"))
    .sort();
  const seen = new Set(),
    articles = [],
    daysByStamp = new Map();
  for (const a of input.attentionFeed ?? input.articles ?? []) {
    if (![a.time, a.observed, a.available].every((s) => Date.parse(s) <= Date.parse(cut))) continue;
    const hour = Math.floor(Date.parse(a.time) / 3600000);
    if (!daysByStamp.has(hour)) daysByStamp.set(hour, et(a.time));
    const stamp = daysByStamp.get(hour);
    const session = days.find(
      (d) => d > stamp.slice(0, 10) || (d === stamp.slice(0, 10) && stamp.slice(11) < "16:00"),
    );
    const k = a.origin || clean(a.title.split(" - ")[0]);
    if (!session || seen.has(k)) continue;
    seen.add(k);
    articles.push({ ...a, session, normalized: " " + clean(a.title) + " " });
  }
  const fields = new Map(input.groups.map((g) => [g.name, g]));
  for (const e of graph.edges
    .filter((e) => e.node && e.state === "open")
    .sort((a, b) => a.observed.localeCompare(b.observed))) {
    const n = e.node,
      old = fields.get(n.name);
    if (!old || old.group === "dynamic")
      fields.set(n.name, {
        ...n,
        group: "dynamic",
        id: "dynamic:" + n.name,
        members: [...new Set(n.symbols)].sort(),
      });
    else fields.set(n.name, { ...old, aliases: n.aliases });
  }
  const version = id([input.panel, days.at(-1), articles.map((a) => [a.session, a.title])]);
  return { ...input, days, fields: [...fields.values()], articles, version, cut };
}
export function observeField(field, panel) {
  const { days, articles, prices, amounts = {}, version } = panel;
  const end = days.at(-1),
    recent = days.slice(-5),
    base = days.slice(-25, -5);
  const ret = (s, n, i = 0) => {
    const a = prices[s]?.[days.at(-1 - i - n)],
      b = prices[s]?.[days.at(-1 - i)];
    return a > 0 && b > 0 ? 100 * (b / a - 1) : null;
  };
  const rows = field.members.map((s) => {
    const dv = days.slice(-25).map((d) => amounts[s]?.[d]);
    const ratio =
      dv.length === 25 && dv.every((x) => x > 0) ? avg(dv.slice(-5)) / avg(dv.slice(0, -5)) : null;
    return {
      s,
      ratio,
      prev: ret(s, 5, 5),
      ...Object.fromEntries([5, 20, 21, 63].map((n) => [n, ret(s, n)])),
    };
  });
  const valid = rows.filter((x) => [x[5], x.prev, x.ratio].every(Number.isFinite));
  function participation(a) {
    if (a.length < 2 || ret("SPY", 5) === null || ret("SPY", 5, 5) === null) return { flow: null };
    const ratio = median(a.map((x) => x.ratio));
    const breadth = avg(a.map((x) => +(x[5] > ret("SPY", 5))));
    const delta = breadth - avg(a.map((x) => +(x.prev > ret("SPY", 5, 5))));
    return { ratio, breadth, delta, flow: ratio > 1 && delta > 0 };
  }
  const flow = participation(valid);
  const leader = valid.sort((a, b) => b[5] - a[5])[0];
  const stripped = participation(valid.slice(1));
  const counts = (window) => {
    const all = articles.filter((a) => window.includes(a.session));
    const hits = all.map((a) => mapToField(a, field)).filter(Boolean);
    return {
      total: all.length,
      days: new Set(all.map((x) => x.session)).size,
      count: hits.length,
      negative: hits.filter((x) => x.negative).length,
    };
  };
  const a = counts(recent),
    b = counts(base);
  const press =
    a.days === 5 && b.days === 20
      ? a.count > b.count / 4 && a.count / a.total > b.count / b.total && a.count > a.negative
      : null;
  const rel = {};
  for (const n of [5, 20, 21, 63]) {
    const values = rows.map((x) => x[n]).filter(Number.isFinite);
    rel[n] =
      values.length && values.length === rows.length && ret("SPY", n) != null
        ? avg(values) - ret("SPY", n)
        : null;
  }
  const basket = id([field.group, field.id, [...field.members].sort()]);
  return {
    name: field.name,
    group: field.group,
    fieldId: field.id,
    session: end ?? "missing",
    basket,
    panel: version,
    id: id([basket, version, "att1"]),
    members: field.members,
    valid: valid.length,
    total: rows.length,
    ...flow,
    leader: leader?.s,
    withoutLeader: stripped.flow,
    concentrated: flow.flow === true && stripped.flow === false,
    press,
    recent: a,
    base: b,
    rel,
    lead: null,
  };
}
export function transition(old, x) {
  const phase =
    x.lead === true
      ? old?.lead
        ? "주도 확인"
        : "주도 진입"
      : x.press && x.flow
        ? "확산"
        : x.press || x.flow
          ? "초기"
          : x.flow == null || x.press == null
            ? "미확인"
            : old?.lead || old?.phase === "소화 관찰"
              ? "소화 관찰"
              : "아직 반응 없음";
  return { ...x, phase, revival: old?.phase === "소화 관찰" && (x.press || x.flow) === true };
}
export function observeAll(panel, history = []) {
  const rows = panel.fields.map((f) => observeField(f, panel));
  for (const kind of new Set(rows.map((x) => x.group))) {
    const peers = rows
      .filter((x) => x.group === kind && x.total > 0 && x.rel[20] != null)
      .sort((a, b) => b.rel[20] - a.rel[20] || a.fieldId.localeCompare(b.fieldId));
    if (peers.length >= 10)
      peers.forEach((x, i) => {
        x.lead = i < Math.floor(peers.length / 5) && x.rel[20] > 0;
      });
  }
  return rows.map((x) =>
    transition(
      history.findLast((h) => h.basket === x.basket && h.session === panel.days.at(-2)),
      x,
    ),
  );
}
export function tracePropagation(paths, history, sessions) {
  const index = new Map(sessions.map((s, i) => [s, i]));
  const first = (name, axis, start) =>
    history.find((x) => x.name === name && x[axis] === true && x.session >= start)?.session;
  return paths
    .filter((p) => p.length > 1)
    .map((p) => {
      const e = p.at(-1),
        start = p[0].expectation?.date ?? "";
      const delays = {};
      for (const k of ["press", "flow", "lead"]) {
        const a = first(e.from, k, start),
          b = first(e.to, k, start);
        const lo = Math.min(index.get(a), index.get(b)),
          hi = Math.max(index.get(a), index.get(b));
        const continuous =
          Number.isFinite(lo) &&
          sessions
            .slice(lo, hi + 1)
            .every((d) =>
              [e.from, e.to].every((n) =>
                history.some((x) => x.session === d && x.name === n && x[k] != null),
              ),
            );
        delays[k] = continuous ? index.get(b) - index.get(a) : null;
      }
      const a = history.findLast((h) => h.name === e.from),
        b = history.findLast((h) => h.name === e.to);
      return {
        root: e.root,
        from: e.from,
        to: e.to,
        delays,
        shared: a?.members.filter((s) => b?.members.includes(s)) ?? [],
      };
    });
}
