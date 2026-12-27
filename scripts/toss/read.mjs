import { discoveryRoute } from "./discovery.mjs";
import { withTokenLock } from "./lock.mjs";

const base = "https://openapi.tossinvest.com";
export class TossError extends Error {}
const check = (condition, message = "토스증권 응답 형식을 확인하세요.") => {
  if (!condition) throw new TossError(message);
};

export async function readToss(args, vault, send = fetch, now = Date.now, cachedOnly = false) {
  const [command, ...rest] = args;
  const symbols = rest.join(",").toUpperCase().split(",");
  const quotes = command === "prices" || command === "stocks";
  const calendar = command === "calendar";
  const daily = command === "daily";
  const route = discoveryRoute(command, rest, check);
  if (cachedOnly) check(route);
  if (calendar) {
    check(
      rest.length === 2 && ["US", "KR"].includes(rest[0]) && /^\d{4}-\d{2}-\d{2}$/.test(rest[1]),
      "달력 국가와 날짜를 확인하세요.",
    );
  } else if (daily) {
    check(rest.length === 1 && /^[A-Z0-9][A-Z0-9.-]*$/.test(rest[0]), "종목 코드를 확인하세요.");
  } else if (quotes) {
    check(
      symbols.length <= 200 && symbols.every((s) => /^[A-Z0-9][A-Z0-9.-]*$/.test(s)),
      "종목 코드를 1~200개 입력하세요.",
    );
  } else if (!route) {
    check(
      ["connect", "accounts", "holdings"].includes(command) &&
        (command === "holdings" ? rest.length === 1 && /^\d+$/.test(rest[0]) : !rest.length),
      "사용법: npm run toss -- setup | connect | prices AAPL 005930 | stocks NXTG | accounts | holdings <accountSeq>",
    );
  }
  async function request(path, init) {
    const response = await send(base + path, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    const hints = {
      401: "인증 정보 또는 토큰을 확인하세요.",
      403: "토스증권 Open API 허용 IP 및 권한을 확인하세요.",
      429: "호출 한도 초과. 잠시 후 다시 시도하세요.",
    };
    if (!response.ok)
      throw Object.assign(
        new TossError(`토스증권 HTTP ${response.status} ${hints[response.status] ?? "요청 실패"}`),
        { status: response.status },
      );
    return response.json();
  }
  const valid = (t) => t?.access && Number.isFinite(t.expires) && t.expires > now() + 300000;
  const renew = (rejected) =>
    withTokenLock(async () => {
      const current = vault("token", undefined, true);
      if (valid(current) && current.access !== rejected) return current;
      const credentials = vault("credentials");
      check(
        credentials?.client_id && credentials.client_secret,
        "먼저 npm run toss -- setup 으로 키를 등록하세요.",
      );
      const start = now();
      const auth = await request("/oauth2/token", {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "client_credentials",
          client_id: credentials.client_id,
          client_secret: credentials.client_secret,
        }),
      });
      check(
        typeof auth?.access_token === "string" &&
          auth.access_token &&
          Number.isFinite(auth.expires_in) &&
          auth.expires_in > 0,
      );
      const fresh = { access: auth.access_token, expires: start + auth.expires_in * 1000 };
      vault("save-token", fresh);
      return fresh;
    });
  const path = route
    ? route[0]
    : calendar
      ? `market-calendar/${rest[0]}?date=${rest[1]}`
      : daily
        ? `candles?symbol=${rest[0]}&interval=1d&count=2&adjusted=false`
        : command === "connect"
          ? "stocks?symbols=005930,AAPL"
          : quotes
            ? `${command}?symbols=${symbols.join(",")}`
            : command;
  const get = (access) => {
    const headers = { Authorization: `Bearer ${access}` };
    if (command === "holdings") headers["X-Tossinvest-Account"] = rest[0];
    return request(`/api/v1/${path}`, { method: "GET", headers });
  };
  let token = vault("token");
  if (cachedOnly || route) check(valid(token), "유효한 캐시 토큰 없음");
  if (!valid(token)) token = await renew();
  const data = await get(token.access).catch(async (error) => {
    if (route || error.status !== 401) throw error;
    return get((await renew(token.access)).access);
  });
  if (route) return route[1](data);
  if (calendar) return data?.result;
  if (daily) {
    check(Array.isArray(data?.result?.candles));
    return data.result.candles;
  }
  const rows = command === "holdings" ? data?.result?.items : data?.result;
  check(Array.isArray(rows));
  if (command === "accounts") return rows.map(({ accountSeq, accountType }) => ({ accountSeq, accountType }));
  if (command === "holdings")
    return rows.map(({ symbol, name, quantity, currency, lastPrice, averagePurchasePrice }) => ({
      symbol,
      name,
      quantity,
      currency,
      lastPrice,
      averagePurchasePrice,
    }));
  if (command === "connect")
    check(
      ["005930", "AAPL"].every((s) => rows.some((r) => r.symbol === s)),
      "국내·미국 종목 조회 결과가 불완전합니다.",
    );
  if (command === "prices")
    return rows.map(({ symbol, timestamp, lastPrice, currency }) => ({
      symbol,
      timestamp,
      lastPrice,
      currency,
    }));
  return rows.map(({ symbol, name, market, status, currency }) => ({
    symbol,
    name,
    market,
    status,
    currency,
  }));
}
