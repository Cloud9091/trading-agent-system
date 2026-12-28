import { readFileSync } from "node:fs";
import { invoke } from "../hybrid/runtime/codex.mjs";

export const prompt = (name, values = {}) =>
  Object.entries(values).reduce(
    (text, [k, v]) => text.replaceAll(`{{${k}}}`, () => (typeof v === "string" ? v : JSON.stringify(v))),
    readFileSync(new URL(`prompts/${name}.ko.md`, import.meta.url), "utf8"),
  );

// One recorded model call. Usage is measured and never used to refuse work.
export async function ask(db, round, lane, text, schema, { web = true, minutes = 25, run = invoke } = {}) {
  const saved = db.get("SELECT answer FROM calls WHERE round=? AND lane=? AND status='ok'", round, lane);
  if (saved) return JSON.parse(saved.answer);
  for (let attempt = 1; ; attempt++) {
    const { lastInsertRowid: id } = db.run(
      "INSERT INTO calls(round,lane,started,status,prompt) VALUES(?,?,?,'running',?)",
      round,
      lane,
      new Date().toISOString(),
      text,
    );
    const finish = (status, answer, receipt) =>
      db.run(
        "UPDATE calls SET finished=?,status=?,answer=?,receipt=? WHERE id=?",
        new Date().toISOString(),
        status,
        answer && JSON.stringify(answer),
        receipt && JSON.stringify(receipt),
        id,
      );
    try {
      const { answer, receipt } = await run(text, schema, { web, timeout: minutes * 60000, effort: "high" });
      finish("ok", answer, receipt);
      return answer;
    } catch (error) {
      finish(String(error.message).slice(0, 200), null, null);
      // Signing in or waiting for quota is a person's decision.
      if (attempt === 2 || /authentication|quota|cancelled/.test(error.message)) throw error;
    }
  }
}
