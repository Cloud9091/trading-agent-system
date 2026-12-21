import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { leadership } from "./flow.mjs";
import { evaluate } from "./grade.mjs";
import { symbols } from "./prices.mjs";
import { history, state } from "./store.mjs";
export function render(db, id, cfg, m, results) {
  const data = {
    id,
    date: m.date,
    created: new Date().toISOString(),
    ...results,
    flow: results.rotation ? leadership(m, results.rotation.rows) : null,
    extras: Object.fromEntries(
      Object.entries(results).filter(
        ([k]) => !["rotation", "ideas", "allocation", "changes", "brief"].includes(k),
      ),
    ),
    missing: symbols.filter((s) => !m.prices[s]?.[m.date]),
    weekly: history(db, id, "weekly")[0],
    ai: history(db, id, "ai"),
    attempt: history(db, id, "attempt")[0],
    grades: evaluate(db, id, m, cfg.calendar?.horizons ?? []),
  };
  const template = readFileSync(new URL("page.html", import.meta.url), "utf8");
  const path = `${state + id}.html`;
  const tmp = `${path}.${process.pid}`;
  writeFileSync(
    tmp,
    template
      .replace("/*CSS*/", () => readFileSync(new URL("ui.css", import.meta.url), "utf8"))
      .replace("/*UI*/", () =>
        ["maps.js", "ui.js"].map((f) => readFileSync(new URL(f, import.meta.url), "utf8")).join("\n"),
      )
      .replace("__RADAR_DATA__", () => JSON.stringify(data).replaceAll("<", "\\u003c")),
  );
  renameSync(tmp, path);
  console.log(path);
}
