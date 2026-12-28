import { hash } from "../store.mjs";

const norm = (x) =>
  String(x ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
const arrived = (at, cut) => Number.isFinite(Date.parse(at)) && Date.parse(at) <= Date.parse(cut);
export function resolveBranches(event, catalog) {
  const seen = new Set();
  return (event.branches ?? []).map((branch, index) => {
    const terms = [branch.field, ...(branch.aliases ?? [])].map(norm).filter((x) => x.length >= 2);
    let sector,
      reason = "unmapped";
    for (const term of terms) {
      const matches = catalog.filter((x) => norm(x.name) === term);
      if (matches.length > 1) {
        reason = "ambiguous";
        break;
      }
      if (matches.length === 1) {
        sector = matches[0];
        break;
      }
    }
    // Fall back only to a unique whole word or a unique Korean category stem.
    // This maps an already generated question. It never filters events or issuers.
    let mapping = "exact";
    if (!sector && reason !== "ambiguous") {
      const tokens = [
        ...new Set(
          [branch.field, ...(branch.aliases ?? [])]
            .flatMap((x) => x.split(/\s+/).map(norm))
            .filter((x) => x.length >= 2),
        ),
      ];
      const whole = catalog.filter((x) => tokens.includes(norm(x.name)));
      const related = whole.length
        ? whole
        : catalog.filter((x) =>
            tokens.some((t) => /^[가-힣]{2,}$/.test(t) && norm(x.name).startsWith(t.slice(0, 2))),
          );
      if (related.length === 1) {
        sector = related[0];
        mapping = whole.length ? "word" : "tentative";
      }
      if (related.length > 1) reason = "ambiguous";
    }
    if (sector) {
      if (seen.has(sector.sectorId) || seen.size < 2) {
        seen.add(sector.sectorId);
        reason = "requested";
      } else {
        sector = undefined;
        reason = "deferred";
      }
    }
    const id = hash([event.eventKey, event.revision, branch.horizon, branch.question, branch.field]);
    return {
      ...branch,
      index,
      id,
      reason,
      mapping: sector ? mapping : null,
      sectorId: sector?.sectorId ?? null,
    };
  });
}
// get returns a dated observation, never a naked array. Stop the batch on an access error.
export async function collectSnapshot(catalog, branches, get) {
  const units = [],
    gaps = [],
    metadata = new Map();
  let at = catalog.at;
  const take = async (...args) => {
    const obs = await get(...args);
    if (!Number.isFinite(Date.parse(obs.at))) throw Error("no observation time");
    if (Date.parse(obs.at) > Date.parse(at)) at = obs.at;
    return obs.data;
  };
  for (const id of new Set(branches.map((b) => b.sectorId).filter(Boolean))) {
    try {
      const name = catalog.data.find((x) => x.sectorId === id)?.name;
      if (!name) continue;
      const symbols = [...new Set(await take("sector-stocks", id))];
      const fresh = symbols.filter((x) => !metadata.has(x) && /^[A-Z0-9][A-Z0-9.-]{0,19}$/.test(x));
      for (let i = 0; i < fresh.length; i += 150) {
        for (const m of await take("stock-meta", ...fresh.slice(i, i + 150))) metadata.set(m.symbol, m);
      }
      units.push({ id, name, members: symbols.map((symbol) => metadata.get(symbol) ?? { symbol }) });
      if (!symbols.length) gaps.push({ id, reason: "empty" });
    } catch (e) {
      gaps.push({ id, reason: String(e.status ?? "unavailable") });
      break;
    }
  }
  const body = { at, market: "US", source: "toss", version: hash(catalog.data), units, gaps };
  return { ...body, digest: hash(body) };
}
export function expandMembers(branch, baseline, snapshot, cut) {
  if (!snapshot || !arrived(snapshot.at, cut)) return { rows: [], gap: "missing-or-late" };
  const unit = snapshot.units.find((x) => x.id === branch.sectorId);
  if (!unit) return { rows: [], gap: branch.reason === "requested" ? "unavailable" : branch.reason };
  const known = new Set(baseline);
  const rows = unit.members.map((m) => {
    const listing = m.isinCode || [m.market, m.symbol, m.listDate || snapshot.at].join("/");
    const disposition =
      !m.status || !m.securityType
        ? "unknown"
        : m.status !== "ACTIVE" ||
            m.listDate > cut.slice(0, 10) ||
            (m.delistDate && m.delistDate <= cut.slice(0, 10))
          ? "inactive"
          : m.securityType === "DEPOSITARY_RECEIPT"
            ? "receipt"
            : m.securityType !== "STOCK"
              ? "instrument"
              : known.has(m.symbol)
                ? "known"
                : "unchecked";
    return { branch: branch.id, listing, symbol: m.symbol, disposition };
  });
  return { rows, gap: rows.length ? null : "empty" };
}
