import { followers } from "./followers.mjs";
export function universeAt(cut, rows) {
  return rows.filter(
    (r) =>
      Date.parse(r.received) <= Date.parse(cut) && (!r.from || r.from <= cut) && (!r.until || r.until > cut),
  );
}
export function industryGroups(rows) {
  const out = new Map();
  for (const { symbol, industry } of rows)
    if (industry) {
      if (!out.has(industry)) out.set(industry, new Set());
      out.get(industry).add(symbol);
    }
  return [...out].map(([name, s]) => ({
    name,
    id: "industry:" + name,
    group: "industry",
    members: [...s].sort(),
  }));
}
export function peerCandidates(input, cut) {
  const groups = input.groups.filter((g) => g.group === "industry" && g.members.length >= 4);
  return followers(
    input.prices,
    cut,
    groups.map((g) => ({ ...g, group: "theme" })),
  ).map((x) => ({ ...x, groupId: "industry:" + x.theme }));
}
