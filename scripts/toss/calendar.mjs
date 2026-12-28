import { batchReader } from "./vault.mjs";
export const localDay = (country, cut) =>
  new Date(cut).toLocaleDateString("sv-SE", {
    timeZone: country === "US" ? "America/New_York" : "Asia/Seoul",
  });
export function session(country, date, data) {
  const today = data?.today,
    previous = data?.previousBusinessDay?.date,
    next = data?.nextBusinessDay?.date;
  const regular =
    country === "KR"
      ? today?.integrated === null
        ? null
        : today?.integrated?.regularMarket
      : today?.regularMarket;
  if (
    today?.date !== date ||
    ![previous, next].every((d) => /^\d{4}-\d\d-\d\d$/.test(d)) ||
    !(previous < date && date < next)
  )
    throw Error("calendar");
  if (regular === null) return { date, previous, next, closed: true };
  const open = Date.parse(regular?.startTime),
    close = Date.parse(regular?.endTime);
  if (!(open < close) || localDay(country, open) !== date || localDay(country, close) !== date)
    throw Error("calendar");
  return { date, previous, next, closed: false, open, close };
}
export function failure(e) {
  return e?.status
    ? `HTTP ${e.status}`
    : e?.name === "TimeoutError"
      ? "시간 초과"
      : "인증·통신 또는 응답 확인 필요";
}
export async function calendars(cut, read = batchReader()) {
  const result = {};
  for (const country of ["US", "KR"]) {
    const date = localDay(country, cut);
    try {
      result[country] = session(country, date, await read("calendar", country, date));
    } catch (e) {
      result[country] = { date, error: failure(e) };
      if (e.status === 401 || e.status === 403 || e.status === 429 || (!e.status && e.message !== "calendar"))
        break;
    }
  }
  return result;
}
export function priorSessionQuote(us, quote, cut) {
  return (
    !!us &&
    us.date === localDay("US", cut) &&
    (us.closed || Date.parse(cut) < us.open) &&
    !quote?.stale &&
    !!quote?.indices?.length &&
    quote.date === us.previous
  );
}
