import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { privateNames, settings } from "../discovery/hybrid/experts/db.mjs";
import { experiments } from "./experiments.mjs";
import { followup } from "./outcomes.mjs";
import { check, publish } from "./publish.mjs";
import { render } from "./view.mjs";

process.umask(0o077);
const home = new URL("../evaluation/research-dashboard/", import.meta.url);
const path = (s) => new URL(s, home);
function save(name, body) {
  const tmp = path(name + "." + process.pid + ".tmp");
  writeFileSync(tmp, body, { mode: 0o600 });
  renameSync(tmp, path(name));
}
const read = (name) => (existsSync(path(name)) ? readFileSync(path(name), "utf8") : "");
async function build() {
  const mode = process.argv[2] ?? "build";
  if (!["build", "deploy", "sync"].includes(mode)) throw Error("unknown mode");
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const data = Object.fromEntries(
    experiments.filter((x) => x.read).map((x) => [x.id, x.read({ local: true })]),
  );
  for (const study of Object.values(data)) study.results = await followup(study.rounds, mode === "sync");
  const local = render(data);
  for (const study of Object.values(data)) for (const r of study.rounds) delete r.cost;
  const html = render(data);
  const denied = privateNames(settings());
  check(html, denied);
  const hash = createHash("sha256").update(html).digest("hex");
  const current = read("published") === hash;
  const firstScheduled =
    mode === "sync" && process.env.RESEARCH_JOB === "pages" && !existsSync(path("scheduled-ok"));
  if (mode === "sync" && current && read("local.html") === local && !firstScheduled) return;
  save("local.html", local);
  save("research.html", html);
  if (mode !== "build" && (!current || firstScheduled)) {
    const commit = publish(html, denied);
    save("published", hash);
    if (firstScheduled) save("scheduled-ok", commit);
    console.log(new Date().toISOString(), "remote confirmed", commit);
  } else console.log("ready", Buffer.byteLength(html), hash.slice(0, 10));
}
build().catch((e) => {
  console.error(
    new Date().toISOString(),
    "research update failed",
    e.code || String(e.message).split("\n")[0].slice(0, 50),
  );
  process.exitCode = 1;
});
