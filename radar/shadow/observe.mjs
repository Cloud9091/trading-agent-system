import { execute, profile } from "../pipeline.mjs";
import { universe } from "../prices.mjs";
import { market, open } from "../store.mjs";
import { gradeShadow, observe } from "./live.mjs";

const db = open();
try {
  const m = market(db);
  const results = await execute(profile("rotation"), { market: m, universe });
  await observe(db, m, results);
  gradeShadow(db, m);
} finally {
  db.close();
}
