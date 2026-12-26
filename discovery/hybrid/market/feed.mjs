import { loadSettings, resolvePaths } from "../../../dist/config/index.js";
import { TauricClient } from "../../../dist/data/tauric/client.js";
import { memo } from "../store.mjs";
export async function feed(cut, online) {
  return memo(["market-feed", cut], online, async () => {
    const { tauricKey } = await loadSettings(process.env, { paths: resolvePaths() });
    if (!tauricKey) throw Error("no data key");
    const api = new TauricClient({ apiKey: tauricKey });
    const start = new Date(Date.parse(cut) - 86400000).toISOString();
    const r = await api.news(
      { start, end: cut, impact: "high", collapse: "story", limit: 25 },
      { signal: AbortSignal.timeout(18000) },
    );
    const entries = r.data
      .filter(
        (x) =>
          x.title &&
          Date.parse(x.article_time) <= Date.parse(cut) &&
          Date.parse(x.available_at) <= Date.parse(cut),
      )
      .map((x) => ({
        title: x.title,
        url: x.url,
        time: x.article_time,
        available: x.available_at,
        publisher: x.publisher,
        topic: x.annotations?.topics?.[0],
      }));
    return { entries, more: !!r.next_cursor, seen: new Date().toISOString() };
  }).catch(() => null);
}
export async function releases(cut, online) {
  const snapshot = await memo(["macro-raw", cut.slice(0, 10)], online, async () => {
    const { tauricKey } = await loadSettings(process.env, { paths: resolvePaths() });
    if (!tauricKey) throw Error("no data key");
    return new TauricClient({ apiKey: tauricKey }).marketView(
      "/v1/markets/macro/snapshot",
      { limit: 25 },
      { signal: AbortSignal.timeout(18000) },
    );
  }).catch(() => null);
  if (!snapshot) return null;
  const rows = snapshot.data
    .filter((x) => {
      const age = Date.parse(cut) - Date.parse(x.latest.known_from);
      return age >= 0 && age < 86400000 && x.latest.value != null;
    })
    .map((x) => {
      const change = (b) =>
        x.changes.find((row) => row.basis === b && row.to_period?.end === x.latest.period.end)?.percent;
      return {
        name: x.series.name,
        period: x.latest.period.label,
        value: x.latest.value,
        unit: x.series.unit?.kind,
        known: x.latest.known_from,
        previous: change("previous_period"),
        year: change("year_ago"),
      };
    });
  return { rows, checked: snapshot.data.length };
}
