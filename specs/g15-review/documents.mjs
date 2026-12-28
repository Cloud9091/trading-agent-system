import { createHash } from "node:crypto";

const digest = (x) => createHash("sha256").update(x).digest("hex");

// Both arms compare quotations with one copy of each document. The text stays in memory
// (inside `read`) and ends with the program. `records` keeps versions and results only.
export function documentDesk({ read, match, permitted, allowed, records = {}, save = () => {} }) {
  return async (c) => {
    if (!permitted(c.url, allowed)) return { status: "domain" };
    const url = new URL(c.url);
    url.hash = "";
    const quote = digest(c.quote);
    const old = records[url.href];
    if (old?.error) return { status: "unavailable", reason: old.error, checked: old.checked };
    if (old?.quotes[quote]) return { ...old.quotes[quote] };
    let result;
    try {
      const doc = await read(url, allowed);
      // Scripts and tokens of a page change on every visit, so its readable text names the version.
      const text = digest(JSON.stringify(doc.pages));
      records[url.href] ??= {
        digest: doc.digest,
        text,
        kind: doc.kind,
        checked: new Date().toISOString(),
        quotes: {},
      };
      const entry = records[url.href];
      if (entry.text !== text) result = { status: "unavailable", reason: "다른 판본" };
      else {
        const at = match(doc.pages, c.quote);
        result = { status: at ? "match" : "not-found", at, digest: entry.text, checked: entry.checked };
      }
    } catch (e) {
      result = { status: "unavailable", reason: e.message };
      // One saved failure serves both arms.
      records[url.href] ??= { error: e.message, checked: new Date().toISOString() };
    }
    const entry = records[url.href];
    // A second question may have been answered while this one was read.
    if (entry.quotes) entry.quotes[quote] ??= result;
    save(records);
    return { ...result };
  };
}
