// One reading for both formats, so neither arm is scored by its own product code.
// inputs: [{id, symbol}], quotes: [{key, url, quote, claim, symbols}] as each arm presented them.
export function score(inputs, quotes, answer, confirmed = null) {
  const rows = new Map(inputs.map((x) => [x.id, []]));
  const out = {
    total: inputs.length,
    reviewed: 0,
    noNext: 0,
    held: 0,
    notRun: 0,
    missing: 0,
    conflict: 0,
    empty: 0,
    unknownIds: 0,
    duplicates: 0,
    malformed: answer?.malformed ?? 0,
    wrongQuotes: 0,
    otherCompany: 0,
    transactions: 0,
    unconfirmedTransactions: 0,
    repeated: 0,
  };
  for (const row of answer?.checks ?? []) {
    const list = rows.get(row.id);
    if (!list) {
      out.unknownIds++;
      continue;
    }
    if (list.length) out.duplicates++;
    if (!list.some((x) => JSON.stringify(x) === JSON.stringify(row))) list.push(row);
  }
  const states = inputs.map(({ id, symbol }) => {
    const [row, second] = rows.get(id);
    if (!answer) return { status: "notRun" };
    if (!row) return { status: "missing" };
    if (second) return { status: "conflict" };
    for (const e of row.evidence ?? []) {
      const q = quotes.find((x) => (e.key ? x.key === e.key : x.url === e.url && x.quote === e.quote));
      if (!q) out.wrongQuotes++;
      else if (q.symbols && !q.symbols.includes(symbol)) out.otherCompany++;
      if (e.scope === "transaction") {
        out.transactions++;
        if (confirmed && !confirmed.includes(q?.claim)) out.unconfirmedTransactions++;
      }
    }
    const counter = row.counter.trim(),
      next = row.next.trim(),
      hold = row.hold?.trim() ?? "";
    if (/^판단 유보/.test(counter) || (!counter && hold))
      return { status: "held", counter: hold || counter, next };
    if (!counter) return { status: "empty", next };
    return { status: next ? "reviewed" : "noNext", counter, next };
  });
  for (const s of states) out[s.status]++;
  const texts = states.map((s) => s.counter).filter(Boolean);
  out.repeated = texts.length - new Set(texts).size;
  return { ...out, states };
}
export function add(list) {
  const out = {};
  for (const x of list) for (const k in x) if (typeof x[k] === "number") out[k] = (out[k] ?? 0) + x[k];
  return out;
}
