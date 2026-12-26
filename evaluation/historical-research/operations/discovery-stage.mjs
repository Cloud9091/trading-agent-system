import { createHash } from "node:crypto";

// A proposal is a research lead. It cannot enter paths, receive a score or bypass the reviewer here.
export function propose(prompt, prior) {
  if (prior) return prompt + "\n검증 단계다. 앞서 남긴 관찰 후보의 제품·고객 관계에 대해 새 1차 근거와 반례를 찾는다. 단서에 불과하면 확인됐다고 쓰지 않는다. " + JSON.stringify(prior.firms);
  return prompt.replace("검색은 2~3회로 끝내고 확인하지 못하면 기권.", "검색은 2~3회로 끝낸다. 원문 확인에 실패하면 claims의 해당 항목만 기권한다.") +
    "\n발굴과 검증을 구분한다. 이번에는 아직 실적이나 계약이 확인되지 않은 기업도 가설로 관찰한다. " +
    "사건이 채택·시장 확대·이익 기대를 어떻게 바꾸며 어떤 병목과 후발 수혜로 전파되는지 검토한다. " +
    "수혜와 제품의 관계를 구체적으로 설명할 수 있는 실제 미국 상장기업만 firms에 최대 두 곳 남긴다. " +
    "적자나 소형주라는 이유로 배제하지 않는다. 무관한 기업, 불확실한 종목 코드, 지수·ETF는 기권한다. " +
    "role에 기업명과 제품 및 수요 연결을 명시하고 미확인 가설로 표시한다. claims는 원문 인용 규칙을 그대로 지킨다. " +
    "기업별 다음 확인 단서와 기각 조건을 남긴다. 가격 상승이나 투자 실행을 단정하지 않는다.";
}

export function register(db, event, firms, answer, stamp, round) {
  if (!db) return;
  db.run(`CREATE TABLE IF NOT EXISTS observations(
    id TEXT PRIMARY KEY, source TEXT NOT NULL, symbol TEXT NOT NULL, created TEXT NOT NULL,
    pass INTEGER, proposal TEXT NOT NULL, checked TEXT, result TEXT
  )`);
  for (const f of firms) {
    const id = createHash("sha256").update(JSON.stringify([event.url, f.symbol, f.keyword])).digest("hex");
    const proposal = { event, ...f, mechanism:answer.mechanism, rotation:answer.rotation, growth:answer.growth,
      invalid:answer.invalid, competing:answer.competing, question:answer.question };
    db.run("INSERT OR IGNORE INTO observations VALUES (?,?,?,?,?,?,NULL,NULL)",
      id,event.url,f.symbol,stamp,round,JSON.stringify(proposal));
  }
}
export function recordReview(db, result, stamp) {
  if (!db || !result.rounds.length) return;
  const review=result.critic?.answer?.interest ?? "pending";
  for (const f of result.firms) {
    const record={finance:f.status, review, matched:result.claims.filter(x=>x.proof.status==="match").length,
      next:result.critic?.answer.next || result.rounds[0].answer.question, gaps:result.gaps};
    db.run("UPDATE observations SET checked=?,result=? WHERE source=? AND symbol=? AND checked IS NULL",
      stamp,JSON.stringify(record),result.event.url,f.symbol);
  }
}
