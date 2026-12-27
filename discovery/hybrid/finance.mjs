import { loadSettings, resolvePaths } from "../../dist/config/index.js";
import { TauricClient } from "../../dist/data/tauric/client.js";
import { numbers } from "../v12/evidence.ts";
import { memo } from "./store.mjs";
export function candidates(firms) {
  const unique = new Map();
  for (const f of firms) {
    if (/^[A-Z]{1,5}(?:[.-][A-Z])?$/.test(f.symbol) && !unique.has(f.symbol)) unique.set(f.symbol, f);
  }
  return [...unique.values()].slice(0, 2);
}
export async function checkCompany(f, cut, online, asOf) {
  const symbol = f.symbol;
  if (!/^[A-Z]{1,5}(?:[.-][A-Z])?$/.test(symbol)) throw Error("invalid ticker");
  try {
    const data = await memo(["statements", symbol, cut, ...(asOf ? [asOf] : [])], online, async () => {
      const config = await loadSettings(process.env, { paths: resolvePaths() });
      if (!config.tauricKey) throw Error("missing key");
      const known_at = new Date(
        Math.min(Date.now(), asOf ? Date.parse(asOf) : Infinity, Date.parse(`${cut}T23:59:59Z`)),
      ).toISOString();
      const client = new TauricClient({ apiKey: config.tauricKey });
      const r = await client.statement(
        symbol,
        { statement: "income_statement", period_type: "quarterly", limit: 4, known_at },
        { signal: AbortSignal.timeout(18000) },
      );
      if (
        r.point_in_time?.basis?.facts !== "as_of_known_at" ||
        Date.parse(r.point_in_time.known_at) !== Date.parse(known_at)
      )
        throw Error("cutoff");
      const rows = r.data.map((p) => ({
        end: p.period_end,
        lines: p.lines
          .filter((l) => ["Revenue", "Net Income (Loss)"].includes(l.line))
          .map((l) => ({
            line: l.line,
            value: l.value,
            unit: l.unit_as_filed,
            start: l.period?.start,
            sources: l.sources.map(({ cik, accepted_at, form, accession }) => ({
              cik,
              accepted_at,
              form,
              accession,
            })),
          })),
      }));
      return { known_at, at: new Date().toISOString(), rows };
    });
    const values = numbers(data.rows, data.known_at);
    return {
      ...f,
      values,
      ...(asOf ? { knownAt: data.known_at } : {}),
      at: data.at,
      status: values ? "ok" : "not-comparable",
    };
  } catch (e) {
    return { ...f, values: null, status: e.kind ?? "unavailable" };
  }
}
export async function checkSection(c, companies, cut, online) {
  const target =
    /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/(\d+)\/(\d{10})(\d{2})(\d{6})\/[^/]+$/i.exec(c.url);
  if (!target) return null;
  const [, filer, head, year, tail] = target;
  const firm = companies.find((x) => x.values && Number(x.values.current.cik) === Number(filer));
  if (!firm) return null;
  const accession = [head, year, tail].join("-");
  const section = /Item\s*2|md&a|management.s discussion/i.test(c.locator)
    ? "mdna"
    : /item\s*1a|risk factors/i.test(c.locator)
      ? "risk_factors"
      : /10-k/i.test(c.locator)
        ? "business"
        : null;
  if (!section) return null;
  const { match } = await import("./documents.mjs");
  const { hash } = await import("../domain.ts");
  try {
    return await memo(["sec-section", firm.symbol, accession, section, cut, c.quote], online, async () => {
      const config = await loadSettings(process.env, { paths: resolvePaths() });
      if (!config.tauricKey) throw Error("missing key");
      const known_at = new Date(Math.min(Date.now(), Date.parse(`${cut}T23:59:59Z`))).toISOString();
      const client = new TauricClient({ apiKey: config.tauricKey });
      let after,
        body = "";
      for (let i = 0; i < 3; i++) {
        const page = await client.filingSection(
          { symbol: firm.symbol, accession, section },
          { known_at, ...(after ? { after } : {}) },
          { signal: AbortSignal.timeout(16000) },
        );
        if (
          !page.content ||
          page.state !== "available" ||
          page.accession !== accession ||
          Number(page.cik) !== Number(filer) ||
          Date.parse(page.point_in_time.known_at) !== Date.parse(known_at) ||
          !(Date.parse(page.accepted_at) <= Date.parse(known_at))
        )
          return null;
        body += page.content;
        const at = match([body], c.quote);
        if (at)
          return {
            status: "match",
            via: "Tauric",
            kind: page.form,
            section,
            accession,
            url: page.url,
            at,
            checked: new Date().toISOString(),
            digest: hash(body),
          };
        after = page.next_cursor;
        if (!after) break;
      }
      return null;
    });
  } catch {
    return null;
  }
}
