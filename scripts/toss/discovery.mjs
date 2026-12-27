// Only market-data GET routes. Never use caller-supplied URLs or account headers.
export function discoveryRoute(command, rest, check) {
  const list = (data, key) => {
    const rows = data.result?.[key];
    check(Array.isArray(rows));
    return rows;
  };
  const symbols = (rows) => {
    check(rows.every((x) => typeof x?.symbol === "string" && x.symbol.length > 0));
    return rows;
  };
  const id = (x) => /^\d+$/.test(String(x));
  if (command === "sectors") {
    check(!rest.length);
    return [
      "sectors",
      (data) =>
        list(data, "sectors").map(({ sectorId, name, parentSectorId, depth }) => {
          check(id(sectorId) && typeof name === "string" && name.trim() && Number.isInteger(depth));
          return {
            sectorId: String(sectorId),
            name,
            parentSectorId: parentSectorId == null ? null : String(parentSectorId),
            depth,
          };
        }),
    ];
  }
  if (command === "sector-stocks") {
    check(rest.length === 1 && id(rest[0]));
    return [
      "sectors/" + rest[0] + "/stocks?marketCountry=US",
      (data) => symbols(list(data, "stocks")).map((x) => x.symbol),
    ];
  }
  if (command === "stock-meta") {
    check(rest.length > 0 && rest.length <= 150 && rest.every((s) => /^[A-Z0-9][A-Z0-9.-]{0,19}$/.test(s)));
    return [
      "stocks?symbols=" + rest.join(","),
      (data) => {
        check(Array.isArray(data.result));
        return symbols(data.result).map(
          ({ symbol, securityType, status, market, isinCode, listDate, delistDate }) => {
            check(rest.includes(symbol));
            return { symbol, securityType, status, market, isinCode, listDate, delistDate };
          },
        );
      },
    ];
  }
  if (command === "rankings") {
    const [type, duration] = rest;
    check(
      rest.length === 2 &&
        ["MARKET_TRADING_AMOUNT", "TOSS_SECURITIES_TRADING_AMOUNT"].includes(type) &&
        ["1d", "1w"].includes(duration),
    );
    return [
      "rankings?marketCountry=US&count=100&duration=" + duration + "&type=" + type,
      (data) => {
        const rows = symbols(list(data, "rankings"));
        check(
          Number.isFinite(Date.parse(data.result.rankedAt)) && rows.every((x) => Number.isInteger(x.rank)),
        );
        return { rankedAt: data.result.rankedAt, items: rows.map(({ symbol, rank }) => ({ symbol, rank })) };
      },
    ];
  }
}
