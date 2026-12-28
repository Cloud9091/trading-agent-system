import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dir = new URL("../../evaluation/g15-l2/", import.meta.url);
process.chdir(fileURLToPath(dir));
process.umask(0o077);
process.env.G15_MODE = "test";
const h = (s) => import(new URL("base/discovery/hybrid/" + s + ".mjs", dir));
const { isolate } = await h("runtime/execution");
isolate();
const { scan } = await h("market/scan"),
  { journal } = await h("memory/journal"),
  { invoke } = await h("runtime/codex");
const { filterNews } = await h("market/view");
const db = journal(":memory:");
try {
  if (!existsSync("scan.json")) {
    if (!process.argv.includes("--live")) throw Error("no saved scan");
    const cut = new Date().toISOString();
    const result = await scan(db, cut, null, (msg, shape, opts) =>
      invoke(msg, shape, { ...opts, model: "gpt-6.2-sol" }),
    );
    writeFileSync("scan.json", JSON.stringify(result), { flag: "wx" });
  }
  const s = JSON.parse(readFileSync("scan.json"));
  console.log(s.cut, s.receipt.usage, s.receipt.searches);
  for (const x of filterNews(s.answer.news, s.cut))
    console.log(x.date, x.revision, x.route, x.headline, x.url);
} finally {
  db.close();
}
