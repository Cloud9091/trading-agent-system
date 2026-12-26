import { performance } from "node:perf_hooks";
import { clean } from "./db.mjs";
import { accountMenu } from "./x-profile.mjs";

// Executed in the page by Playwright. Treat the profile as discovery only.
// No network interception, session export or calls to internal X APIs.
export function xSnapshot({ name, id, menu }) {
  if (!["x.com", "www.x.com"].includes(location.hostname)) return { issue: "로그인 확인 필요", stop: true };
  if (location.pathname.startsWith("/i/flow/") || location.pathname === "/login")
    return { issue: "로그인 필요", stop: true };
  const host = document.querySelector("main") ?? document;
  if (
    !document.querySelector(menu) &&
    document.querySelector('[data-testid="loginButton"],a[href="/login"],a[href="/i/flow/login"]')
  )
    return { issue: "로그인 필요", stop: true };
  const articles = [...host.querySelectorAll('article[data-testid="tweet"]')];
  if (!articles.length) {
    const text = (host.querySelector('[data-testid="primaryColumn"]') ?? host.body ?? host).textContent;
    if (/rate limit exceeded|요청 한도를 초과|사용량 한도/i.test(text))
      return { issue: "요청 한도", stop: true };
    if (/계정이 존재하지 않음|this account doesn['’]t exist/i.test(text))
      return { issue: "계정명 확인 필요" };
    if (/승인된 팔로워|비공개 게시물|these posts are protected|only approved followers/i.test(text))
      return { issue: "열람 권한 필요" };
    if (/이 페이지는 존재하지 않|this page doesn['’]t exist/i.test(text))
      return { issue: "게시글 접근 불가" };
    return false;
  }
  // Logged-out profiles may be sorted by popularity instead of recency.
  if (!document.querySelector(menu)) return false;
  const author = `/${name.toLowerCase()}`;
  const ownPath = (a) =>
    a.origin === location.origin && !a.search && !a.hash ? a.pathname.toLowerCase() : "";
  const boundary = 'article,[data-testid="quoteTweet"],[role="link"]:not(a)';
  function content(elements) {
    const body = elements('[data-testid="tweetText"]')[0]?.cloneNode(true);
    for (const node of body?.querySelectorAll("br,img") ?? [])
      node.replaceWith(node.tagName === "BR" ? "\n" : node.alt || "");
    const urls = elements("img[src]")
      .map((img) => img.src)
      .filter((url) => /^https:\/\/pbs\.twimg\.com\/media\//.test(url));
    return {
      text: body?.textContent.trim() ?? "",
      urls: [...new Set(urls)],
      photos: elements('[data-testid="tweetPhoto"]').length,
      preview: elements('[data-testid="tweet-text-show-more-link"]').length > 0,
    };
  }
  // X renders an embedded post as a link-like card. Its time may have no
  // permalink. Only trust links inside the card, never a nearby reply.
  function quoted(article) {
    for (const card of article.querySelectorAll('[data-testid="quoteTweet"],[role="link"]:not(a)')) {
      if (card.closest("article") !== article || card.closest('[data-testid="tweetText"]')) continue;
      const all = (selector) => [...card.querySelectorAll(selector)];
      const headers = all('[data-testid="User-Name"]');
      if (headers.length !== 1 || all('[data-testid="tweetText"]').length > 1) continue;
      const header = headers[0];
      const time = header.querySelector("time[datetime]")?.dateTime;
      const handle =
        [...header.querySelectorAll("a[href]")]
          .map(ownPath)
          .find((p) => /^\/\w{1,15}$/.test(p))
          ?.slice(1) ??
        card
          .querySelector('[data-testid^="UserAvatar-Container-"]')
          ?.dataset.testid.match(/^UserAvatar-Container-(\w{1,15})$/)?.[1]
          .toLowerCase() ??
        header.textContent.match(/@(\w{1,15})\b/)?.[1]?.toLowerCase();
      if (!handle || !Number.isFinite(Date.parse(time))) continue;
      const data = content(all);
      if (!data.text && !data.urls.length && !data.photos) continue;
      const ids = new Set(
        all("a[href]")
          .filter((a) => !a.closest('[data-testid="tweetText"]'))
          .map(ownPath)
          .filter((path) => path.startsWith(`/${handle}/status/`))
          .map((path) => path.match(/^\/\w+\/status\/(\d{10,22})(?:\/(?:photo|video)\/\d+)?$/)?.[1])
          .filter(Boolean),
      );
      const key = ids.size === 1 ? [...ids][0] : undefined;
      return {
        ...data,
        handle,
        published: new Date(time).toISOString(),
        url: key ? `https://x.com/${handle}/status/${key}` : undefined,
        preview:
          data.preview || /(?:…|\.\.\.)$/.test(data.text) || /(?:더 보기|show more)$/i.test(card.innerText),
      };
    }
  }
  const rows = [];
  for (const article of articles) {
    if (article.parentElement?.closest(boundary)) continue;
    const own = (selector) =>
      [...article.querySelectorAll(selector)].filter((el) => el.closest(boundary) === article);
    const headers = own('[data-testid="User-Name"]');
    if (headers.length !== 1) continue;
    const links = [...headers[0].querySelectorAll("a[href]")].map(ownPath);
    if (!links.includes(author)) continue;
    if (
      !id &&
      own('[data-testid="socialContext"]').some((n) =>
        /^(메인에 올림|고정됨|pinned)/i.test(n.textContent.trim()),
      )
    )
      continue;
    const statuses = new Set(links.filter((p) => /^\/\w+\/status\/\d+$/.test(p)));
    const times = own("a[href] time[datetime]").filter((t) => !t.closest('[data-testid="tweetText"]'));
    const stamps = new Map();
    for (const time of times) {
      const path = ownPath(time.closest("a"));
      const key = path.match(/^\/\w+\/status\/(\d{10,22})$/)?.[1];
      if (!key || !path.startsWith(`${author}/status/`) || (id && key !== id)) continue;
      if (statuses.size && (statuses.size !== 1 || !statuses.has(path))) continue;
      if (!id && !headers[0].contains(time)) continue;
      if (!/(?:Z|[+-]\d\d:\d\d)$/.test(time.dateTime) || !Number.isFinite(Date.parse(time.dateTime)))
        continue;
      stamps.set(`${key}/${time.dateTime}`, { id: key, published: new Date(time.dateTime).toISOString() });
    }
    if (stamps.size !== 1) continue;
    const [identity] = stamps.values();
    const bodies = own('[data-testid="tweetText"]');
    if (bodies.length > 1) {
      if (id) return { issue: "본문 식별 실패" };
      rows.push(identity);
      continue;
    }
    rows.push({ ...identity, ...content(own), quote: quoted(article) });
  }
  if (id && rows.length > 1) return { issue: "게시글 식별 불명확" };
  if (!rows.length || (id && !rows[0].text && !rows[0].urls.length && !rows[0].quote)) return false;
  return { rows };
}

// A quote can be silently clipped. Follow the inline timestamp once in the
// same tab, within the parent visit's budget. No recursive quote traversal.
async function expandQuote(tab, q, old, end, pause, limited) {
  if (!q) return;
  // Even a card with no "more" button can stop near X's weighted length limit.
  const size = Array.from(q.text).reduce((n, c) => n + (c.codePointAt(0) > 0x10ff ? 2 : 1), 0);
  if (q.url && !q.preview && size < 265) return;
  if (size >= 265) q.preview = true;
  const prefix = q.text.replace(/(?:…|\.\.\.)$/, "").trimEnd();
  if (
    old?.verified &&
    old.handle === q.handle &&
    old.published === q.published &&
    old.text.startsWith(prefix) &&
    (!q.url || q.url === old.url)
  ) {
    Object.assign(q, { url: old.url, verified: true, text: old.text, preview: false });
    return;
  }
  const left = () => Math.max(1, end - performance.now());
  if (left() < 900) return;
  const path = new RegExp(`^https://x\\.com/${q.handle}/status/(\\d{10,22})$`, "i");
  if (q.url) {
    end += await pause();
    if (limited()) return;
    await tab.goto(q.url, { waitUntil: "domcontentloaded", timeout: left() });
  } else {
    const stamp = tab.locator(
      `article div[role="link"] [data-testid="User-Name"] time[datetime="${q.published}"]`,
    );
    if ((await stamp.count()) !== 1 || (await stamp.evaluate((el) => !!el.closest("a,button")))) return;
    end += await pause();
    if (limited()) return;
    await stamp.click({ timeout: Math.min(600, left()) });
    await tab.waitForURL(path, { timeout: left() });
  }
  const id = tab.url().match(path)?.[1];
  if (!id) return;
  const result = await tab.waitForFunction(
    xSnapshot,
    { name: q.handle, id, menu: accountMenu },
    {
      polling: 150,
      timeout: left(),
    },
  );
  const row = (await result.jsonValue()).rows?.[0];
  await result.dispose();
  if (row?.published !== q.published || row.preview || !row.text.startsWith(prefix)) return;
  Object.assign(q, { url: tab.url(), verified: true, text: row.text, preview: false });
  if (row.urls.length > q.urls.length) q.urls = row.urls;
}

async function visit(tab, name, id, ms, expectedPhotos, oldQuote, pause, limits) {
  const url = `https://x.com/${name}${id ? `/status/${id}` : ""}`;
  const end = performance.now() + ms;
  const args = { name, id, menu: accountMenu };
  if (limits.hit) return { issue: "HTTP 429", stop: true };
  try {
    const response = await tab.goto(url, { waitUntil: "domcontentloaded", timeout: ms });
    const code = response?.status();
    if (code >= 400) return { issue: `HTTP ${code}`, stop: [401, 403, 429].includes(code) };
    const observation = await tab.waitForFunction(xSnapshot, args, {
      polling: 250,
      timeout: Math.max(1, end - performance.now()),
    });
    const first = await observation.jsonValue();
    await observation.dispose();
    if (limits.hit) return { issue: "HTTP 429", stop: true };
    if (first.issue || end - performance.now() < 650) return first;
    // X often inserts the text before the photo URLs. Re-read only when the
    // current profile or a previous capture indicated more photos.
    const row = first.rows[0];
    let snapshot = first;
    if (
      !id ||
      row.urls.length < Math.max(expectedPhotos, row.photos) ||
      (row.quote ? row.quote.urls.length < row.quote.photos : row.text.length <= 8)
    ) {
      await tab.waitForTimeout(500);
      const settled = await tab.evaluate(xSnapshot, args);
      if (
        settled?.rows &&
        (!id || (settled.rows[0].urls.length >= row.urls.length && (!row.quote || settled.rows[0].quote)))
      )
        snapshot = settled;
      if (settled?.issue) return settled;
    }
    if (id && !limits.hit) {
      try {
        await expandQuote(tab, snapshot.rows[0].quote, oldQuote, end, pause, () => limits.hit);
      } catch {
        // Keep the visible excerpt if the timestamp or original isn't available.
      }
      if (limits.hit) return { ...snapshot, issue: "HTTP 429", stop: true };
    }
    if (limits.hit) return { issue: "HTTP 429", stop: true };
    return snapshot;
  } catch (error) {
    if (limits.hit) return { issue: "HTTP 429", stop: true };
    return { issue: error.name === "TimeoutError" ? "시간 초과" : "화면 확인 실패" };
  }
}

// Only reuse a complete permalink previously verified for this account. A
// matching ID alone is insufficient when the text, quote or pictures changed.
function unchanged(name, item, prior) {
  if (
    !prior ||
    prior.transport !== "x-chrome" ||
    prior.withdrawn ||
    prior.restricted ||
    prior.url !== `https://x.com/${name}/status/${item.id}`
  )
    return false;
  function matches(card, old) {
    if (!card || !old) return !card && !old;
    if (
      !card.urls ||
      old.preview ||
      card.published !== old.published ||
      card.handle !== old.handle ||
      (card.url && card.url !== old.url)
    )
      return false;
    const text = clean(card.text);
    if (text !== clean(old.text)) {
      const prefix = text.replace(/(?:…|\.\.\.)$/, "").trimEnd();
      if (!(card.preview || old.verified) || !prefix || !clean(old.text).startsWith(prefix)) return false;
    }
    const media = old.media ?? [];
    return (
      card.photos <= card.urls.length &&
      media.length === card.urls.length &&
      media.every((m, i) => m.file && m.url === card.urls[i].split("?")[0])
    );
  }
  return matches(item, prior) && matches(item.quote, prior.quote);
}

export async function readX(name, pending, read, clock = () => performance.now(), known = () => null) {
  if (!/^[a-zA-Z0-9_]{1,15}$/.test(name)) return { results: [], status: "X 계정명 오류" };
  const end = clock() + 20000;
  const profile = await read(name, null, 10000);
  if (!profile.rows?.length)
    return { results: [], status: profile.issue ?? "프로필 확인 실패", stop: profile.stop };
  const visible = new Map(profile.rows.map((r) => [r.id, r]));
  const queue = pending.filter((key) => /^\d{10,22}$/.test(key));
  const fresh = [...visible.keys()].filter(
    (key) => queue.includes(key) || !unchanged(name, visible.get(key), known(key)),
  );
  const reused = visible.size - fresh.length;
  const [head, ...rest] = fresh;
  const due = queue.find((key) => key !== head);
  const work = [...new Set([head, due, ...rest, ...queue].filter(Boolean))];
  const results = [],
    attempted = new Set(),
    failed = [];
  let issue, stop;
  for (const id of work.slice(0, 10)) {
    const ms = Math.floor(Math.min(5000, end - clock()));
    if (ms < 1000) break;
    attempted.add(id);
    const result = await read(name, id, ms, visible.get(id)?.photos ?? 0);
    const row = result.rows?.[0];
    if (!row || row.id !== id || (visible.has(id) && visible.get(id).published !== row.published)) {
      failed.push(id);
      issue = result.issue ?? "작성 시각 불일치";
      if (result.stop || issue === "열람 권한 필요") {
        stop = result.stop;
        break;
      }
      continue;
    }
    if (row.preview || result.stop) failed.push(id);
    results.push({ ...row, transport: "x-chrome", url: `https://x.com/${name}/status/${id}` });
    if (result.stop) {
      issue = result.issue;
      stop = true;
      break;
    }
  }
  const next = [...new Set([...queue, ...work])].filter((key) => !attempted.has(key)).concat(failed);
  const full =
    reused + results.filter((x) => visible.has(x.id) && !x.preview && (x.text || x.quote?.text)).length;
  const quoted = results.filter((x) => x.quote).length;
  const status = [
    `Chrome · 첫 화면 본문 ${full}/${visible.size}건`,
    reused && `재사용 ${reused}건`,
    quoted && `인용 ${quoted}건`,
    next.length && `재시도 ${next.length}건`,
    issue,
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    results,
    status,
    pending: next,
    latest: profile.rows
      .map((r) => r.published)
      .sort()
      .at(-1),
    stop,
    limited: issue === "HTTP 429" || issue === "요청 한도",
    reused,
    visible: visible.size,
    full,
  };
}

// The batch owns this tab. Reuse it across accounts and all their permalinks.
export async function collectX(tab, name, pending, known, images, { sleep, postMs, limits }) {
  // Only browser work counts towards the existing 20s account budget.
  let waiting = 0;
  const pause = async () => {
    const start = performance.now();
    await sleep(postMs);
    const elapsed = performance.now() - start;
    waiting += elapsed;
    return elapsed;
  };
  const result = await readX(
    name,
    pending,
    async (author, id, ms, photos) => {
      if (id && !limits.hit) await pause();
      const old = id && known(id);
      return visit(
        tab,
        author,
        id,
        ms,
        Math.max(photos ?? 0, old?.media?.length ?? 0),
        old?.quote,
        pause,
        limits,
      );
    },
    () => performance.now() - waiting,
    known,
  );
  // An unavailable image CDN must not hold up the next account.
  const mediaBudget = AbortSignal.timeout(10000);
  async function attach(row, old = []) {
    const refs = row.urls.map((url) => url.split("?")[0]);
    row.attachments = refs.length;
    row.media =
      old.length === refs.length && old.every((x, i) => x.file && x.url === refs[i])
        ? old
        : result.stop || limits.hit
          ? refs.map((url) => ({ url }))
          : await images(row.urls, mediaBudget, limits);
    delete row.urls;
    delete row.photos;
  }
  for (const row of result.results) {
    const old = known(row.id);
    await attach(row, old?.media);
    if (row.quote) await attach(row.quote, old?.quote?.media);
    if (
      limits.hit &&
      [...row.media, ...(row.quote?.media ?? [])].some((m) => !m.file) &&
      !result.pending.includes(row.id)
    )
      result.pending.push(row.id);
  }
  return result;
}
