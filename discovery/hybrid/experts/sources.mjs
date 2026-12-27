import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { root } from "../store.mjs";
import { closeChrome, closeTab, ownedGroup } from "./chrome-lifecycle.mjs";
import { activeSources, clean, iso, posts, put, recall, remember } from "./db.mjs";
import { collectX } from "./x-chrome.mjs";
import { openXProfile } from "./x-profile.mjs";

const folder = new URL("experts/images/", root);
async function get(url, options = {}, limits) {
  const r = await fetch(url, { signal: AbortSignal.timeout(12000), redirect: "error", ...options });
  if (r.status === 429) limits?.record(r.headers.get("retry-after"));
  if (!r.ok) throw Error(`HTTP ${r.status}`);
  return r;
}
export function rss(xml, name) {
  const field = (s, k) =>
    s
      .match(new RegExp(`<${k}>(.*?)</${k}>`, "s"))?.[1]
      ?.replace(/^<!\[CDATA\[|\]\]>$/g, "")
      .trim();
  return Array.from(xml.matchAll(/<item>(.*?)<\/item>/gs), ([, s]) => {
    const id = field(s, "link")?.match(/\/(\d+)(?:[?#]|$)/)?.[1];
    return {
      id,
      published: iso(field(s, "pubDate")),
      url: `https://blog.naver.com/${name}/${id}`,
      title: field(s, "title"),
      text: clean(field(s, "description")?.replace(/<[^>]*>/g, " ")),
      preview: true,
      transport: "rss",
    };
  }).filter((x) => x.id && x.published);
}
async function images(urls, signal, limits) {
  const media = [];
  for (const raw of [...new Set(urls.filter(Boolean))].slice(0, 12)) {
    try {
      const url = new URL(raw);
      if (
        url.protocol !== "https:" ||
        url.port ||
        !/\.(?:pstatic\.net|naver\.net|cdninstagram\.com|fbcdn\.net|twimg\.com)$/.test(url.hostname)
      )
        continue;
      const ref = url.origin + url.pathname;
      try {
        if (limits?.hit) throw Error("HTTP 429");
        const r = await get(url, signal ? { signal } : {}, limits);
        if (
          !/^image\/(png|jpeg|webp|avif)/.test(r.headers.get("content-type")) ||
          Number(r.headers.get("content-length")) > 6000000
        )
          throw Error();
        const bytes = Buffer.from(await r.arrayBuffer());
        if (bytes.length > 6000000) throw Error();
        const file = createHash("sha256").update(bytes).digest("hex");
        mkdirSync(folder, { recursive: true, mode: 0o700 });
        if (!existsSync(new URL(file, folder))) writeFileSync(new URL(file, folder), bytes, { mode: 0o600 });
        media.push({ url: ref, file });
      } catch {
        media.push({ url: ref });
      }
    } catch {}
  }
  return media;
}
async function blog(name, page, cut, known) {
  const items = rss(await (await get(`https://rss.blog.naver.com/${name}.xml`)).text(), name);
  if (!items.length) throw Error("empty feed");
  const results = [];
  for (const item of items
    .filter((x) => Date.parse(cut) - Date.parse(x.published) < 120 * 3600000)
    .slice(0, 10)) {
    const old = known(item.id);
    if (
      old &&
      !old.preview &&
      old.title === item.title &&
      old.summary === item.text &&
      old.checkedDay === cut.slice(0, 10)
    )
      continue;
    try {
      const tab = await page();
      await tab.goto(`https://m.blog.naver.com/${name}/${item.id}`, {
        waitUntil: "domcontentloaded",
        timeout: 12000,
      });
      const content = await tab
        .locator(".se-main-container")
        .first()
        .evaluate(
          (el) => ({
            // biome-ignore lint/performance/useDomNodeTextContent: Preserve rendered line breaks and exclude hidden text.
            text: el.innerText,
            urls: Array.from(
              el.querySelectorAll(".se-image img"),
              (i) => i.dataset.src || i.currentSrc || i.src,
            ),
          }),
          undefined,
          { timeout: 5000 },
        );
      if (clean(content.text).length >= item.text.length * 0.8) {
        item.summary = item.text;
        item.text = `${item.title}\n${clean(content.text)}`;
        item.transport = "blog";
        item.preview = false;
        item.checkedDay = cut.slice(0, 10);
        item.media = await images(content.urls);
        item.attachments = content.urls.length;
      }
    } catch {}
    results.push(item);
  }
  return {
    results,
    status: results.some((x) => x.preview) ? "RSS 요약 일부" : "RSS 확인",
    latest: items[0].published,
  };
}
async function threads(name, page, cut, known) {
  const tab = await page();
  const r = await tab.goto(`https://www.threads.com/@${name}`, {
    waitUntil: "domcontentloaded",
    timeout: 18000,
  });
  if (r.status() >= 400) throw Error(`HTTP ${r.status()}`);
  await tab.locator('a[href*="/post/"] time').first().waitFor({ timeout: 10500 });
  const found = new Map();
  for (let i = 0; i < 3; i++) {
    await tab.waitForTimeout(1100);
    const list = await tab.evaluate((handle) => {
      const rows = [];
      for (const t of document.querySelectorAll('a[href*="/post/"] time')) {
        const a = t.closest("a");
        const match = a.pathname.match(/^\/@([^/]+)\/post\/([\w-]+)/);
        if (!match || match[1].toLowerCase() !== handle.toLowerCase()) continue;
        let el = a;
        while (
          el.parentElement &&
          el.parentElement.querySelectorAll("time").length === 1 &&
          el.parentElement !== document.body
        )
          el = el.parentElement;
        // biome-ignore lint/performance/useDomNodeTextContent: Preserve rendered line breaks and exclude hidden text.
        const lines = el.innerText.split("\n").map((x) => x.trim());
        // biome-ignore lint/performance/useDomNodeTextContent: Preserve rendered line breaks and exclude hidden text.
        const start = lines.indexOf(t.innerText.trim());
        while (
          lines.length &&
          /^(?:[\d.,]+(?:만|천|K|M)?|\d+\/\d+|좋아요|답글|공유|리포스트)?$/i.test(lines.at(-1))
        )
          lines.pop();
        const text = lines.slice(Math.max(0, start + 1)).join("\n");
        const urls = Array.from(
          el.querySelectorAll("img"),
          (im) => (im.naturalWidth > 140 || im.width > 100) && im.src,
        ).filter(Boolean);
        const group = el.parentElement;
        const related =
          group && group.querySelectorAll("time").length <= 6
            ? Array.from(group.querySelectorAll("a[href*='/post/'] time"), (n) => n.closest("a").pathname)
                .filter((p) => p.startsWith(`/@${handle}/post/`))
                .map((p) => p.split("/")[3])
            : [];
        rows.push({ id: match[2], url: a.origin + a.pathname, published: t.dateTime, text, urls, related });
      }
      return rows;
    }, name);
    for (const x of list) if (x.published && (x.text || x.urls.length)) found.set(x.id, x);
    if (list.some((x) => Date.parse(cut) - Date.parse(x.published) > 120 * 3600000) && i > 0) break;
    await tab.mouse.wheel(0, 2400);
  }
  if (!found.size) throw Error("empty profile");
  const results = [];
  for (const { urls, ...x } of found.values()) {
    const old = known(x.id);
    if (
      old?.transport === "threads" &&
      old.text === clean(x.text) &&
      old.attachments === urls.length &&
      old.media.every((m) => m.file)
    )
      continue;
    results.push({
      ...x,
      transport: "threads",
      preview: /더 보기|more…|…$/.test(x.text),
      media: await images(urls),
      attachments: urls.length,
    });
  }
  return {
    results,
    status: "공개 프로필 일부",
    latest: [...found.values()]
      .map((x) => iso(x.published))
      .sort()
      .at(-1),
  };
}
async function xapi(name, token) {
  const json = async (path) =>
    (
      await get(`https://api.x.com/2/users/${path}`, { headers: { Authorization: `Bearer ${token}` } })
    ).json();
  const user = await json(`by/username/${encodeURIComponent(name)}`);
  if (!user.data?.id) throw Error("unknown user");
  const data = await json(
    user.data.id +
      "/tweets?max_results=20&tweet.fields=created_at,conversation_id,note_tweet,attachments&expansions=attachments.media_keys&media.fields=url&exclude=retweets",
  );
  if (!Array.isArray(data.data) && data.meta?.result_count !== 0) throw Error("no results");
  const results = [];
  for (const x of data.data ?? []) {
    const keys = x.attachments?.media_keys ?? [];
    results.push({
      id: x.id,
      text: x.note_tweet?.text || x.text,
      transport: "api",
      url: `https://x.com/${name}/status/${x.id}`,
      published: x.created_at,
      thread: x.conversation_id,
      media: await images(keys.map((k) => data.includes?.media?.find((y) => y.media_key === k)?.url)),
      attachments: keys.length,
    });
  }
  return { results, status: "API 최근 20건", latest: results[0]?.published };
}
// Local exports are optional. Missing channels never prevent public collection.
export function imported(config, cut) {
  const rows = new Map(activeSources(config).map((k) => [k, []]));
  const paths = config.exports
    ? Array.from({ length: 6 }, (_, i) =>
        join(
          config.exports,
          `${new Date(Date.parse(cut) + 32400000 - i * 86400000).toISOString().slice(0, 10)}.json`,
        ),
      ).reverse()
    : [];
  if (config.inbox) paths.push(config.inbox);
  for (const file of paths) {
    if (!existsSync(file)) continue;
    const data = JSON.parse(readFileSync(file, "utf8"));
    for (const x of data) {
      if (!rows.has(x.source)) continue;
      const id = String(x.external_id || x.id || x.url || "")
        .split("?")[0]
        .split("/")
        .filter(Boolean)
        .at(-1);
      const restricted = /^(kakao|community):/.test(x.source);
      rows.get(x.source).push({
        id,
        transport: "export",
        text: x.text || x.summary,
        url: x.url,
        published: x.published_at,
        received: x.collected_at,
        preview: x.source.startsWith("naver_blog:") || x.quality_flag === "partial",
        restricted: restricted && x.allowAnalysis !== true,
        withdrawn: x.withdrawn === true,
        related: x.related_posts?.map((y) => y.external_id),
        attachments: x.images?.length,
        media: x.images?.map((y) => ({ url: y.url?.split("?")[0], alt: y.alt_text })),
      });
    }
  }
  return rows;
}
export async function collectSources(
  db,
  config,
  { onlyX = false, openProfile = openXProfile, sleep = wait } = {},
) {
  const cut = new Date().toISOString();
  const mode = config.x?.mode ?? "chrome";
  const xSources = activeSources(config).filter((k) => k.startsWith("x:"));
  if (!process.env.NODE_TEST_CONTEXT && config.sources.length)
    throw Error("No personal sources in the G1.5 lab");
  const others = onlyX ? [] : config.sources.filter((k) => !k.startsWith("x:"));
  const imports = mode === "file" ? [...others, ...xSources] : others;
  const withX = xSources.length > 0 && mode === "chrome";
  const run = { at: cut, tabs: 0, accounts: xSources.length, complete: 0, posts: 0, reused: 0 };
  const limits = {
    hit: false,
    record(value) {
      this.hit = true;
      const until = /^\d+$/.test(value) ? Date.now() + Number(value) * 1000 : Date.parse(value);
      if (Number.isFinite(until) && until > (this.until ?? 0) && until < 8640000000000000) this.until = until;
    },
  };
  const postMs = (config.x?.postDelaySeconds ?? 8) * 1000;
  const accountMs = (config.x?.accountDelaySeconds ?? 30) * 1000;
  // Listen across pauses as well as navigation. Never store headers or request URLs.
  function onResponse(response) {
    if (response.status() === 429 && /(^|\.)(x|twimg)\.com$/i.test(new URL(response.url()).hostname))
      limits.record(response.headers?.()["retry-after"]);
  }
  const start = performance.now();
  let browser,
    group,
    xContext,
    xTab,
    xStop,
    archive,
    broken = false;
  try {
    if (imports.length) archive = imported({ ...config, sources: imports }, cut);
  } catch {
    broken = true;
  }
  async function publicSource(fn, name, known) {
    let page;
    try {
      return await fn(
        name,
        async () => {
          if (page) return page;
          browser ??= chromium.launch({ channel: "chrome", headless: true });
          // browser.newPage creates an isolated context, never the X login context.
          page = await (await browser).newPage({ locale: "ko-KR" });
          await page.route("**/*", (r) =>
            ["media", "font"].includes(r.request().resourceType()) ? r.abort() : r.continue(),
          );
          return page;
        },
        cut,
        known,
      );
    } finally {
      if (page) await closeTab(page, page.context());
    }
  }
  const stats = [];
  async function collectOne(source) {
    const [platform, name] = source.split(":");
    const known = (id) => {
      const row = db.get(
        "SELECT rev,body,published FROM expert_posts WHERE origin=? ORDER BY seq DESC LIMIT 1",
        `${source}/${id}`,
      );
      if (!row) return;
      const item = JSON.parse(row.body);
      if (platform === "x" && item.transport === "export") {
        const verified = recall(db, `x/verified/${row.rev}`);
        if (verified) return { ...item, transport: "x-chrome", url: verified, published: row.published };
      }
      item.checkedDay = recall(db, `checked/${source}/${id}`) ?? item.checkedDay;
      return item;
    };
    let status = "미연동",
      results = [],
      pending,
      latest;
    const retryKey = `x/pending/${source}`;
    const fallback = archive?.get(source) ?? [];
    try {
      const fn = { naver_blog: blog, threads }[platform];
      if (fn) ({ status, results, latest } = await publicSource(fn, name, known));
      else if (platform === "x") {
        const handle = config.x?.handles?.[name] ?? name;
        if (mode === "chrome") {
          if (xStop) status = xStop;
          else {
            const queue = JSON.parse(recall(db, retryKey) ?? "[]");
            const captured = await collectX(xTab, handle, queue, known, images, { sleep, postMs, limits });
            if (captured.limited || /HTTP 429|요청 한도/.test(captured.status)) limits.hit = true;
            if (!limits.hit && captured.visible && captured.full === captured.visible) run.complete++;
            run.reused += captured.reused ?? 0;
            run.posts += captured.results.length;
            ({ status, results, latest, pending } = captured);
            if (limits.hit) {
              xStop = "요청 제한 · 다음 수집으로 이월";
              if (!/429|요청 한도/.test(status)) status += " · HTTP 429";
            } else if (captured.stop) xStop = `수집 보류 · ${status}`;
          }
        } else if (mode === "api" && process.env.TA_X_BEARER)
          ({ status, results, latest } = await xapi(handle, process.env.TA_X_BEARER));
        else if (mode === "api") status = "API 인증 필요";
        else if (mode === "file") status = "파일 입력";
        else status = "X 수집 설정 확인";
      }
    } catch (err) {
      status = /^HTTP \d+$/.test(err.message) ? err.message : "직접 수집 실패";
      if (platform === "x" && mode === "chrome") status = "X 수집 실패";
    }
    const now = new Date().toISOString();
    let added = 0;
    db.tx(() => {
      if (pending) remember(db, retryKey, JSON.stringify(pending));
      const recent = new Map();
      for (const x of fallback)
        if (!recent.has(x.id) || iso(recent.get(x.id).received) < iso(x.received)) recent.set(x.id, x);
      const seen = new Set(results.map((x) => x.id));
      for (const x of [...recent.values(), ...results]) {
        if (x.transport === "export" && seen.has(x.id)) continue;
        if (x.transport === "export" && x.received && iso(x.received) > now) continue;
        added += put(db, source, x, now);
        if (x.checkedDay) remember(db, `checked/${source}/${x.id}`, x.checkedDay);
      }
      if (!results.length && fallback.length && status !== "RSS 확인" && status !== "공개 프로필 일부")
        status += " · 저장본";
      if (broken && imports.includes(source)) status += " · 파일 오류";
      const newest = db.get("SELECT max(published) stamp FROM expert_posts WHERE source=?", source).stamp;
      db.run(
        "INSERT OR REPLACE INTO expert_health VALUES(?,?,?,?,?)",
        source,
        now,
        status,
        added,
        newest || latest || null,
      );
    });
    stats.push({ platform, status, added, direct: results.length, latest: iso(latest) });
  }
  async function collectAccounts() {
    const opened = performance.now();
    const offset = withX ? xSources.indexOf(recall(db, "x/resume")) : -1;
    const order = offset > 0 ? [...xSources.slice(offset), ...xSources.slice(0, offset)] : xSources;
    try {
      for (const [index, source] of order.entries()) {
        if (withX && index && !xStop && !limits.hit) await sleep(accountMs);
        if (limits.hit) xStop = "요청 제한 · 다음 수집으로 이월";
        await collectOne(source);
        if (limits.hit && !run.limited) {
          run.limited = true;
          remember(db, "x/resume", source);
        }
      }
      if (withX && !limits.hit && !xStop) remember(db, "x/resume", "");
    } finally {
      if (xTab) {
        xTab.off?.("response", onResponse);
        run.collectMs = Math.round(performance.now() - opened);
        const t = performance.now();
        run.tabClosed = await closeTab(xTab, xContext);
        run.tabCloseMs = Math.round(performance.now() - t);
        run.remainingTabs = xContext.pages?.().length;
      }
    }
  }
  try {
    if (xSources.length) remember(db, "x/started", cut);
    if (withX) {
      try {
        xContext = await openProfile();
        browser = xContext.browser?.();
        if (openProfile === openXProfile) group = await ownedGroup(browser);
        xTab = xContext.pages?.()[0] ?? (await xContext.newPage());
        xTab.on?.("response", onResponse);
        run.tabs = xContext.pages?.().length ?? 1;
      } catch (err) {
        xStop = /Singleton|profile.*in use/i.test(err.message)
          ? "Chrome 프로필 사용 중"
          : "X Chrome 실행 실패";
      }
      run.launchMs = Math.round(performance.now() - start);
    }
    await Promise.all([collectAccounts(), ...others.map(collectOne)]);
  } finally {
    const resource = xContext ?? (browser && (await Promise.resolve(browser).catch(() => null)));
    if (resource) {
      if (!xContext) group = await ownedGroup(resource);
      const closing = performance.now();
      Object.assign(run, await closeChrome(resource, group));
      run.closeMs = Math.round(performance.now() - closing);
    }
    if (withX) {
      run.totalMs = Math.round(performance.now() - start);
      run.completed = new Date().toISOString();
      if (!xTab) run.exit = "launch-failed";
      if (limits.until) {
        run.retryAt = new Date(limits.until).toISOString();
        remember(db, "x/retryAt", run.retryAt);
      }
      remember(db, "x/lifecycle", JSON.stringify(run));
      if (config.x?.trialUntil)
        remember(db, `x/trial/${cut}`, JSON.stringify({ ...run, trialUntil: config.x.trialUntil }));
    }
  }
  if (!onlyX) remember(db, "collected", cut);
  return stats;
}

export function recognize(db, limit = 16) {
  if (process.platform !== "darwin") return 0;
  const files = [
    ...new Set(
      posts(db, new Date().toISOString())
        .flatMap((x) => [...(x.media ?? []), ...(x.quote?.media ?? [])].map((y) => y.file))
        .filter((f) => f && !recall(db, `ocr/${f}`)),
    ),
  ].slice(0, limit);
  if (!files.length) return 0;
  const r = spawnSync(
    "/usr/bin/swift",
    [fileURLToPath(new URL("recognize.swift", import.meta.url)), ...files],
    { cwd: folder, encoding: "utf8", timeout: 45000 },
  );
  let count = 0;
  for (const line of r.stdout?.trim().split("\n") ?? []) {
    if (!line?.startsWith("[")) continue;
    const [file, text] = JSON.parse(line);
    remember(db, `ocr/${file}`, JSON.stringify(text.slice(0, 3000)));
    if (text) count++;
  }
  return count;
}
