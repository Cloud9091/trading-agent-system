// Edges are editable research hypotheses. They are independent of measured returns.
const pathways = [
  [
    "AI 인프라",
    [["AIQ"], ["SMH", "SKYY", "IGV"], ["SRVR", "CIBR", "BOTZ"], ["GRID", "URA", "COPX"]],
    [
      ["AIQ", "SMH", "모델 학습·추론용 가속기 수요"],
      ["AIQ", "SKYY", "클라우드 연산 사용량 증가 가능성"],
      ["AIQ", "IGV", "업무용 소프트웨어에 AI 기능 통합"],
      ["SMH", "SRVR", "서버 증설에 필요한 데이터센터 공간"],
      ["SKYY", "SRVR", "클라우드 사업자의 데이터센터 임차 수요"],
      ["SKYY", "CIBR", "클라우드 접근 통제와 보안 수요"],
      ["IGV", "BOTZ", "자동화 시스템에 제어 소프트웨어 적용"],
      ["SRVR", "GRID", "데이터센터 전력망 접속과 설비 증설"],
      ["SRVR", "URA", "안정적인 전력 조달을 위한 원전 계약 가능성"],
      ["SRVR", "COPX", "전력 배선과 냉각 설비용 구리 수요"],
    ],
  ],
  [
    "전력·에너지",
    [
      ["XLI", "XLU"],
      ["PAVE", "ICLN", "XOP"],
      ["GRID", "TAN", "OIH"],
      ["COPX", "LIT"],
    ],
    [
      ["XLI", "PAVE", "산업시설 증설에 따른 건설 수요"],
      ["XLU", "PAVE", "전력 공급 인프라 건설"],
      ["XLU", "ICLN", "저탄소 발전원 도입"],
      ["XLU", "XOP", "가스 발전 연료 수요"],
      ["PAVE", "GRID", "전력망 보강 공사"],
      ["ICLN", "GRID", "신규 발전원의 계통 연계"],
      ["ICLN", "TAN", "태양광 모듈 수요"],
      ["XOP", "OIH", "시추·유지보수 발주"],
      ["GRID", "COPX", "송배전 케이블 소재 수요"],
      ["GRID", "LIT", "전력 저장장치용 배터리 수요"],
      ["TAN", "LIT", "태양광 출력 변동을 완화할 저장장치 수요"],
    ],
  ],
  [
    "금융·소비",
    [["XLF"], ["KRE", "FINX", "KIE"], ["XHB", "XRT", "JETS"], ["XLB", "IYT", "ITA"]],
    [
      ["XLF", "KRE", "은행권 조달 환경의 지역은행 전파"],
      ["XLF", "FINX", "금융 서비스 디지털화"],
      ["XLF", "KIE", "금리 변화에 따른 보험 자산 운용 여건"],
      ["KRE", "XHB", "주택 건설 대출 여건"],
      ["FINX", "XRT", "전자결제와 소비자 금융 이용"],
      ["KIE", "JETS", "항공 보험료와 운항 비용의 연관성"],
      ["XHB", "XLB", "주택 건설용 원자재 수요"],
      ["XRT", "IYT", "소매 재고 운송 수요"],
      ["JETS", "ITA", "항공기 교체와 부품 발주"],
    ],
  ],
  [
    "헬스케어",
    [["XLV"], ["XPH", "IHI"], ["XBI", "BOTZ"], ["AIQ"]],
    [
      ["XLV", "XPH", "의약품 지출의 제약업 매출 기여"],
      ["XLV", "IHI", "병원 장비 투자"],
      ["XPH", "XBI", "신약 후보 기술 도입과 공동 개발"],
      ["IHI", "BOTZ", "수술·검사 자동화 장비 수요"],
      ["XBI", "AIQ", "약물 설계용 AI 연산 수요"],
      ["BOTZ", "AIQ", "로봇 영상 인식·판단 모델 수요"],
    ],
  ],
];
// Keep each ETF's identity across dates, rank changes and missing series.
const tickerColors = {
  XLK: "#2563eb",
  XLF: "#ca367a",
  XLE: "#916315",
  XLI: "#7845d6",
  XLV: "#088b87",
  XLY: "#855139",
  XLP: "#5c7500",
  XLU: "#334765",
  XLB: "#eb7210",
  XLRE: "#159ac9",
  XLC: "#dd3441",
  SMH: "#c03832",
  AIQ: "#0f939f",
  BOTZ: "#8350ad",
  CIBR: "#007a66",
  SKYY: "#ea671e",
  IGV: "#9d3677",
  SOCL: "#6c8121",
  SIXG: "#193e8a",
  QTUM: "#514de2",
  ITA: "#ae7611",
  UFO: "#4083ca",
  PAVE: "#a0492e",
  GRID: "#32974a",
  URA: "#d44391",
  TAN: "#e49d07",
  ICLN: "#195d48",
  LIT: "#b25dde",
  COPX: "#c55106",
  GDX: "#817203",
  XOP: "#645554",
  OIH: "#597a99",
  XBI: "#a22255",
  IHI: "#004d73",
  XPH: "#469aa7",
  KRE: "#772632",
  KIE: "#447c49",
  FINX: "#8632a0",
  XHB: "#1a629b",
  XRT: "#e45665",
  JETS: "#367bfa",
  IYT: "#544590",
  SRVR: "#506574",
};
function tickerColor(id) {
  if (Object.hasOwn(tickerColors, id)) return tickerColors[id];
  const hash = Array.from(id).reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0, 0);
  return `hsl(${(hash * 137.508) % 360} 65% 42%)`;
}
window.marketMaps = (D, host, esc, mode) => {
  const net = mode === "network",
    rows = D.rotation.rows,
    { dates, values } = D.flow;
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  const fmt = (x) => (x == null ? "—" : (x > 0 ? "+" : "") + x.toFixed(1));
  const palette = ["#2664b0", "#007961", "#9d540c", "#b43c4a"];
  const phases = ["회복", "주도", "둔화", "소외"];
  const phase = (x, y) => (x > 0 ? (y > 0 ? 1 : 2) : y > 0 ? 0 : 3);
  host.innerHTML = `<section class="maps">
 <div class="row"><h2>${net ? "산업별 수요 연결 가설" : "상대강도와 모멘텀"}</h2><div class="controls">
 <select id="scope" aria-label="분석 범위">${(net ? pathways.map((p) => p[0]) : ["섹터", "세부 테마"]).map((x, i) => `<option value="${i}">${x}</option>`).join("")}</select>
 <select id="period" aria-label="수익률 기간"><option value="5">5거래일</option><option selected value="20">20거래일</option><option value="63">63거래일</option></select></div></div>
 <p>${net ? "화살표는 수요나 비용이 전달될 수 있는 경로를 나타냅니다. 실제 자금 이동이나 검증된 인과관계를 뜻하지 않습니다." : "가로축은 SPY 대비 초과 수익률, 세로축은 20거래일 전 대비 초과 수익률 변화입니다. 가장 크고 진한 원이 선택한 날짜입니다. 흰 테두리는 5거래일 간격의 관측값이고, 작은 원들은 그 사이를 잇습니다."}</p>
 <div class="timeline"><output></output><input aria-label="관찰 시점" type="range" min="${net ? 0 : 4}" max="9" value="9"><button id="now">최신</button></div>
 <div class="atlas"><div class="canvas"></div><aside></aside></div>
 <p class="mapnote">${net ? "각 노드의 수치는 SPY 대비 초과 수익률(%p)입니다. 청록은 시장 상회, 주황은 시장 하회이며 ±10%p에서 가장 진합니다. 산업을 선택하면 직접 연결된 경로를 강조합니다." : "RRG 개념을 응용한 자체 지표입니다. 두 축의 단위는 %p입니다. 원과 꼬리의 색은 분야별로 고정됩니다. 목록에서 분야를 선택하면 경로를 강조합니다. 현재 시점까지 최대 6개 관측값을 표시합니다."}</p></section>`;
  const get = (s) => host.querySelector(s),
    time = get("input"),
    scope = get("#scope"),
    period = get("#period");
  let selected = "";
  function draw() {
    const t = +time.value,
      n = period.value;
    get("output").textContent = dates[t];
    const rs = (id, i = t) => values[id]?.[n]?.[i] ?? null;
    const point = (id, i = t) => {
      const x = rs(id, i),
        prev = rs(id, i - 4);
      return x == null || prev == null ? null : { x, y: x - prev };
    };
    const name = (id) => esc(byId[id]?.name ?? id);
    const canvas = get(".canvas"),
      side = get("aside");
    if (!net) {
      const group = rows
        .filter((r) => r.group === (scope.value === "0" ? "sector" : "theme"))
        .map((r) => r.id)
        .filter((id) => point(id))
        .sort((a, b) => point(b).x - point(a).x);
      if (!group.length) {
        canvas.textContent = "시세 부족";
        side.textContent = "";
        return;
      }
      if (!group.includes(selected)) selected = group[0];
      const series = (id) => dates.map((_, i) => point(id, i));
      const all = group.flatMap(series).filter(Boolean);
      const extent = (k) => Math.max(2, Math.ceil(Math.max(...all.map((p) => Math.abs(p[k]))) / 2) * 2);
      const a = extent("x"),
        b = extent("y"),
        scaleX = (x) => 350 + (x / a) * 285,
        scaleY = (y) => 250 - (y / b) * 182;
      const q = point(selected);
      let svg = '<svg viewBox="0 0 700 500" aria-label="상대강도와 모멘텀 사분면">';
      for (const [i, x, y] of [
        [0, 0, 0],
        [1, 350, 0],
        [2, 350, 250],
        [3, 0, 250],
      ]) {
        svg += `<rect x="${x}" y="${y}" width="350" height="250" fill="${palette[i]}" opacity=".035"/><text x="${x ? 672 : 28}" y="${y ? 476 : 34}" text-anchor="${x ? "end" : "start"}" font-weight="700" fill="${palette[i]}">${phases[i]}</text>`;
      }
      for (const k of [-1, -0.5, 0, 0.5, 1]) {
        svg += `<path d="M${scaleX(k * a)} 50V450 M48 ${scaleY(k * b)}H652" stroke="${k ? "#dbe4e6" : "#8ca3b2"}" stroke-dasharray="${k ? "4 4" : "0"}"/><text x="${scaleX(k * a)}" y="448" text-anchor="middle">${k * a}</text><text x="43" y="${scaleY(k * b) + 5}" text-anchor="end">${k * b}</text>`;
      }
      svg +=
        '<text x="350" y="478" text-anchor="middle">상대강도 →</text><text x="350" y="29" text-anchor="middle">모멘텀 ↑</text>';
      const ordered = [selected, ...group.filter((id) => id !== selected)];
      const labels = [],
        dots = ordered.map((id) => [scaleX(point(id).x), scaleY(point(id).y)]);
      // Keep labels away from the selected trail, especially its first few circles.
      const reserved = [];
      for (let i = 4; i < t; i++) {
        const p = point(selected, i),
          q = point(selected, i + 1);
        if (!p || !q) continue;
        for (let k = 0; k <= 100; k++) {
          reserved.push([scaleX(p.x + ((q.x - p.x) * k) / 100), scaleY(p.y + ((q.y - p.y) * k) / 100)]);
        }
      }
      for (const id of ordered) {
        const { x, y } = point(id),
          cx = scaleX(x),
          cy = scaleY(y);
        if (labels.length >= 13) break;
        for (const [dx, dy] of [
          [0, -21],
          [0, 23],
          [35, 0],
          [-35, 0],
          [34, 22],
          [-34, -21],
          [34, -21],
          [-34, 22],
        ]) {
          const u = cx + dx,
            v = cy + dy;
          if (
            u < 68 ||
            u > 632 ||
            v < 51 ||
            v > 423 ||
            reserved.some(([px, py]) => Math.abs(px - u) < 30 && Math.abs(py - v) < 15) ||
            labels.some((l) => Math.abs(l.u - u) < 55 && Math.abs(l.v - v) < 21) ||
            dots.some(([px, py]) => Math.abs(px - u) < 29 && Math.abs(py - v) < 16)
          )
            continue;
          labels.push({ u, v, id, cx, cy });
          break;
        }
      }
      // Fill in screen space. Only observed positions get tooltips and white rings.
      const backToFront = ordered.reverse();
      let heads = "";
      for (const id of backToFront) {
        const active = id === selected;
        const color = tickerColor(id);
        const strength = active ? 1 : group.length > 15 ? 0.22 : 0.34;
        const size = active ? 5 : 2.8;
        const radius = (age) => size * (1 - 0.13 * age);
        const alpha = (age) => strength * (0.85 - 0.14 * age);
        let beads = "",
          marks = "";
        for (let age = 0; age <= t - 4; age++) {
          const p = point(id, t - age);
          if (!p) continue;
          const cx = scaleX(p.x),
            cy = scaleY(p.y);
          const mark = `<circle data-fund="${esc(id)}" data-age="${age}" cx="${cx}" cy="${cy}" r="${age === 0 ? (active ? 10 : 6.5) : radius(age) * 1.5}" opacity="${age === 0 ? 1 : alpha(age) + 0.13}" stroke="white" stroke-width="${age === 0 ? 1.8 : 1}" fill="${color}"><title>${name(id)} · ${dates[t - age]} · 상대강도 ${fmt(p.x)} · 모멘텀 ${fmt(p.y)}</title></circle>`;
          if (age === 0) heads += mark;
          else marks = mark + marks;
          if (t - age <= 4) continue;
          const prev = point(id, t - age - 1);
          if (!prev) continue;
          const dx = scaleX(prev.x) - cx,
            dy = scaleY(prev.y) - cy,
            dist = Math.hypot(dx, dy);
          // Adapt the step to the shrinking diameter so even long jumps stay connected.
          for (let d = radius(age); d < dist; ) {
            const f = d / dist,
              a = age + f,
              r = radius(a);
            beads += `<circle cx="${(cx + dx * f).toFixed(2)}" cy="${(cy + dy * f).toFixed(2)}" r="${r.toFixed(2)}" opacity="${alpha(a).toFixed(3)}"/>`;
            d += r * 1.7;
          }
        }
        svg += `<g class="trail" data-fund="${esc(id)}" fill="${color}">${beads}</g>${marks}`;
      }
      svg += heads;
      for (const { id, u, v, cx, cy } of labels)
        svg += `<g data-fund="${esc(id)}"><path d="M${cx} ${cy} L${u} ${v}" stroke="#789" opacity=".36"/><rect x="${u - 25}" y="${v - 10}" width="50" height="20" rx="5" stroke="${tickerColor(id)}" stroke-width="${id === selected ? 2 : 1}" fill="${id === selected ? "#14364a" : "white"}"/><text x="${u}" y="${v + 5}" fill="${id === selected ? "white" : "#243d51"}" text-anchor="middle">${esc(id)}</text></g>`;
      canvas.innerHTML = `${svg}</svg>`;
      side.innerHTML = `<b>${name(selected)} (${esc(selected)}) · ${phases[phase(q.x, q.y)]}</b><p>상대강도 ${fmt(q.x)} · 모멘텀 ${fmt(q.y)}</p><div class="funds">${group
        .map((id) => {
          const p = point(id),
            k = phase(p.x, p.y);
          return `<button data-fund="${esc(id)}" aria-pressed="${selected === id}"><span><i aria-hidden="true" style="display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px;background:${tickerColor(id)}"></i>${name(id)}</span><strong>${phases[k]} ${fmt(p.x)}</strong></button>`;
        })
        .join("")}</div>`;
    } else {
      const [, cols, links] = pathways[+scope.value];
      const positions = {};
      cols.forEach((col, j) => {
        col.forEach((id, i) => {
          positions[id] = [10 + 206 * j, 25 + 140 * (i + (3 - col.length) / 2)];
        });
      });
      if (!(selected in positions)) selected = cols[0][0];
      const related = links.filter(([a, b]) => [a, b].includes(selected));
      const neighbors = new Set(related.flatMap(([a, b]) => [a, b]));
      let svg = '<svg viewBox="0 0 800 398" aria-label="산업 간 수요 경로">';
      for (const edge of [...links].sort(
        (a, b) => Number(related.includes(a)) - Number(related.includes(b)),
      )) {
        const [a, b] = edge,
          [x, y] = positions[a],
          [u, v] = positions[b],
          color = related.includes(edge) ? "#215b83" : "#b7c8cf";
        svg += `<path d="M${x + 162} ${y + 44} C${x + 185} ${y + 44},${u - 23} ${v + 44},${u - 6} ${v + 44}" stroke="${color}" stroke-width="${related.includes(edge) ? 3 : 1.5}" fill="none"/><path d="M${u - 9} ${v + 39} l9 5 -9 5Z" fill="${color}"/>`;
      }
      for (const [id, [x, y]] of Object.entries(positions)) {
        const v = rs(id),
          heat = v == null ? 0 : Math.min(1, Math.abs(v) / 10);
        svg += `<g transform="translate(${x} ${y})" data-fund="${id}" tabindex="0" role="button" aria-label="${name(id)}"><rect width="162" height="88" rx="11" fill="#f3f6f8" stroke="${neighbors.has(id) ? "#215b83" : "#d9e1e6"}" stroke-width="${id === selected ? 3 : 1}"/><rect width="162" height="88" rx="11" fill="${v >= 0 ? "#007166" : "#bc492a"}" opacity="${heat}"/><g fill="${heat > 0.64 ? "white" : "#112d41"}" text-anchor="middle"><text x="81" y="22" font-size="13">${id}</text><text x="81" y="45" font-size="15" font-weight="600">${name(id)}</text><text x="81" y="72" font-size="21" font-weight="700">${fmt(v)}</text></g></g>`;
      }
      canvas.innerHTML = `${svg}</svg>`;
      side.innerHTML = `<b>${name(selected)} (${esc(selected)}) · ${fmt(rs(selected))}%p</b><p>직접 연결된 가설 ${related.length}개</p>${related.map(([a, b, reason]) => `<button class="edge" data-fund="${a === selected ? b : a}"><b>${name(a)} → ${name(b)}</b><br>${reason}</button>`).join("")}`;
    }
    const list = get(".funds");
    if (list) list.scrollTop = Math.max(0, list.querySelector("[aria-pressed=true]").offsetTop - 150);
    for (const node of host.querySelectorAll("[data-fund]")) {
      node.onclick = () => {
        selected = node.dataset.fund;
        draw();
      };
      if (node.tagName === "g")
        node.onkeydown = (e) => {
          if (["Enter", " "].includes(e.key)) {
            e.preventDefault();
            node.onclick();
          }
        };
    }
  }
  scope.onchange = () => {
    selected = "";
    draw();
  };
  period.onchange = time.oninput = draw;
  get("#now").onclick = () => {
    time.value = 9;
    draw();
  };
  draw();
};
