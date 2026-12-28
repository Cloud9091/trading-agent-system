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
// Requests in one investigation share a refusal latch and in-memory section pages.
async function dataClient(fetch = globalThis.fetch) {
  const config = await loadSettings(process.env, { paths: resolvePaths() });
  if (!config.tauricKey) throw Error("missing key");
  return new TauricClient({ apiKey: config.tauricKey, fetch });
}
export function filingAccess({ send, client = dataClient, cache = memo } = {}) {
  const access = stopOnRefusal(send);
  return Object.assign(access, {
    pages: new Map(),
    cache,
    client: () => client(access.fetch),
  });
}
export async function checkCompany(f, cut, online, asOf, access = { cache: memo, client: dataClient }) {
  const symbol = f.symbol;
  if (!/^[A-Z]{1,5}(?:[.-][A-Z])?$/.test(symbol)) throw Error("invalid ticker");
  try {
    const data = await access.cache(
      ["statements", symbol, cut, ...(asOf ? [asOf] : [])],
      online,
      async () => {
        const known_at = new Date(
          Math.min(Date.now(), asOf ? Date.parse(asOf) : Infinity, Date.parse(`${cut}T23:59:59Z`)),
        ).toISOString();
        const client = await access.client();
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
      },
    );
    const values = numbers(data.rows, data.known_at);
    // The issuer mapping is useful even when the periods cannot be compared.
    const ciks = new Set(
      data.rows.flatMap((r) => r.lines.flatMap((l) => l.sources.map((x) => Number(x.cik)))).filter(Boolean),
    );
    return {
      ...f,
      values,
      ...(ciks.size === 1 ? { cik: [...ciks][0] } : {}),
      ...(asOf ? { knownAt: data.known_at } : {}),
      at: data.at,
      status: values ? "ok" : "not-comparable",
    };
  } catch (e) {
    return { ...f, values: null, status: access.reason || e.kind || "unavailable" };
  }
}
// Exhibits and notes are other documents or items. They never stand in for the business section.
const excluded = /(?:\b8[\s-]?k\b|\bitem\s*\d+\.\d+|exhibit|\bex-?\d|첨부|주석|\bnotes?\b)/i;
function formOf(locator) {
  const form = /\b10[\s-]?([kq])\b(\/a\b)?/i.exec(locator);
  return form ? `10-${form[1]}${form[2] ?? ""}`.toUpperCase() : null;
}
export function sectionOf(locator) {
  if (excluded.test(locator) || (locator?.match(/\bitem\s*\d+/gi)?.length ?? 0) > 1) return null;
  const form = formOf(locator);
  const item = /\bitem\s*(\d+[a-z]?)\b/i.exec(locator)?.[1].toUpperCase();
  if (item) {
    if (item === "1A") return "risk_factors";
    if (item === "2" && !form?.startsWith("10-K") && !/part\s+II\b/i.test(locator)) return "mdna";
    if (item === "7" && !form?.startsWith("10-Q")) return "mdna";
    if (item === "1" && !form?.startsWith("10-Q")) return "business";
    return null;
  }
  if (/md&a|management.s discussion/i.test(locator)) return "mdna";
  if (/risk factors/i.test(locator)) return "risk_factors";
  if (/\bbusiness\b/i.test(locator) && !form?.startsWith("10-Q")) return "business";
  return null;
}
// The locator is what a model wrote. The file name in the address says which document it read.
export function filingDocument(address) {
  const found =
    /^https:\/\/www\.sec\.gov\/(?:ix\?doc=\/)?Archives\/edgar\/data\/(\d+)\/(\d{10})(\d{2})(\d{6})\/([^/?#]+)(?:[?#].*)?$/i.exec(
      address ?? "",
    );
  if (!found) return null;
  const [, filer, head, year, tail, name] = found;
  return { filer: Number(filer), accession: [head, year, tail].join("-"), name: name.toLowerCase() };
}
// Read a section page by page, but only from the very document that the quotation names.
export async function readSection(target, quote, known_at, pageOf) {
  const { match } = await import("./documents.mjs");
  const { hash } = await import("../domain.ts");
  let after,
    form,
    body = "";
  for (let i = 0; i < 3; i++) {
    const page = await pageOf(after);
    if (
      !target.section ||
      page.section !== target.section ||
      !/^10-[KQ](?:\/A)?$/.test(page.form) ||
      (target.form && page.form !== target.form) ||
      (target.locator && sectionOf(`${page.form} ${target.locator}`) !== target.section) ||
      (form && form !== page.form) ||
      !page.content ||
      page.state !== "available" ||
      page.accession !== target.accession ||
      Number(page.cik) !== target.filer ||
      Date.parse(page.point_in_time.known_at) !== Date.parse(known_at) ||
      !(Date.parse(page.accepted_at) <= Date.parse(known_at))
    )
      throw Error("section mismatch");
    // An exhibit shares the accession of its filing. Only the file name tells them apart.
    const source = filingDocument(page.url);
    if (
      !source ||
      source.filer !== target.filer ||
      source.accession !== target.accession ||
      source.name !== target.name
    )
      throw Error("document mismatch");
    form = page.form;
    body += page.content;
    const at = match([body], quote);
    if (at)
      return {
        status: "match",
        via: "Tauric",
        kind: page.form,
        accession: target.accession,
        url: page.url,
        at,
        checked: new Date().toISOString(),
        digest: hash(body),
      };
    after = page.next_cursor;
    if (!after) break;
  }
  return { status: "unavailable", reason: after ? "공시 항목 일부만 확인" : "공시 항목에 문구 없음" };
}
// A refusal ends the request here, before the client's own waiting and asking again.
export function stopOnRefusal(send = globalThis.fetch) {
  const state = { reason: "" };
  state.fetch = async (...request) => {
    if (state.reason) throw Error(state.reason);
    const response = await send(...request);
    if ([403, 429].includes(response.status)) {
      state.reason = `HTTP ${response.status}`;
      throw Error(state.reason);
    }
    return response;
  };
  return state;
}
export async function checkSection(c, companies, cut, online, access = filingAccess(), symbols = []) {
  const target = filingDocument(c.url);
  if (!target) return null;
  const { filer, accession, name } = target;
  if (/(?:^|[-_.])8-?k(?:[-_.]|$)/i.test(name))
    return { status: "unavailable", reason: "대체 조회 대상 아님" };
  const section = sectionOf(c.locator);
  if (!section)
    return {
      status: "unavailable",
      reason:
        excluded.test(c.locator) || (formOf(c.locator) && /item/i.test(c.locator))
          ? "대체 조회 대상 아님"
          : "항목 미확인",
    };
  const firm = companies.find((x) => Number(x.cik ?? x.values?.current.cik) === filer);
  const names = [
    ...new Set(symbols.filter((x) => typeof x === "string" && /^[A-Z]{1,5}(?:[.-][A-Z])?$/.test(x))),
  ];
  if (!firm && names.length !== 1)
    return { status: "unavailable", reason: names.length ? "발행사 종목 불명확" : "발행사 매핑 미확인" };
  const symbol = firm?.symbol ?? names[0];
  const form = formOf(c.locator);
  const id = JSON.stringify([accession, name, section]);
  try {
    // Persist only validated proof, never the text. Old entries lack section/form checks.
    const key = ["sec-section-v2", symbol, filer, accession, name, section, form, c.locator, cut, c.quote];
    return await access.cache(key, online, async () => {
      if (!access.pages.has(id)) {
        const known_at = new Date(Math.min(Date.now(), Date.parse(`${cut}T23:59:59Z`))).toISOString();
        const pages = new Map();
        const client = await access.client();
        const pageOf = (after) => {
          if (!pages.has(after))
            pages.set(
              after,
              client.filingSection(
                { symbol, accession, section },
                { known_at, ...(after ? { after } : {}) },
                { signal: AbortSignal.timeout(16000) },
              ),
            );
          return pages.get(after);
        };
        access.pages.set(id, { pageOf, known_at });
      }
      const { known_at, pageOf } = access.pages.get(id);
      const found = await readSection(
        { ...target, section, form, locator: c.locator },
        c.quote,
        known_at,
        pageOf,
      );
      return { ...found, ...(found.status === "match" ? { section } : {}) };
    });
  } catch (e) {
    // Thrown results are not saved, so a later investigation may read the filing again.
    if (access.reason)
      return { status: "unavailable", reason: `공시 항목 조회 거부 · ${access.reason}`, refused: true };
    const known = {
      "section mismatch": "공시 항목 불일치",
      "document mismatch": "인용한 문서와 공시 본문이 다름",
    };
    return { status: "unavailable", reason: known[e.message] ?? "공시 항목 조회 실패" };
  }
}
