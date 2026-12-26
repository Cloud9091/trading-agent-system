import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { match, verify } from "./documents.mjs";
import { render } from "./report.mjs";
import { research } from "./research.mjs";
import { packet } from "./review.mjs";
import { args, environment, stream } from "./runtime/codex.mjs";
import { input } from "./search.mjs";
import { memo } from "./store.mjs";

const event = input("fiber"),
  cut = "2026-12-23";
const claim = {
  url: "https://www.sec.gov/A",
  quote: "up to six billion dollars",
  locator: "1",
  observation: "unsupported",
};
const base = {
  thesis: "initial theory",
  question: "Actual commitments?",
  reason: "unverified amount",
  firms: [{ symbol: "ABC" }, { symbol: "../BAD" }],
  claims: [claim],
  mechanism: "supply",
  invalid: "demand",
  rotation: "soon",
  growth: "later",
  competing: "price",
};
function mock(first = base) {
  return {
    search: async (_, __, ___, prior) => ({
      answer: prior
        ? {
            ...base,
            thesis: "unsupported",
            claims: [claim, { ...claim, url: "https://www.sec.gov/B", quote: "unconfirmed detail" }],
          }
        : first,
      receipt: { usage: { input_tokens: 2 } },
    }),
    checkCompany: async (f) => ({ ...f, values: null }),
    verify: async (c) =>
      c.url === claim.url ? { status: "match", at: { page: 1, offset: 7 } } : { status: "unavailable" },
    checkSection: async () => null,
    critique: async (data) => ({
      answer: { interest: "wait", counter: "counterexample", verdict: "not proven" },
      receipt: {},
      input: packet(data),
    }),
  };
}
test("web-only runtime omits inherited secrets and refuses local tools", () => {
  assert.equal(environment().TAURIC_API_KEY, undefined);
  assert.ok(args(true).includes("read-only"));
  assert.ok(!args(false).includes("--search"));
  for (const type of ["command_execution", "mcp_tool_call", "file_change", "collab_tool_call"]) {
    assert.throws(() => stream().push(JSON.stringify({ type: "item.started", item: { type } })), /forbidden/);
  }
});
test("live result requires an observed search, valid JSON, and a successful turn", () => {
  const schema = z.strictObject({ ok: z.boolean() });
  const s = stream();
  const send = (type, text) => s.push(JSON.stringify({ type: "item.completed", item: { type, text } }));
  send("agent_message", '{"ok":true}');
  assert.throws(() => s.finish(schema, true, 0), /no live/);
  send("web_search");
  assert.throws(() => s.finish(schema, false, 0), /unexpected/);
  assert.equal(s.finish(schema, true, 0).receipt.usage, null);
  send("agent_message", "{");
  assert.throws(() => s.finish(schema, true, 0), SyntaxError);
  for (const msg of ["401 auth", "429 quota", "503 temporary"]) {
    s.push(JSON.stringify({ type: "turn.failed", error: { message: `${msg} DUMMY_SECRET` } }));
    assert.throws(
      () => s.finish(schema, true, 1),
      (e) => !e.message.includes("DUMMY_SECRET"),
    );
  }
});
test("verbatim matching records page and preserves word boundaries", async () => {
  assert.deepEqual(match(["first", "UP to six billion dollars."], claim.quote), { page: 2, offset: 0 });
  assert.equal(match(["up to six billion dollarsX"], claim.quote), null);
  assert.equal(match(["up to five billion dollars"], claim.quote), null);
  for (const url of [
    "http://www.sec.gov",
    "https://sec.gov.attacker.test",
    "https://localhost",
    "https://a@sec.gov",
  ]) {
    assert.equal((await verify({ ...claim, url }, false)).status, "domain");
  }
});
test("one follow-up, unique companies and only matched excerpts reach a fresh critic", async () => {
  const data = await research(event, cut, false, mock());
  assert.equal(data.rounds.length, 2);
  assert.equal(data.claims.length, 2);
  assert.deepEqual(
    data.firms.map((f) => f.symbol),
    ["ABC"],
  );
  const p = data.critic.input;
  assert.equal(p.question, base.question);
  assert.equal(p.excerpts.length, 1);
  assert.doesNotMatch(JSON.stringify(p), /initial theory|unsupported|unconfirmed detail/);
});
test("cap and minimum change evidence without creating profit or a position", async () => {
  const other = { ...base, claims: [{ ...claim, quote: "a minimum of six billion dollars" }] };
  const [a, b] = await Promise.all([base, other].map((c) => research(event, cut, false, mock(c))));
  assert.notDeepEqual(a.critic.input.excerpts, b.critic.input.excerpts);
  assert.match(render({ created: cut, cases: [a] }, "x"), /상한 표현/);
  assert.match(render({ created: cut, cases: [b] }, "x"), /최소 물량/);
  assert.deepEqual(a.firms, b.firms);
  assert.equal(a.firms[0].values, null);
  assert.equal(b.position, undefined);
});
test("quota, timeouts and unavailable login do not trigger retry or paid fallback", async () => {
  for (const message of ["Codex quota", "Codex authentication", "Codex time limit"]) {
    let calls = 0;
    const data = await research(event, cut, false, {
      search() {
        calls++;
        throw Error(message);
      },
    });
    assert.equal(calls, 1);
    assert.equal(data.critic, null);
    assert.equal(data.gaps.length, 1);
  }
  const m = mock();
  const data = await research(event, cut, false, {
    ...m,
    search: () => ({ answer: base, receipt: { usage: null } }),
  });
  assert.equal(data.rounds.length, 1);
  assert.match(data.gaps[0], /미집계/);
});
test("offline cache miss never invokes a provider", async () => {
  let count = 0;
  await assert.rejects(
    memo(["unused-test"], false, () => count++),
    /not cached/,
  );
  assert.equal(count, 0);
});
test("failed follow-up preserves first result and no unverified rationale leaks into HTML", async () => {
  const m = mock({ ...base, thesis: "<script>bad()</script>" });
  const data = await research(event, cut, false, {
    ...m,
    search: (...a) => {
      if (a[3]) throw Error("Codex time limit");
      return m.search(...a);
    },
    verify: () => ({ status: "domain" }),
  });
  assert.equal(data.rounds.length, 1);
  const run = { cases: [data], created: cut };
  const html = render(run, "key");
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /unverified amount|<script>/);
  assert.match(html, /시간 초과/);
  assert.equal(render(JSON.parse(JSON.stringify(run)), "key"), html);
});
