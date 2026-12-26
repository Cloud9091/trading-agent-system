import { TauricClient } from "../../dist/data/tauric/client.js";
import { hash } from "../domain.ts";
import { ticker } from "./research.ts";
import { read, save } from "./store.ts";

const options = () => ({ signal: AbortSignal.timeout(20000) });
export function dataSource(apiKey, online, limit = 72) {
  const client = online && apiKey ? new TauricClient({ apiKey }) : null;
  let calls = 0;
  const gaps = [];
  const receipts = new Map(),
    stamps = new WeakMap();
  async function request(label, query, run) {
    const key = hash(["g12-1", label, query]),
      file = `data/${key}.json`;
    let row = read(file);
    if (!row) {
      if (!client || calls >= limit) {
        gaps.push({ key, label, why: client ? "budget" : "not cached" });
        return;
      }
      calls++;
      try {
        const data = await run(client);
        row = { label, key, data, digest: hash(data), observed: new Date().toISOString() };
        save(file, row);
      } catch (e) {
        if (!e.kind && !e.message.startsWith("bad ")) throw e;
        gaps.push({ key, label, why: e.kind ?? e.message, code: e.status ?? null });
        return;
      }
    }
    if (row.key !== key || row.digest !== hash(row.data)) throw Error("damaged source");
    receipts.set(key, { key, label, digest: row.digest, observed: row.observed });
    if (row.data) stamps.set(row.data, row.observed);
    return row.data;
  }
  function news(phrase, end) {
    const start = new Date(Date.parse(end) - 90 * 86400000).toISOString();
    const query = { q: phrase, start, end, limit: 15 };
    return request("news", query, async (c) => {
      const r = await c.searchNews(query, options());
      return r.data.map(({ article: a, story_id }) => ({
        url: a.url,
        time: a.published_at,
        available: a.available_at,
        story: story_id ?? a.id,
        title: a.title,
        instruments: a.annotations?.instruments ?? [],
      }));
    });
  }
  async function filing(symbol, end) {
    ticker.parse(symbol);
    const query = { form: "10-K", known_at: end, limit: 3 };
    const list = await request("filings", [symbol, query], async (c) => {
      const r = await c.filings(symbol, query, options());
      if (Date.parse(r.point_in_time.known_at) !== Date.parse(end)) throw Error("bad filing cutoff");
      return r.data
        .filter((f) => f.form === "10-K" && !f.via?.length && Date.parse(f.accepted_at) <= Date.parse(end))
        .map(({ accession, accepted_at, cik, url, sections }) => ({
          accession,
          accepted_at,
          cik,
          url,
          sections: sections.map((s) => s.section),
        }));
    });
    const f = list?.[0];
    if (!f) return;
    const path = { symbol, accession: f.accession, section: "business" };
    return request("business", [path, end], async (c) => {
      const r = await c.filingSection(path, { known_at: end }, options());
      if (r.state === null && !r.content) return null;
      if (
        r.state !== "available" ||
        !r.content ||
        r.cik !== f.cik ||
        r.accession !== f.accession ||
        Date.parse(r.point_in_time.known_at) !== Date.parse(end) ||
        !(Date.parse(r.accepted_at) <= Date.parse(end))
      )
        throw Error("bad section");
      return {
        symbol,
        cik: f.cik,
        accession: f.accession,
        url: r.url,
        time: r.accepted_at,
        content: r.content,
        partial: !!r.next_cursor,
      };
    });
  }
  async function financial(symbol, end) {
    ticker.parse(symbol);
    const query = { statement: "income_statement", period_type: "quarterly", limit: 4, known_at: end };
    return request("financial", [symbol, query], async (c) => {
      const r = await c.statement(symbol, query, options());
      if (
        r.point_in_time?.basis?.facts !== "as_of_known_at" ||
        Date.parse(r.point_in_time.known_at) !== Date.parse(end)
      )
        throw Error("bad financial cutoff");
      return r.data.map((p) => ({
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
    });
  }
  return {
    news,
    filing,
    financial,
    gaps,
    observed: (x) => stamps.get(x),
    stats: () => ({ calls, gaps, receipts: [...receipts.values()] }),
  };
}
