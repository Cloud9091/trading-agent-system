import { randomUUID } from "node:crypto";
import { providerOf } from "../../dist/models/providers.js";
import { hash } from "../domain.ts";
import { entries, read, save } from "./store.ts";
export function model(config, paths, online) {
  if (config.model?.provider !== "chatgpt") throw Error("ChatGPT configuration needed");
  const client = providerOf(config.model).client({
    chatgptAuthPath: paths.chatgptAuth,
    secrets: config.keys,
  });
  const day = new Date().toISOString().slice(0, 10);
  const usage = `usage/${day}`;
  const costs = new Map();
  for (const x of entries(usage)) costs.set(x.id, x.tokens ?? costs.get(x.id) ?? 3000);
  let calls = 0;
  const total = () => [...costs.values()].reduce((a, b) => a + b, 0);
  async function ask(role, prompt, schema) {
    const key = hash([client.model, role, prompt]);
    const path = `models/${key}.json`;
    const hit = read(path);
    if (hit) {
      if (hit.key !== key || hit.digest !== hash(hit.answer) || hit.role !== role)
        throw Error("invalid cache");
      return { ...hit, answer: schema.parse(hit.answer) };
    }
    if (!online || total() + 3000 > 65000 || calls >= 40) throw Error("missing model response or budget");
    calls++;
    const id = randomUUID();
    costs.set(id, 3000);
    save(`${usage}/${id}.json`, { id, key });
    let raw = "",
      usageInfo;
    for await (const e of client.stream(
      {
        system: prompt.system,
        messages: [{ role: "user", text: prompt.text }],
        sampling: { thinking: false },
        tools: [],
        toolChoice: "none",
      },
      AbortSignal.timeout(85000),
    )) {
      if (e.type === "text") raw += e.text;
      if (e.type === "error") throw Error(e.error.kind);
      if (e.type === "finish" && e.reason === "stop") usageInfo = e.usage;
    }
    if (!usageInfo) throw Error("no usage");
    const tokens = usageInfo.inputTokens + usageInfo.outputTokens;
    if (!Number.isSafeInteger(tokens) || tokens < 1) throw Error("invalid usage");
    costs.set(id, tokens);
    save(`${usage}/${id}-spent.json`, { id, tokens });
    if (tokens > 12000 || total() > 65000) throw Error("budget exceeded");
    const parsed = schema.safeParse(JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)));
    if (!parsed.success) {
      console.log(
        "schema",
        parsed.error.issues.map((a) => [a.path, a.code]),
      );
      throw parsed.error;
    }
    const answer = parsed.data;
    const result = {
      key,
      role,
      model: client.model,
      answer,
      digest: hash(answer),
      input: usageInfo.inputTokens,
      output: usageInfo.outputTokens,
      at: new Date().toISOString(),
    };
    save(path, result);
    return result;
  }
  return { ask, stats: () => ({ calls, tokensToday: total() }) };
}
