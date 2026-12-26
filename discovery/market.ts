import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { hash, peers } from "./domain.ts";
export type Tape = Record<string, Record<string, number>>;
export function loadTape() {
  const db = new DatabaseSync(fileURLToPath(new URL("../radar/state/radar.db", import.meta.url)), {
    readOnly: true,
  });
  const tape: Tape = {};
  try {
    for (const { day, symbol, price } of db
      .prepare("select * from prices order by day,symbol")
      .all()
      .map((row) => ({
        day: String(row.day),
        symbol: String(row.symbol),
        price: Number(row.close ?? row.price),
      }))) {
      if (price > 0 && Number.isFinite(price)) {
        tape[day] ??= {};
        tape[day][symbol] = price;
      }
    }
  } finally {
    db.close();
  }
  return tape;
}
export function change(start: Tape[string] | undefined, end: Tape[string] | undefined, k: string) {
  const a = start?.[k],
    b = end?.[k];
  return a && b ? 100 * (b / a - 1) : null;
}
export function board(start?: Tape[string], end?: Tape[string]) {
  const spy = change(start, end, "SPY");
  if (spy === null) return null;
  const ranked = peers.map((t) => ({ t, r: change(start, end, t) }));
  if (ranked.some((x) => x.r === null) || ranked.length < 10) return null;
  return ranked
    .map(({ t, r }) => ({ t, rs: Number(r) - spy }))
    .sort((a, b) => b.rs - a.rs || a.t.localeCompare(b.t))
    .map((x, i) => ({ ...x, rank: i + 1, lead: i < Math.floor(peers.length * 0.2) && x.rs > 0 }));
}
export function seal(tape: Tape, through: string) {
  const rows = Object.entries(tape)
    .filter(([d]) => d <= through)
    .sort(([a], [b]) => a.localeCompare(b));
  return { through, hash: hash(rows), days: rows.filter(([, prices]) => prices.SPY).map(([d]) => d) };
}
