#!/opt/homebrew/bin/node
// The product invoke() passes only a small environment. The fixture's private TMPDIR names its scenario.
import { readFileSync } from "node:fs";
import { basename } from "node:path";

const scenario = basename(process.env.TMPDIR).split("-")[0];
const prompt = readFileSync(0, "utf8");
const scan = !!JSON.parse(readFileSync("answer.schema.json", "utf8")).properties.news;
const follow = prompt.includes("첫 탐색 후 생긴 질문");
const say = (x) => console.log(JSON.stringify(x));
if (!process.argv.includes("--search") || !process.argv.includes("gpt-6.2-sol")) process.exit(1);
const high = process.argv.includes('model_reasoning_effort="high"');
if (!high && !process.argv.includes('model_reasoning_effort="low"')) process.exit(1);
const failure = { fail: "failed", login: "login", quota: "quota" }[scenario];
if (scenario === "late" && !scan && prompt.includes("market-2")) {
  say({ type: "turn.failed", error: { message: "quota" } });
  process.exit(1);
}
if (failure && !scan) {
  say({ type: "turn.failed", error: { message: failure } });
  process.exit(1);
}
const date = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
const news = ["discovery", "risk", "discovery", "discovery"].map((route, i) => ({
  url: `https://example.org/event/${i}`,
  date,
  route,
  quote: "a new public project was announced this week",
  symbols: ["OLD"],
  headline: `FIRST project ${i}`,
  fact: "public investment plan",
  impact: "",
  eventKey: `x${i}`,
  revision: "new",
  time: "",
  actual: "",
  replacesUrl: "",
}));
const incident = scan ? news[0] : JSON.parse(prompt.match(/사건 (\{.*\})\n/)[1]);
const idea = (symbol) => ({
  symbol,
  product: "pump",
  sourceUrl: incident.url,
  horizon: "rotation",
  role: "lead",
  before: "",
  surprise: "new order",
  capture: "supplier",
  remaining: "",
  trigger: "",
  due: "",
  invalid: "",
  rival: "",
  reason: "",
  scope: "product",
  refs: [],
  ...(scan ? {} : { evidence: ["c1", "r1.c1", "unknown"], unconfirmed: "" }),
});
let answer;
if (scan) {
  if (scenario === "short") news.splice(2);
  if (scenario === "repeat")
    news.unshift({ ...news[0], headline: "Vistra Amazon nuclear power", url: "https://example.org/repeat" });
  answer = {
    thesis: "",
    expectation: "",
    concern: "",
    alternative: "",
    benchmark: "",
    news,
    calendar: [],
    gaps: [],
    opportunity: { lead: "", chain: "", rotation: "", growth: "", invalid: "", sourceUrl: "" },
    ideas: [idea("SCAN")],
    comparisons: [],
    paths: news
      .filter((x) => x.route === "discovery")
      .map((x) => ({
        sourceUrl: x.url,
        branches: [
          {
            field: "",
            aliases: [],
            horizon: "rotation",
            buyer: "",
            change: "",
            constraint: "",
            alternative: "",
            question: "",
            companies: [{ symbol: "NEXT", product: "pump", question: "which order?" }],
          },
        ],
      })),
  };
} else {
  const buyer = prompt.includes("추가 경로는 돈을 내는 쪽");
  const found = buyer && !high ? ["ONE", "TWO", "THREE", "FOUR"][Number(incident.url.at(-1))] : "NEXT";
  const claim = {
    key: "c1",
    url: `${incident.url}/filing`,
    locator: follow ? "p2" : "p1",
    quote: "the public project includes new equipment orders today",
    observation: "equipment",
  };
  answer = {
    thesis: "",
    mechanism: "",
    competing: "",
    claims: [claim],
    question: "prior question?",
    reason: "same reason",
    rotation: "",
    growth: "",
    invalid: "",
    firms: [{ symbol: "FIRM", role: "", keyword: "" }],
    ideas: follow ? [idea(found), ...["FIRST", "OLD", "SCAN", "FIRM", "BASE"].map(idea)] : [idea("BASE")],
  };
}
say({ type: "item.completed", item: { type: "web_search" } });
say({ type: "item.completed", item: { type: "agent_message", text: JSON.stringify(answer) } });
const usage =
  scenario === "unknown" && !scan
    ? null
    : {
        input_tokens:
          scenario === "cap"
            ? high
              ? scan
                ? 499999
                : 659999
              : scan
                ? 299999
                : 329999
            : high
              ? 109999
              : 89999,
        output_tokens: 1,
      };
say({ type: "turn.completed", usage });
