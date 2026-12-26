import { readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { hash } from "../domain.ts";
import { diligence, evidence } from "../v11/logic.ts";
import { knowledge, routeId } from "./evidence.ts";
import { investigate } from "./investigate.mjs";
import { candidate, checkPorts, monitor, reviewPort } from "./ports.ts";
import { read, remember, root } from "./store.ts";

process.umask(0o077);
const ports = checkPorts();
const { base, studies, memory, source } = await investigate();
const { run, cases, end } = base;
if (studies.some((x) => !x.review)) throw Error("missing independent review; preserve previous edition");
const proposals = cases.map(({ card, ideas, response }) => ({
  source: card.x.id,
  card: card.id,
  day: card.day,
  group: card.x.group,
  origin: card.x.origin,
  topic: card.topic,
  state: card.state,
  ideas,
  receipt: response.key,
  alternative: cases.find((x) => x.card.id === card.id)?.other?.answer ?? null,
}));
const extra = z
  .strictObject({ proof: evidence.array(), metrics: diligence.array() })
  .parse(read("proofs.json") ?? { proof: [], metrics: [] });
const screen = {
  proof: [...run.plan.screen.proof, ...extra.proof],
  metrics: [...run.plan.screen.metrics, ...extra.metrics],
};
const rows = [];
if (base.cfg.alternatives && cases.some((c) => !c.other))
  throw Error("missing optional coverage review; run alternatives or specify --basic");
for (const s of studies) {
  const { card, r, key, review, companies, signals, news, contracts } = s;
  const refs = [
    card.x.id,
    ...contracts.map((x) => x.id),
    ...companies.flatMap((c) => (c.filing ? [c.filing.accession] : [])),
    ...news.map((n) => n.story),
    ...companies.flatMap((c) =>
      c.financial ? [hash(c.financial.current.url), hash(c.financial.previous.url)] : [],
    ),
  ];
  const snapshot = hash([signals, refs, end]);
  const ctx = {
    trace: key,
    asOf: Date.parse(end),
    snapshot,
    deadlineMs: Date.now() + 90000,
    signal: AbortSignal.timeout(90000),
  };
  const completed = await reviewPort(
    review,
    snapshot,
    ctx.asOf,
  )({ question: r.topic, evidence: refs, maxTokens: 12000 }, ctx);
  if (!completed.ok) throw Error(completed.code);
  const links = knowledge(memory, r, end);
  const firms = companies.map((c) => ({
    ...c,
    assessment: candidate(key, c.symbol, c.role, end, screen, [
      card.x.id,
      ...(c.filing ? [c.filing.accession] : []),
    ]),
  }));
  const opened = `${card.day}T20:00:00Z`;
  const timeline = monitor(key, r, card.x.id, memory, end, false, opened);
  rows.push({
    key,
    source: card.x.id,
    day: card.day,
    url: card.x.url,
    group: card.x.group,
    r,
    opened,
    companies: firms,
    signals,
    contracts,
    news,
    review: review.answer,
    message: completed.value,
    timeline,
    knowledge: links.map((l) => l.id),
    subject: routeId(key),
  });
}
const receipts = [
  ...new Map(
    [
      ...cases.flatMap((c) => (c.other ? [c.response, c.other] : [c.response])),
      ...studies.map((s) => s.review),
    ].map(({ key, model, role, digest, input, output, at }) => [
      key,
      { key, model, role, digest, input, output, at },
    ]),
  ).values(),
];
const dir = new URL(".", import.meta.url);
const code = hash(
  readdirSync(dir)
    .filter((f) => /\.(ts|mjs)$/.test(f) && !f.endsWith(".test.ts"))
    .sort()
    .map((f) => readFileSync(new URL(f, dir), "utf8")),
);
const bundle = {
  version: "G1.2",
  code,
  settings: base.cfg,
  g11: run.id,
  end,
  mode: "retrospective",
  ports,
  receipts,
  proposals,
  rows,
  source,
  screen,
  memory: memory
    .filter((x) => Date.parse(x.available) <= Date.parse(end))
    .sort((a, b) => a.id.localeCompare(b.id)),
  wait: run.plan.research.cards
    .filter((c) => !cases.some((t) => t.card.id === c.id))
    .map((c) => ({ id: c.id, why: "batch-limit" })),
};
const key = remember("runs", bundle);
const current = new URL("CURRENT", root),
  tmp = new URL(`CURRENT.${process.pid}`, root);
writeFileSync(tmp, key, { flag: "wx", mode: 0o600 });
renameSync(tmp, current);
console.log({
  key,
  studies: rows.length,
  knowledge: memory.length,
  receipts: receipts.length,
  gaps: source.gaps.length,
});
