import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { promisify } from "node:util";
import { folder } from "./collect.mjs";

const get = async (url) =>
  (await promisify(execFile)("/usr/bin/curl", ["-fsSL", "--max-time", "14", url], { maxBuffer: 5e6 })).stdout;
export function parseRates(xml, fields) {
  const out = Object.fromEntries(fields.map((x) => [x, {}]));
  for (const entry of xml.split("</entry>")) {
    const date = entry.match(/<d:NEW_DATE[^>]*>([\d-]{10})/)?.[1];
    if (!date) continue;
    for (const field of fields) {
      const v = entry.match(new RegExp("<d:" + field + "[^>]*>([-.0-9]+)<"))?.[1];
      if (v && Number.isFinite(+v)) out[field][date] = +v;
    }
  }
  return out;
}
export function parseVix(csv) {
  const out = {};
  for (const line of csv.trim().split("\n")) {
    const [d, , , , v] = line.split(","),
      [m, day, y] = d.split("/");
    if (y >= 2018 && +v > 0) out[y + "-" + m.padStart(2, "0") + "-" + day.padStart(2, "0")] = +v;
  }
  return out;
}
export async function reference(years) {
  const out = { BC_2YEAR: {}, BC_10YEAR: {}, TC_10YEAR: {}, VIX: {} };
  const base = "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=";
  async function rates(real) {
    for (const year of years) {
      try {
        const xml = await get(
          base +
            (real ? "daily_treasury_real_yield_curve" : "daily_treasury_yield_curve") +
            "&field_tdr_date_value=" +
            year,
        );
        const rows = parseRates(xml, real ? ["TC_10YEAR"] : ["BC_2YEAR", "BC_10YEAR"]);
        for (const [k, v] of Object.entries(rows)) Object.assign(out[k], v);
      } catch {
        console.warn("rates unavailable", year, real);
      }
    }
  }
  await Promise.all([
    rates(false),
    rates(true),
    get("https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv")
      .then((csv) => {
        out.VIX = parseVix(csv);
      })
      .catch(() => console.warn("VIX unavailable")),
  ]);
  return out;
}
if (import.meta.main) {
  mkdirSync(folder, { recursive: true });
  const out = await reference(Array.from({ length: 9 }, (_, i) => 2018 + i));
  for (const [id, series] of Object.entries(out)) {
    console.log(id, Object.keys(series).length, Object.keys(series).sort().at(-1));
    if (Object.keys(series).length)
      writeFileSync(
        folder + id + ".json",
        JSON.stringify({
          source: id === "VIX" ? "Cboe" : "Treasury",
          retrieved: new Date().toISOString(),
          series,
        }),
      );
  }
}

// Latest vintage only. No historical signal may be derived from this endpoint.
export function monthlyState(csv, asOf) {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  const names = header.split(",").slice(1);
  const records = lines.map((line) => line.split(",")).filter(([day]) => day <= asOf);
  const out = {};
  for (const id of ["CPIAUCSL", "PCEPI", "UNRATE", "IPMAN"]) {
    const k = names.indexOf(id) + 1;
    if (!k) continue;
    const values = records.filter((r) => r[k] && Number.isFinite(+r[k]));
    const latest = values.at(-1);
    if (!latest || Date.parse(asOf) - Date.parse(latest[0]) > 110 * 86400000) continue;
    const prior = values.find((r) => r[0] === String(Number(latest[0].slice(0, 4)) - 1) + latest[0].slice(4));
    if (!prior) continue;
    out[id] = {
      day: latest[0],
      value: +latest[k],
      yearAgo: +prior[k],
      yoy: id === "UNRATE" ? +latest[k] - prior[k] : 100 * (latest[k] / prior[k] - 1),
    };
  }
  return out;
}
export async function monthly(asOf) {
  const csv = await get(
    "https://fred.stlouisfed.org/graph/fredgraph.csv?id=CPIAUCSL,PCEPI,UNRATE,IPMAN&cosd=2024-01-01",
  );
  return monthlyState(csv, asOf);
}
