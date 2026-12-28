// Addresses that a search provider reports as opened or cited. They locate a source for a person;
// the local comparison with the document remains the only text match.
export function citations(rows) {
  const out = new Map();
  for (const { url, kind, title, quote } of rows) {
    if (typeof url !== "string" || url.length > 1000 || !URL.canParse(url)) continue;
    const u = new URL(url);
    if (u.protocol !== "https:" || u.username || u.password) continue;
    const short = (x, n) => (typeof x === "string" && x.trim() ? x.trim().slice(0, n) : undefined);
    const row = { url: u.href, kind, title: short(title, 160), quote: short(quote, 240) };
    const key = JSON.stringify([row.url, kind, row.quote]);
    if (out.size < 30 && !out.has(key)) out.set(key, JSON.parse(JSON.stringify(row)));
  }
  return [...out.values()];
}
