#!/opt/homebrew/bin/node
// Stand-in for the model client. It proves that the runner works and says nothing about quality.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const say = (x) => console.log(JSON.stringify(x));
const text = readFileSync(0, "utf8");
const web = process.argv.includes("--search");
const trap = process.env.HOME && `${process.env.TMPDIR ?? "/tmp"}/g15-fake-fail`;
if (trap && existsSync(trap)) {
  writeFileSync(trap, "used");
  process.exit(1);
}
const url = "https://www.sec.gov/fake-case";
const claim = { url, locator: "p1", quote: "a synthetic sentence for the runner check", observation: "o" };
const idea = (evidence) => ({
  symbol: "FAKE",
  product: "pump",
  sourceUrl: url,
  horizon: "rotation",
  role: "candidate",
  before: "b",
  surprise: "s",
  capture: "c",
  remaining: "r",
  trigger: "t",
  due: "2027-01-10",
  invalid: "i",
  rival: "",
  reason: "r",
  scope: "product",
  refs: [url],
  ...(evidence ? { evidence, unconfirmed: "u" } : {}),
});
const schema = JSON.parse(readFileSync("answer.schema.json", "utf8"));
let answer;
if (schema.properties.news)
  answer = {
    thesis: "t",
    expectation: "e",
    concern: "c",
    alternative: "a",
    benchmark: "SPY",
    calendar: [],
    gaps: [],
    opportunity: { lead: "", chain: "", rotation: "", growth: "", invalid: "", sourceUrl: "" },
    news: [
      {
        url,
        quote: claim.quote,
        symbols: ["FAKE"],
        time: "",
        date: new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10),
        headline: "synthetic headline",
        fact: "synthetic fact for the runner check",
        impact: "i",
        route: "discovery",
        eventKey: "fake-event",
        actual: "",
        revision: "new",
        replacesUrl: "",
      },
    ],
    ideas: [idea()],
    comparisons: [],
  };
else if (web) {
  const attributed = !!schema.properties.ideas.items.properties.evidence;
  answer = {
    thesis: "t",
    mechanism: "m",
    competing: "c",
    reason: "r",
    rotation: "r",
    growth: "g",
    invalid: "i",
    question: text.includes("r1.c1") || text.includes(claim.quote) ? "" : "q?",
    firms: [],
    claims: [attributed ? { key: "c1", ...claim } : claim],
    ideas: [idea(attributed && ["c1"])],
  };
  for (const k of Object.keys(answer)) if (!schema.properties[k]) delete answer[k];
} else {
  const input = JSON.parse(text.slice(text.lastIndexOf("\n{") + 1));
  answer = {
    interest: "wait",
    verdict: "v",
    counter: "c",
    missing: "m",
    next: "n",
    checks: input.hypotheses.map((h) => ({
      id: h.id,
      counter: `fake ${h.symbol} ${h.product}`,
      next: "n",
      evidence: [],
      ...(h.evidence ? { hold: "" } : {}),
    })),
  };
}
if (web) say({ type: "item.completed", item: { type: "web_search", action: { type: "open_page", url } } });
say({ type: "item.completed", item: { type: "agent_message", text: JSON.stringify(answer) } });
say({ type: "turn.completed", usage: { input_tokens: 100, cached_input_tokens: 0, output_tokens: 10 } });
