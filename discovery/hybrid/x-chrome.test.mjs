import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { chromium } from "playwright-core";
import { blocked } from "./experts/analysis.mjs";
import { closeChrome, closeTab, ownedGroup } from "./experts/chrome-lifecycle.mjs";
import { init, put, recall, remember } from "./experts/db.mjs";
import { dueSources } from "./experts/operation.mjs";
import { collectSources } from "./experts/sources.mjs";
import { readX, xSnapshot } from "./experts/x-chrome.mjs";
import { accountMenu } from "./experts/x-profile.mjs";
import { journal } from "./memory/journal.mjs";

const published = "2026-01-01T01:00:00.000Z";
const ids = Array.from({ length: 19 }, (_, i) => String(11000000000 + i));
const [head, second, stale] = ids;
const identity = (id) => ({ id, published });
const row = (id) => ({ ...identity(id), text: "own", urls: [] });

test("a late gallery never produces a spurious edit or hides a real text change", () => {
  const db = journal(":memory:");
  init(db);
  try {
    const save = (media, text = "body") =>
      put(
        db,
        "x:example",
        {
          id: head,
          published,
          transport: "x-chrome",
          media,
          text,
        },
        published,
      );
    const photo = { url: "https://pbs.twimg.com/media/example" };
    assert.equal(save([photo]), 1);
    assert.equal(save([]), 0);
    assert.equal(save([photo]), 0);
    assert.equal(save([], "updated"), 1);
    assert.equal(save([photo], "updated"), 1);
  } finally {
    db.close();
  }
});

test("newest and waiting work both progress under a single time budget", async () => {
  const queue = ids.slice(2);
  const visited = [];
  let time = 0;
  const result = await readX(
    "current",
    queue,
    async (_name, id, ms) => {
      if (!id) return { rows: [identity(head), identity(second)] };
      visited.push(id);
      assert.ok(ms <= 5000);
      time += ms;
      return id === stale ? { issue: "시간 초과" } : { rows: [row(id)] };
    },
    () => time,
  );
  assert.deepEqual(visited, [head, stale, second, ids[3]]);
  assert.equal(result.full, 2);
  assert.deepEqual(result.pending, [...ids.slice(4), stale]);
});
test("truncation, missing access and conflicting author time never count as complete", async () => {
  const result = await readX("guest", [], async (_name, id) => {
    if (!id) return { rows: ids.slice(0, 4).map(identity) };
    if (id === head) return { rows: [{ ...row(head), preview: true }] };
    if (id === second) return { rows: [{ ...row(second), published: "2025-01-01T00:00:00Z" }] };
    return { issue: "HTTP 429", stop: true };
  });
  assert.equal(result.stop, true);
  assert.equal(result.full, 0);
  assert.deepEqual(
    result.results.map((x) => x.id),
    [head],
  );
  assert.deepEqual(result.pending, [ids[3], head, second, stale]);
});
test("the original key and the new handle stay private", () => {
  const config = { sources: ["x:old_name"], x: { handles: { old_name: "new_name" } } };
  for (const name of ["OLD_NAME", "NEW_NAME"]) assert.ok(blocked({ title: name }, config));
});
test("reuse one startup tab across four accounts, verify closure before closing the profile", async () => {
  const db = journal(":memory:");
  init(db);
  const visits = [];
  const pauses = [];
  let opens = 0,
    closed = false;
  const page = {
    goto: async (url) => {
      visits.push(url);
      return { status: () => 404 };
    },
    close: async () => {
      closed = true;
    },
    isClosed: () => closed,
  };
  const context = { pages: () => (closed ? [] : [page]), close: async () => assert.ok(closed) };
  try {
    const sources = ["alpha", "beta", "gamma", "delta"].map((n) => `x:${n}`);
    const stats = await collectSources(
      db,
      { sources },
      {
        onlyX: true,
        sleep: async (ms) => pauses.push(ms),
        openProfile: async () => {
          opens++;
          return context;
        },
      },
    );
    assert.deepEqual(
      visits,
      sources.map((n) => `https://x.com/${n.slice(2)}`),
    );
    assert.equal(stats.length, 4);
    assert.deepEqual(pauses, [30000, 30000, 30000]);
    assert.equal(opens, 1);
    const cycle = JSON.parse(recall(db, "x/lifecycle"));
    assert.equal(cycle.tabs, 1);
    assert.equal(cycle.remainingTabs, 0);
    assert.equal(cycle.tabClosed, true);
    assert.equal(cycle.accounts, 4);
    assert.equal(cycle.complete, 0);
    assert.equal(cycle.verified, false);
  } finally {
    db.close();
  }
});
test("a stale tab is retried and a lost acknowledgement is verified", async () => {
  let closes = 0;
  const page = {
    close: async () => {
      closes++;
      if (closes === 2) throw Error("lost ack");
    },
    isClosed: () => closes >= 2,
  };
  assert.equal(await closeTab(page, { pages: () => (closes < 2 ? [page] : []) }), true);
  assert.equal(closes, 2);
  assert.equal(await closeTab({ close: () => new Promise(() => {}), isClosed: () => false }, null, 5), false);
});
test("stalled close is bounded and only escalates while the owned group remains", async () => {
  const hang = { close: () => new Promise(() => {}) };
  const limits = { grace: 5, escalation: 5 };
  const signals = [];
  const group = { alive: () => signals.length < 2, signal: (name) => signals.push(name) };
  assert.deepEqual(await closeChrome(hang, group, limits), { exit: "SIGKILL", verified: true });
  assert.deepEqual(signals, ["SIGTERM", "SIGKILL"]);
  assert.deepEqual(await closeChrome(hang, null, limits), { exit: "failed", verified: false });
  assert.deepEqual(await closeChrome({ close: async () => {} }, group, limits), {
    exit: "normal",
    verified: true,
  });
  assert.equal(signals.length, 2);
});

test("a lost close response never blocks an already verified exit", { timeout: 1500 }, async () => {
  let alive = true;
  const resource = {
    close: () => {
      alive = false;
      return new Promise(() => {});
    },
  };
  const group = { alive: () => alive, signal: () => assert.fail("already exited") };
  const result = await closeChrome(resource, group, { grace: 5000 });
  assert.deepEqual(result, { exit: "normal", verified: true });
});

test("a delayed exit cleans up only the disposable test browser and leaves a separate browser running", {
  skip: process.env.TA_CHROME_TEST !== "1" || process.platform !== "darwin",
}, async () => {
  const sentinel = await chromium.launch({ channel: "chrome", headless: true });
  let subject;
  try {
    subject = await chromium.launchPersistentContext("", { channel: "chrome", headless: true });
    const group = await ownedGroup(subject.browser());
    assert.ok(group?.alive());
    const result = await closeChrome({ close: () => new Promise(() => {}) }, group, {
      grace: 25,
      escalation: 1800,
    });
    assert.ok(result.verified);
    assert.ok(["SIGTERM", "SIGKILL"].includes(result.exit));
    assert.equal(group.alive(), false);
    const page = await sentinel.newPage();
    assert.equal(await page.evaluate(() => 6 * 7), 42);
  } finally {
    await subject?.close().catch(() => {});
    await sentinel.close();
  }
});
test("login walls stop the batch without clearing pending IDs or reading a file", async () => {
  const db = journal(":memory:");
  init(db);
  remember(db, "x/pending/x:user", JSON.stringify([head]));
  let navigations = 0,
    closed = 0;
  const stats = await collectSources(
    db,
    {
      sources: ["x:user", "x:second", "threads:untouched"],
      get exports() {
        throw Error("no exports allowed");
      },
    },
    {
      onlyX: true,
      openProfile: async () => ({
        newPage: async () => ({
          goto: async () => {
            navigations++;
            return { status: () => 403 };
          },
          close: async () => {
            closed++;
          },
        }),
        close: async () => {
          closed++;
        },
      }),
    },
  );
  assert.equal(navigations, 1);
  assert.equal(closed, 2);
  assert.equal(stats.length, 2);
  assert.equal(stats[0].status, "HTTP 403");
  assert.match(stats[1].status, /보류/);
  assert.equal(recall(db, "x/pending/x:user"), JSON.stringify([head]));
  assert.equal(recall(db, "collected"), undefined);
  db.close();
});

test("X has its own hourly clock, respects longer server holds and stops at the trial deadline", () => {
  const db = journal(":memory:");
  init(db);
  const config = {
    sources: ["x:one", "threads:two"],
    interval: 30,
    x: { interval: 60, trialUntil: "2026-01-04T10:00:00+09:00" },
  };
  const at = (min) => new Date(Date.parse(published) + min * 60000).toISOString();
  const due = (min) => dueSources(db, config, at(min));
  try {
    remember(db, "x/lifecycle", JSON.stringify({ at: published }));
    remember(db, "collected", published);
    assert.deepEqual(due(30), ["threads:two"]);
    remember(db, "collected", at(30));
    assert.deepEqual(due(59), []);
    assert.deepEqual(due(60), config.sources);
    remember(db, "x/started", at(60));
    remember(db, "x/retryAt", at(150));
    assert.deepEqual(due(120), ["threads:two"]);
    assert.deepEqual(due(150), config.sources);
    assert.deepEqual(due(72 * 60), ["threads:two"]);
  } finally {
    db.close();
  }
});

test("resume a limited account next cycle, then skip unchanged posts and revisit edits", async () => {
  const db = journal(":memory:");
  init(db);
  const config = { sources: ["x:one", "x:two", "x:three"], x: { interval: 60, trialUntil: "2099-01-01" } };
  const visits = [],
    pauses = [];
  let path,
    limit = true,
    text = "own";
  const tab = new EventEmitter();
  tab.goto = async (url) => {
    path = new URL(url).pathname;
    visits.push(path);
    return { status: () => (limit && path === `/two/status/${head}` ? 429 : 200) };
  };
  const snapshot = () => ({ rows: [{ ...row(head), photos: 0, text }] });
  tab.waitForFunction = async () => ({ jsonValue: snapshot, dispose: async () => {} });
  tab.waitForTimeout = async () => {};
  tab.evaluate = snapshot;
  tab.close = async () => {};
  const cycle = () =>
    collectSources(db, config, {
      onlyX: true,
      sleep: async (ms) => pauses.push(ms),
      openProfile: async () => ({ newPage: async () => tab, close: async () => {} }),
    });
  try {
    put(db, "x:one", { ...row(head), transport: "export" }, published);
    const first = await cycle();
    assert.equal(first[0].added, 0);
    assert.equal(first[0].direct, 1);
    assert.deepEqual(visits.splice(0), ["/one", `/one/status/${head}`, "/two", `/two/status/${head}`]);
    assert.deepEqual(pauses.splice(0), [8000, 30000, 8000]);
    assert.match(first[2].status, /이월/);
    assert.equal(recall(db, "x/resume"), "x:two");
    assert.deepEqual(JSON.parse(recall(db, "x/pending/x:two")), [head]);
    assert.equal(JSON.parse(recall(db, "x/lifecycle")).limited, true);
    limit = false;
    await cycle();
    assert.deepEqual(visits.splice(0), [
      "/two",
      `/two/status/${head}`,
      "/three",
      `/three/status/${head}`,
      "/one",
    ]);
    assert.equal(recall(db, "x/pending/x:two"), "[]");
    assert.equal(recall(db, "x/resume"), "");
    await cycle();
    assert.deepEqual(visits.splice(0), ["/one", "/two", "/three"]);
    assert.equal(JSON.parse(recall(db, "x/lifecycle")).reused, 3);
    text = "edited";
    assert.equal(
      (await cycle()).reduce((n, s) => n + s.added, 0),
      3,
    );
  } finally {
    db.close();
  }
});

test("a rate-limited timeline behind a loaded page stops further visits and releases its listener", async () => {
  const db = journal(":memory:");
  init(db);
  const tab = new EventEmitter();
  let visits = 0;
  tab.goto = async () => {
    visits++;
    tab.emit("response", {
      status: () => 429,
      url: () => "https://x.com/",
      headers: () => ({ "retry-after": "7200" }),
    });
    return { status: () => 200 };
  };
  tab.waitForFunction = async () => {
    throw Object.assign(Error(), { name: "TimeoutError" });
  };
  tab.close = async () => {};
  try {
    const stats = await collectSources(
      db,
      { sources: ["x:one", "x:two"] },
      {
        openProfile: async () => ({ newPage: async () => tab, close: async () => {} }),
        onlyX: true,
      },
    );
    assert.equal(visits, 1);
    assert.equal(tab.listenerCount("response"), 0);
    assert.equal(stats[0].status, "HTTP 429");
    assert.ok(Date.parse(recall(db, "x/retryAt")) > Date.now() + 7100000);
    assert.equal(JSON.parse(recall(db, "x/lifecycle")).complete, 0);
  } finally {
    db.close();
  }
});

// No network or sign-in. The browser only receives synthetic documents.
test("Chrome DOM, profile ownership, article identity, alias history, and duplicate replay", {
  skip: process.env.TA_CHROME_TEST !== "1",
}, async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const db = journal(":memory:");
  init(db);
  const config = { sources: ["x:former"], x: { mode: "chrome", handles: { former: "current" } } };
  const article = (name, id, content, extra = "") =>
    `<article data-testid="tweet"><div data-testid="User-Name"><a href="/${name}">@${name}</a><a href="/${name}/status/${id}"><time datetime="${published}"></time></a></div><div data-testid="tweetText">${content}</div>${extra}</article>`;
  const quote = `<div role="link">${article("current", second, "not mine")}</div>`;
  const target = article("current", head, 'body<br>only<img alt="!" src="/emoji">', quote);
  const pinned = article("current", stale, "old", '<div data-testid="socialContext">메인에 올림</div>');
  const other = article("other", second, "other", quote);
  const html = (body) => `<a data-testid="AppTabBar_Home_Link"></a><main>${body}</main>`;
  const visits = [];
  const openProfile = async () => {
    const ctx = await browser.newContext({ serviceWorkers: "block" });
    await ctx.route("**/*", (r) => {
      if (r.request().resourceType() !== "document") return r.abort();
      const path = new URL(r.request().url()).pathname;
      visits.push(path);
      return r.fulfill({
        contentType: "text/html; charset=utf-8",
        body: html(path === "/current" ? pinned + other + target : target + other),
      });
    });
    return ctx;
  };
  try {
    const pauses = [];
    const sleep = async (ms) => pauses.push(ms);
    const one = await collectSources(db, config, { onlyX: true, openProfile, sleep });
    assert.equal(one[0].direct, 1);
    assert.equal(JSON.parse(recall(db, "x/lifecycle")).complete, 1);
    assert.equal(one[0].added, 1);
    const first = db.get("SELECT * FROM expert_posts");
    const actual = JSON.parse(first.body);
    assert.equal(first.source, "x:former");
    assert.equal(actual.transport, "x-chrome");
    assert.equal(actual.text, "body\nonly!");
    assert.equal(actual.attachments, 0);
    assert.equal(actual.quote.text, "not mine");
    assert.equal(actual.quote.url, `https://x.com/current/status/${second}`);
    assert.equal(actual.quote.attachments, 0);
    assert.equal(actual.url, `https://x.com/current/status/${head}`);
    assert.deepEqual(visits, ["/current", `/current/status/${head}`]);
    const replay = await collectSources(db, config, { openProfile, sleep });
    assert.equal(replay[0].added, 0);
    assert.match(replay[0].status, /재사용 1건/);
    assert.deepEqual(visits, ["/current", `/current/status/${head}`, "/current"]);
    assert.deepEqual(pauses, [8000]);
    assert.equal(db.get("SELECT count(*) n FROM expert_posts").n, 1);
    const ctx = await openProfile();
    const page = await ctx.newPage();
    await page.goto("https://x.com/current");
    await page.setContent(html(target + target));
    const snapshot = () => page.evaluate(xSnapshot, { name: "current", id: head, menu: accountMenu });
    assert.match((await snapshot()).issue, /불명확/);
    const card = `<div role="link"><div data-testid="User-Name"><span>@Original</span> ·
      <time datetime="${published}"></time></div><div data-testid="tweetText">other<br>claim</div>
      <a href="/Original/status/${second}/photo/1"><img src="https://pbs.twimg.com/media/abc"></a></div>`;
    await page.setContent(html(article("current", head, "✅", card) + other));
    const [withQuote] = (await snapshot()).rows;
    assert.equal(withQuote.text, "✅");
    assert.deepEqual(withQuote.urls, []);
    assert.equal(withQuote.quote.handle, "original");
    assert.equal(withQuote.quote.text, "other\nclaim");
    assert.equal(withQuote.quote.url, `https://x.com/original/status/${second}`);
    assert.equal(withQuote.quote.urls.length, 1);
    await page.setContent(html(article("current", head, "comment") + other));
    assert.equal((await snapshot()).rows[0].quote, undefined);
    await page.setContent(html(other));
    assert.equal(await snapshot(), false);
    await page.setContent(html("<div>계정이 존재하지 않음</div>"));
    assert.equal((await snapshot()).issue, "계정명 확인 필요");
    await page.setContent(html(target.replace('href="/current"', 'href="/somebody"')));
    assert.equal(await snapshot(), false);
    await ctx.close();
    // A card without a permalink can silently clip a long post. Its timestamp
    // opens the original in-place. Replaying the card reuses the verified copy.
    const more = "abc".repeat(92);
    const original = `/external/status/${stale}`;
    let opened = 0;
    const clippedProfile = async () => {
      const context = await openProfile();
      await context.route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === original) {
          opened++;
          return route.fulfill({
            contentType: "text/html",
            body: html(article("external", stale, more + " FULL")),
          });
        }
        const short = `<div role="link" onclick="location.href='${original}'">
          <div data-testid="User-Name">@external · <time datetime="${published}">then</time></div>
          <div data-testid="tweetText">${more}</div></div>`;
        return route.fulfill({ contentType: "text/html", body: html(article("current", head, "ok", short)) });
      });
      return context;
    };
    const capture = () => collectSources(db, config, { onlyX: true, openProfile: clippedProfile, sleep });
    assert.equal((await capture())[0].added, 1);
    const saved = JSON.parse(db.get("SELECT body FROM expert_posts ORDER BY seq DESC LIMIT 1").body);
    assert.equal(saved.quote.text, more + " FULL");
    assert.equal(saved.quote.verified, true);
    assert.equal((await capture())[0].added, 0);
    assert.equal(opened, 1);
    assert.deepEqual(pauses, [8000, 8000, 8000]);
  } finally {
    await browser.close();
    db.close();
  }
});
