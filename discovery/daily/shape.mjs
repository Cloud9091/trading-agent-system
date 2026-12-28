import { z } from "zod";

const s = z.string();
const horizon = z.enum(["rotation", "growth"]);
const source = z.strictObject({
  text: s,
  basis: z.enum(["fact", "report", "inference"]),
  url: s,
  quote: s,
  day: s,
});
export const idea = z.strictObject({
  link: s,
  symbol: s,
  company: s,
  product: s,
  role: z.enum(["candidate", "comparison", "rejected"]),
  horizon,
  path: s,
  payer: s,
  expected: s,
  shift: s,
  edge: s,
  priced: s,
  catalyst: s,
  catalystDay: s,
  invalid: s,
  evidence: z.array(source),
});
export const explored = z.strictObject({
  changes: z.array(
    z.strictObject({
      id: s,
      lane: z.enum(["technology", "policy", "demand", "attention"]),
      what: s,
      before: s,
      next: s,
      evidence: z.array(source),
    }),
  ),
  ideas: z.array(idea),
  seen: z.array(z.strictObject({ title: s, url: s, why: s })),
  gaps: z.array(s),
  abstain: s,
});
export const story = z.strictObject({
  key: s,
  title: s,
  status: z.enum(["new", "revised", "dormant"]),
  change: s,
  belief: s,
  premise: s,
  stage: z.enum(["emerging", "spreading", "crowded", "fading"]),
  moved: z.array(z.strictObject({ symbol: s, note: s })),
  bottlenecks: z.array(z.strictObject({ what: s, why: s, when: s, crowded: s })),
  disconfirm: s,
  nextDay: s,
  nextCheck: s,
  evidence: z.array(source),
});
export const told = z.strictObject({
  stories: z.array(story),
  unchanged: z.array(z.strictObject({ key: s, why: s })),
  ideas: z.array(idea),
  gaps: z.array(s),
});
export const traced = z.strictObject({
  causes: z.array(
    z.strictObject({
      clues: z.array(s),
      kind: z.enum(["demand", "technology", "policy", "supply", "flow", "company", "unexplained"]),
      what: s,
      spreads: z.enum(["yes", "no", "unclear"]),
      next: s,
      evidence: z.array(source),
    }),
  ),
  ideas: z.array(idea),
  skipped: z.array(z.strictObject({ clue: s, why: s })),
  gaps: z.array(s),
});
export const selected = z.strictObject({
  picks: z.array(z.strictObject({ symbol: s, why: s, rivals: z.array(s), question: s })),
  others: z.array(z.strictObject({ symbol: s, why: s })),
});
export const studied = z.strictObject({
  thesis: s,
  payer: s,
  rivals: z.array(
    z.strictObject({ symbol: s, company: s, ahead: z.enum(["us", "them", "unclear"]), why: s }),
  ),
  whyNow: s,
  whyNotYet: s,
  priced: s,
  catalysts: z.array(z.strictObject({ day: s, what: s, watch: s })),
  survival: s,
  invalid: s,
  better: s,
  verdict: z.enum(["strong", "early", "weak"]),
  evidence: z.array(source),
  gaps: z.array(s),
});
export const rebutted = z.strictObject({
  counter: s,
  alternative: s,
  severity: z.enum(["fatal", "serious", "minor"]),
  settle: s,
  evidence: z.array(source),
});
export const written = z.strictObject({
  view: s,
  shift: s,
  briefs: z.array(
    z.strictObject({
      symbol: s,
      horizon,
      news: s,
      title: s,
      change: s,
      whyCompany: s,
      whyNow: s,
      whyNotYet: s,
      counter: s,
      risks: z.array(s),
      reply: s,
      invalid: s,
      nextDay: s,
      nextCheck: s,
    }),
  ),
  watching: z.array(z.strictObject({ symbol: s, note: s })),
  held: z.array(z.strictObject({ symbol: s, why: s })),
  empty: s,
});
