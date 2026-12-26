import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { blocked } from "../experts/analysis.mjs";
import { posts, privateNames, settings } from "../experts/db.mjs";
import { hash } from "../store.mjs";

const legacy = new URL("../../../evaluation/g13/watch.sqlite", import.meta.url);
// Read only the selected revisions in one DB snapshot. Never open the running DB for writing.
export function observed(cut, config = settings(), path = legacy) {
  if (!existsSync(path)) return { claims: [], news: [], gap: "기존 관측 DB 없음" };
  const raw = new DatabaseSync(path, { readOnly: true });
  try {
    raw.exec("BEGIN");
    const db = { all: (s, ...args) => raw.prepare(s).all(...args) };
    const row = raw.prepare("SELECT body FROM pulses WHERE cut<=? ORDER BY cut DESC LIMIT 1").get(cut);
    const pulse = row && JSON.parse(row.body);
    const recent = pulse && Date.parse(cut) - Date.parse(pulse.cut) < 86400000;
    const news = recent
      ? (pulse.risks ?? [])
          .filter((x) => !blocked(x, config) && x.available <= cut)
          .slice(0, 8)
          .map((x) => ({ id: x.id, title: x.title, available: x.available, url: x.url, risk: x.risk }))
      : [];
    const redacted = (s) =>
      privateNames(config)
        .reduce((t, x) => t.replace(new RegExp(x.replaceAll(".", "\\."), "gi"), ""), String(s || ""))
        .replace(/https?:\/\/\S+|@[\w.-]+|[\w.-]+@[\w.-]+/g, "")
        .slice(0, 1000);
    const canRead = raw
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='expert_posts'")
      .get();
    const allowed = (canRead ? posts(db, cut) : []).filter(
      (x) =>
        config.sources.includes(x.source) &&
        !x.restricted &&
        Date.parse(x.received) <= Date.parse(cut) &&
        Date.parse(x.published) <= Date.parse(cut) &&
        Date.parse(x.observed) <= Date.parse(cut),
    );
    const counts = new Map();
    const claims = allowed
      .map((x) => {
        const n = counts.get(x.source) || 0;
        counts.set(x.source, n + 1);
        return { ...x, n };
      })
      .sort((a, b) => Number(!!b.prior) - Number(!!a.prior) || a.n - b.n)
      .slice(0, 18)
      .map((x, i) => ({
        id: `E${i + 1}`,
        revision: x.rev,
        prior: x.prior,
        at: x.published,
        received: x.received,
        observed: x.observed,
        withdrawn: !!x.withdrawn,
        text: x.withdrawn ? "철회" : redacted(x.text),
        quote: !x.withdrawn && x.quote?.published <= cut ? redacted(x.quote.text) : "",
        incomplete: !!(x.preview || x.attachments),
      }));
    return {
      claims,
      news,
      observed: pulse?.cut,
      gap: recent ? "" : "최근 24시간 내 속보 관측 없음",
      fingerprint: hash(claims.map((x) => x.revision)),
    };
  } finally {
    raw.close();
  }
}
