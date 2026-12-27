import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
export const dir = new URL("../../evaluation/g15-l2/", import.meta.url);
process.chdir(fileURLToPath(dir));
process.umask(0o077);
process.env.G15_MODE = "test";
process.env.G15_DISCOVERY = "catalog";
export const h = (s, version = "A") =>
  import(new URL((version === "A" ? "base/" : "../../") + "discovery/hybrid/" + s + ".mjs", dir));
export const read = (f) => JSON.parse(readFileSync(f + ".json"));
export const save = (f, x) => {
  writeFileSync(f + ".json", JSON.stringify(x), { flag: "wx" });
  return x;
};
export async function once(f, fn) {
  if (existsSync(f + ".json")) return read(f);
  if (!process.argv.includes("--live")) throw Error("not recorded " + f);
  return save(f, await fn());
}
export const model = "gpt-6.2-sol";
export const real = await h("runtime/codex");
export const ask = (text, shape, web = true) =>
  real.invoke(text, shape, { model, web, timeout: 360000, maxSearches: 3 });
const { isolate } = await h("runtime/execution");
isolate();
const { filterNews, actions } = await h("market/view");
export const scan = read("scan");
export const cut = scan.cut.slice(0, 10);
export const news = filterNews(scan.answer.news, scan.cut);
const { fromScan } = await h("market/ideas");
const selection = fromScan(scan.answer, news, scan.receipt.at);
export const events = actions({
  news: news.map((x) => ({ ...x, proof: { status: "unverified" } })),
  selection,
})
  .filter((x) => x.kind === "research" && x.payload.incident)
  .slice(0, 2)
  .map((x) => x.payload);
export const aSearch = await h("search");
