import { existsSync, readFileSync } from "node:fs";
import { hash, root } from "../store.mjs";

export const configPath = new URL("experts/config.json", root);
export function activeSources(config) {
  const normalize = (name) => name.trim().replace(/^@/, "").toLowerCase();
  const excluded = new Set((config.x?.excludedHandles ?? []).map(normalize));
  return config.sources.filter((source) => {
    if (!source.startsWith("x:")) return true;
    const name = source.slice(2);
    const handle = config.x?.handles?.[name] ?? name;
    return !excluded.has(normalize(name)) && !excluded.has(normalize(handle));
  });
}
export function settings() {
  if (!existsSync(configPath)) return { sources: [] };
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  config.sources = config.sources.filter((s) => /^(naver_blog|threads|x|community|kakao):[\w.-]+$/.test(s));
  return { ...config, sources: activeSources(config) };
}
export function privateNames(config) {
  return [
    ...new Set(
      [
        ...config.sources.map((key) => key.split(":")[1]),
        ...Object.values(config.x?.handles ?? {}),
        ...(config.x?.excludedHandles ?? []),
      ].filter((name) => typeof name === "string" && /^[\w.-]+$/.test(name)),
    ),
  ];
}
export function init(db) {
  db.tx(() => {
    for (const sql of [
      "CREATE TABLE IF NOT EXISTS expert_posts(seq INTEGER PRIMARY KEY,origin TEXT,source TEXT,rev TEXT UNIQUE,prior TEXT,published TEXT,received TEXT,observed TEXT,body TEXT)",
      "CREATE INDEX IF NOT EXISTS expert_history ON expert_posts(origin,seq)",
      "CREATE TABLE IF NOT EXISTS expert_health(source TEXT PRIMARY KEY,at TEXT,status TEXT,added INTEGER,latest TEXT)",
      "CREATE TABLE IF NOT EXISTS expert_rounds(id TEXT PRIMARY KEY,kind TEXT,cut TEXT,issued TEXT,body TEXT)",
      "CREATE TABLE IF NOT EXISTS expert_follow(id TEXT PRIMARY KEY,day TEXT,body TEXT)",
      "CREATE TABLE IF NOT EXISTS expert_cases(id TEXT PRIMARY KEY,created TEXT,body TEXT)",
      "CREATE TABLE IF NOT EXISTS expert_state(key TEXT PRIMARY KEY,value TEXT)",
    ])
      db.run(sql);
  });
}
export const iso = (x) => (Number.isFinite(Date.parse(x)) ? new Date(x).toISOString() : null);
export const clean = (s) =>
  String(s ?? "")
    .replace(/[\u200b\uFEFF]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
export function put(db, source, item, now) {
  const published = iso(item.published),
    received = iso(item.received) ?? now;
  const text = clean(item.text);
  const hasContent = text || item.media?.length || item.quote?.text || item.quote?.media?.length;
  if (!item.id || (!hasContent && !item.withdrawn) || received > now || published > now) return 0;
  const origin = `${source}/${item.id}`;
  const old = db.get("SELECT * FROM expert_posts WHERE origin=? ORDER BY seq DESC LIMIT 1", origin);
  const prev = old && JSON.parse(old.body);
  // Late images and quote cards should not create revisions on every reload.
  const richer = (part, oldPart) => {
    if (
      part.text === oldPart.text &&
      (part.media?.length ?? 0) < oldPart.media?.length &&
      (part.media ?? []).every((image) =>
        oldPart.media.some((m) => image.url && m.url === image.url && (!image.file || image.file === m.file)),
      )
    )
      return { ...part, media: oldPart.media, attachments: oldPart.attachments };
    return part;
  };
  if (
    item.transport === "x-chrome" &&
    prev &&
    !item.withdrawn &&
    !prev.withdrawn &&
    !!item.restricted === !!prev.restricted
  ) {
    item = richer({ ...item, text }, prev);
    const q = item.quote,
      prior = prev.quote;
    if (prior && !q && prev.text === text) item.quote = prior;
    if (prior && q && q.handle === prior.handle && q.published === prior.published) {
      item.quote =
        q.preview && !prior.preview && (prior.verified || prior.text.length > q.text.length)
          ? prior
          : richer({ ...q, url: q.url || prior.url }, prior);
    }
  }
  const quote = item.quote;
  const mediaKeys = (part) => part.media?.map((x) => x.file || x.url?.split("?")[0]) ?? [];
  const content = hash([
    text,
    mediaKeys(item),
    !!item.withdrawn,
    ...(quote
      ? [quote.handle, quote.published, quote.url, quote.text, !!quote.preview, mediaKeys(quote)]
      : []),
    ...(quote?.verified ? ["verified"] : []),
  ]);
  // A matching Chrome observation verifies a legacy import without rewriting
  // its history or counting it as another investment claim.
  if (
    prev?.transport === "export" &&
    item.transport === "x-chrome" &&
    item.url &&
    !item.preview &&
    !item.restricted &&
    !prev.restricted &&
    !item.withdrawn &&
    content === prev.content &&
    published &&
    published === old.published
  )
    remember(db, `x/verified/${old.rev}`, item.url);
  if (
    prev &&
    ((content === prev.content && !!prev.restricted === !!item.restricted) ||
      received < old.received ||
      (item.preview && !prev.preview) ||
      (item.transport === "export" && prev.transport !== "export"))
  )
    return 0;
  if (
    item.transport === "export" &&
    old &&
    received === old.received &&
    !!prev.restricted === !!item.restricted &&
    db.get(
      "SELECT 1 FROM expert_posts WHERE origin=? AND received=? AND json_extract(body,'$.content')=?",
      origin,
      received,
      content,
    )
  )
    return 0;
  const rev = hash([origin, old?.rev ?? null, content, !!item.restricted]);
  const body = { ...item, text, content };
  return db.run(
    "INSERT OR IGNORE INTO expert_posts(origin,source,rev,prior,published,received,observed,body) VALUES(?,?,?,?,?,?,?,?)",
    origin,
    source,
    rev,
    old?.rev ?? null,
    published,
    received,
    now,
    JSON.stringify(body),
  ).changes;
}
export function posts(db, cut, hours = 120) {
  return db
    .all(
      `SELECT * FROM expert_posts WHERE seq IN
 (SELECT max(seq) FROM expert_posts WHERE observed<=? GROUP BY origin)
 AND (published>=? OR prior IS NOT NULL AND observed>=?) ORDER BY published DESC,seq DESC`,
      cut,
      ...Array(2).fill(new Date(Date.parse(cut) - hours * 3600000).toISOString()),
    )
    .map((row) => ({ ...row, ...JSON.parse(row.body), body: undefined }));
}
export function latestRound(db, kind = "combined", cut = "9999") {
  const row = db.get(
    "SELECT * FROM expert_rounds WHERE kind=? AND issued<=? ORDER BY issued DESC LIMIT 1",
    kind,
    cut,
  );
  return row && { ...row, ...JSON.parse(row.body), body: undefined };
}
export function saveRound(
  db,
  kind,
  cut,
  input,
  out,
  issued = new Date().toISOString(),
  id = hash([kind, cut, input]),
) {
  db.run(
    "INSERT OR IGNORE INTO expert_rounds VALUES(?,?,?,?,?)",
    id,
    kind,
    cut,
    issued,
    JSON.stringify({ input, ...out }),
  );
  return id;
}
export function privateTable(db) {
  return !!db.get("SELECT 1 FROM sqlite_master WHERE name='expert_health'");
}
export function remember(db, key, value) {
  db.run("INSERT OR REPLACE INTO expert_state VALUES(?,?)", key, value);
}
export const recall = (db, key) => db.get("SELECT value FROM expert_state WHERE key=?", key)?.value;

export function nextX(db, config) {
  const last = recall(db, "x/started") || JSON.parse(recall(db, "x/lifecycle") || "null")?.at;
  const interval = config.x?.interval || config.interval || 30;
  return Math.max(last ? Date.parse(last) + interval * 60000 : 0, Date.parse(recall(db, "x/retryAt")) || 0);
}
