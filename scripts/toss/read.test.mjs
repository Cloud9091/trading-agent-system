import assert from "node:assert/strict";
import test from "node:test";
import { readToss } from "./read.mjs";

function fixture() {
  const log = [];
  let token;
  const vault = (action, value) => {
    if (action === "save-token") token = value;
    if (action === "credentials") return { client_id: "abc", client_secret: "x+y&z" };
    if (action === "token") return token;
  };
  const send = async (url, init) => {
    assert.equal(init.redirect, "error");
    assert.equal(new URL(url).origin, "https://openapi.tossinvest.com");
    log.push(url);
    if (url.endsWith("/oauth2/token")) {
      assert.equal(init.method, "POST");
      assert.equal(init.body.get("client_secret"), "x+y&z");
      return Response.json({ access_token: "test-token", expires_in: 86400 });
    }
    assert.equal(init.method, "GET");
    assert.equal(init.headers.Authorization, "Bearer test-token");
    if (url.endsWith("/accounts"))
      return Response.json({ result: [{ accountNo: "hidden", accountSeq: 1, accountType: "BROKERAGE" }] });
    if (url.endsWith("/holdings")) {
      assert.equal(init.headers["X-Tossinvest-Account"], "1");
      return Response.json({ result: { items: [{ symbol: "AAPL", quantity: "2" }] } });
    }
    assert.equal(init.headers["X-Tossinvest-Account"], undefined);
    return Response.json({ result: [{ symbol: "005930" }, { symbol: "AAPL" }] });
  };
  return { vault, log, run: (...args) => readToss(args, vault, send) };
}

test("first call obtains a token, GETs reuse them and omit full account numbers", async () => {
  const { run, log } = fixture();

  await run("stocks", "AAPL");
  await run("prices", "005930", "aapl");
  assert.deepEqual(await run("accounts"), [{ accountType: "BROKERAGE", accountSeq: 1 }]);
  assert.equal((await run("holdings", "1"))[0].quantity, "2");
  assert.deepEqual(
    log.map((x) => new URL(x).pathname),
    ["/oauth2/token", "/api/v1/stocks", "/api/v1/prices", "/api/v1/accounts", "/api/v1/holdings"],
  );
});
test("reject order routes and unexpected parameters before accessing credentials", async () => {
  for (const args of [
    ["orders"],
    ["../orders"],
    ["stocks", "AAPL&other=x"],
    ["holdings", "1\nX"],
    ["connect", "extra"],
  ]) {
    await assert.rejects(
      readToss(args, () => assert.fail()),
      /사용법|종목 코드/,
    );
  }
});
test("concurrent near-expiry calls renew once and reuse the saved token", async () => {
  const { vault, run, log } = fixture();
  vault("save-token", { access: "old", expires: Date.now() + 240000 });
  await Promise.all([run("stocks", "AAPL"), run("prices", "AAPL")]);
  assert.equal(log.filter((x) => x.endsWith("/token")).length, 1);
});
test("retry exactly once on 401, never echo server content", async () => {
  const { vault } = fixture();
  vault("save-token", { access: "old", expires: Date.now() + 86400000 });
  let attempts = 0,
    auth = 0;
  const send = async (_url, init) => {
    if (init.method === "POST") {
      auth++;
      return Response.json({ access_token: "new", expires_in: 86400 });
    }
    assert.equal(init.headers.Authorization, attempts++ ? "Bearer new" : "Bearer old");
    return new Response("secret", { status: 401 });
  };
  await assert.rejects(
    readToss(["accounts"], vault, send),
    (e) => e.status === 401 && !e.message.includes("secret"),
  );
  assert.equal(attempts, 2);
  assert.equal(auth, 1);
});
test("do not replay permission or quota errors", async () => {
  const { vault, run } = fixture();
  await run("connect");
  for (const status of [403, 429]) {
    let count = 0;
    await assert.rejects(
      readToss(["accounts"], vault, async () => {
        count++;
        return new Response("secret", { status });
      }),
      (e) => e.status === status,
    );
    assert.equal(count, 1);
  }
});
test("401 accepts a token concurrently issued by another reader", async () => {
  const { vault } = fixture();
  vault("save-token", { access: "old", expires: Date.now() + 86400000 });
  let count = 0;
  const rows = await readToss(["stocks", "AAPL"], vault, async (_url, init) => {
    assert.equal(init.method, "GET");
    if (!count++) {
      vault("save-token", { access: "fresh", expires: Date.now() + 86400000 });
      return new Response(null, { status: 401 });
    }
    assert.equal(init.headers.Authorization, "Bearer fresh");
    return Response.json({ result: [{ symbol: "AAPL" }] });
  });
  assert.equal(rows[0].symbol, "AAPL");
  assert.equal(count, 2);
});
