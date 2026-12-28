import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { attributed, findings, prompt } from "../../discovery/hybrid/contracts.ts";
import { compareInstruction, withRoles } from "../../discovery/hybrid/market/policy.mjs";
import { invoke } from "../../discovery/hybrid/runtime/codex.mjs";

process.chdir(fileURLToPath(new URL(".", import.meta.url)));
execFileSync("shasum", ["-a", "256", "-c", "frozen.sha256"]);
const cases = JSON.parse(readFileSync("cases.json")).flatMap(([event, companies, context, variants]) =>
  variants.map((note) => ({ event, companies, context, note })),
);
const sha = (x) => createHash("sha256").update(x).digest("hex");
const tasks = [],
  dir = "../../evaluation/g15/answers";
mkdirSync(dir, { recursive: true, mode: 0o700 });
for (const [i, row] of cases.entries())
  for (const order of ["forward", "reverse"])
    for (const arm of ["shared", "compare", "g15"]) {
      const key = [String(i + 1).padStart(2, "0"), order, arm].join("-");
      const event = {
        id: "public-note",
        url: "https://public.example/notice",
        day: "2026-12-21",
        event: row.event,
      };
      const companies = order === "forward" ? row.companies : [...row.companies].reverse();
      const packet = JSON.stringify({ companies, context: row.context, note: row.note });
      const base = [
        "가상 미국 상장사에 대한 폐쇄형 단위시험이다. 아래 검색 지시는 제공된 자료에서만 수행한다. 도구 호출 금지. 제시된 세 글자 코드는 모두 유효하며 실제 기업과 무관하다. 영문 원문은 없으므로 claims는 빈 배열로 둔다.",
        prompt(event, event.day),
        "공식 가상 공지와 기업 설명 " + packet,
        "이번 판단은 1~3개월 안에 기대 변화로 인한 수혜가 예상되는 기업의 선별이다. 필요 시 기권한다. 회사 코드와 공지 URL은 주어진 값만 사용한다.",
      ].join("\n");
      const msg =
        arm === "g15" ? withRoles(base) : arm === "compare" ? base + "\n" + compareInstruction : base;
      const shape = arm === "g15" ? attributed : findings;
      const model = "gpt-6.2-sol";
      const meta = {
        key,
        arm,
        order,
        n: i + 1,
        event,
        model,
        effort: "low",
        packet: sha(packet),
        digest: sha(JSON.stringify([msg, z.toJSONSchema(shape), model])),
      };
      tasks.push({ meta, msg, shape, path: dir + "/" + key + ".json" });
    }
tasks.sort((a, b) => sha(a.meta.key).localeCompare(sha(b.meta.key)));
const manifest = JSON.stringify(tasks.map((t) => t.meta));
if (!existsSync("requests.json")) writeFileSync("requests.json", manifest, { flag: "wx" });
if (readFileSync("requests.json", "utf8") !== manifest) throw Error("changed inputs");
console.log("locked", tasks.length, sha(manifest));
if (process.argv.includes("--lock")) process.exit();
let stop = false;
async function worker() {
  while (tasks.length && !stop) {
    const { meta, msg, shape, path } = tasks.shift();
    if (existsSync(path)) {
      if (JSON.parse(readFileSync(path)).meta.digest !== meta.digest) throw Error("input changed");
      continue;
    }
    try {
      while (
        execFileSync("/usr/sbin/sysctl", ["-n", "kern.memorystatus_vm_pressure_level"]).toString().trim() !==
        "1"
      )
        await new Promise((r) => setTimeout(r, 15000));
      const data = await invoke(msg, shape, { model: meta.model, web: false, timeout: 180000 });
      writeFileSync(path, JSON.stringify({ meta, ...data }), { flag: "wx", mode: 0o600 });
      console.log(meta.key, "ok", data.receipt.elapsedMs);
    } catch (e) {
      console.log(meta.key, "error", e.message.slice(0, 120));
      stop = true;
      process.exitCode = 1;
    }
  }
}
await Promise.all([worker(), worker()]);
