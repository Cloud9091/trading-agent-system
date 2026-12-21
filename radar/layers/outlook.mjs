export default {
  provides: "outlook",
  requires: ["rotation", "ideas"],
  async run({ inputs: { rotation, ideas }, options: { count, agents: names }, ask }) {
    if (!Number.isInteger(count) || count < 1 || count > ideas.stocks.length)
      throw Error("invalid research count");
    const compact = ({ id, name, rs, acc, score, links }) => [
      id,
      name ?? links,
      ...[rs, acc, score].map((n) => +n.toFixed(1)),
    ];
    const data = {
      sectors: rotation.rows.filter((x) => x.group === "sector").map(compact),
      themes: rotation.rows
        .filter((x) => x.group === "theme")
        .slice(0, 6)
        .map(compact),
      stocks: ideas.stocks.slice(0, count).map(compact),
    };
    const question = `미국 주도 섹터 리서치. 반드시 run_agent로 ${names.join(", ")} 각각 정확히 한 번 위임하고 결과 전부 종합. 각 에이전트에 관련 표·티커를 전달하고 핵심 근거 위주로 2~4개 조회. Yahoo 수정주가 ${rotation.date} 기준 [티커,이름 또는 관련 ETF,20일 SPY대비 %p,직전20일 대비 상대강도 변화 %p,상대순위점수] ${JSON.stringify(data)}. 점수는 확률이 아님. 평가 기준은 발행한 뉴욕 날짜 다음 거래일 종가에서 20거래일 뒤 종가까지다. 과거 시점부터 계산하지 마. 오늘까지 확인한 자료로 향후 20거래일 상대강도 상위 예상 섹터 ETF 3개를 sectors 안에서 선택. 답변 첫 줄 정확히 PICKS: XLK XLF XLE 형식으로 실제 선택한 티커로 대체. 한국어로 기존 주도와 다음 후보, 근거·반론·무효화 조건, 공급망과 새 테마, stocks 모두 각각 최근 실적·밸류에이션·촉매·하방 리스크와 관찰 조건을 출처·기준일과 함께 작성. 누락은 미확인 표기. 거래 금지.`;
    const result = await ask(question);
    const { text } = result;
    const match = text.split("\n")[0].match(/^PICKS:\s*([A-Z]{3,5})[ ,]+([A-Z]{3,5})[ ,]+([A-Z]{3,5})\s*$/);
    const picks = match?.slice(1) ?? [];
    const complete =
      result.complete &&
      new Set(picks).size === 3 &&
      picks.every((id) => data.sectors.some((row) => row[0] === id));
    return {
      date: rotation.date,
      sector: complete ? picks : [],
      baseline: ideas.baseline,
      universe: ideas.universe,
      ...result,
      complete,
      stocks: ideas.stocks.slice(0, count),
    };
  },
};
