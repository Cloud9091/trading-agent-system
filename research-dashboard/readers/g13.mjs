import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

// Only the already public market judgement. Do not open expert or account tables.
export function reference(file, day, cut) {
  if (!existsSync(file)) return;
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const row = db
      .prepare(
        "SELECT cutoff,json_extract(body,'$.thesis') thesis,json_extract(body,'$.opportunity.lead') lead,json_extract(body,'$.opportunity.chain') chain FROM market_views WHERE day=? AND cutoff<=? AND recorded<=? ORDER BY cutoff DESC LIMIT 1",
      )
      .get(day, cut, cut);
    return row && { ...row };
  } finally {
    db.close();
  }
}
