// Consume a single sealed public result in the development tree. No timer, model, private posts or producer DB.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fromScan } from "./market/ideas.mjs";
import { attributedMarket } from "./market/scan.mjs";
import { filterNews } from "./market/view.mjs";
import { markDelivery, saveDecision } from "./memory/ideas.mjs";
import { journal } from "./memory/journal.mjs";
import { esc, ideaSummary } from "./report.mjs";
import { execution, isolate } from "./runtime/execution.mjs";
import { hash, publish } from "./store.mjs";

export function evaluatePublic(snapshot) {
  const { cut, input, receipt, answer } = snapshot;
  if (!/^[a-f0-9]{64}$/.test(input) || !(Date.parse(receipt?.at) >= Date.parse(cut)))
    throw Error("unsealed public input");
  const a = attributedMarket.parse(answer);
  const news = filterNews(a.news, cut);
  return fromScan(a, news, receipt.at);
}
if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  isolate();
  if (execution.mode !== "shadow" || process.argv.length !== 4 || process.argv[2] !== "--public")
    throw Error("G15_MODE=shadow · shadow.mjs --public <sealed-market-response>");
  const data = JSON.parse(readFileSync(process.argv[3], "utf8"));
  const packet = evaluatePublic(data);
  const db = journal();
  try {
    const id = saveDecision(db, packet, {
      source: "public-snapshot",
      cut: data.cut,
      recorded: data.receipt.at,
      input: [data.input, hash(data.prompt), data.receipt.model],
      receipt: data.receipt,
    });
    const html = `<!doctype html><html lang="ko"><meta charset="UTF-8"><title>G1.5 공개 자료 단위시험</title><h1>조사 시점 ${esc(data.cut)}</h1><p>입력 범위 안의 가설 · 검증된 거래 없음</p>${ideaSummary(packet)}</html>`;
    const path = "comparisons/" + id + ".html";
    publish(path, html);
    markDelivery(db, id, "offline-preview", new Date().toISOString(), html);
    console.log(id, packet.candidates.length, packet.growth.length);
  } finally {
    db.close();
  }
}
