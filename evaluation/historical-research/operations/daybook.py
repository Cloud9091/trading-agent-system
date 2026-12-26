"""Private, static reader for completed samples. No scripts or outside assets."""
from html import escape
from measure import measure,HERE

def cell(v):
    return escape(str(v or '—'))
def render():
    results=[measure(k,True) for k in 'AB']
    total=lambda name:sum(r['tables'][name] for r in results)
    tokens=sum(r['usage']['tokens'] for r in results)
    blocks=[]
    for k,r in zip('AB',results):
        rows=[]
        for day,d in r['days'].items():
            am,pm=d['tasks']
            trigger=' · '.join(sorted({symbol for symbols in d.get('interest',[]) for symbol in symbols}))
            ratio=d['tokens']/160000
            color='over' if ratio>=1 else 'under'
            rows.append(f'''<tr><th>{day[5:]}<small>{cell(am[1])}</small></th>
<td><details><summary>{cell(d.get("lead"))}</summary>
<p>기사에 연결된 종목　{cell(trigger)}</p><ul>{''.join('<li>'+cell(title)+'</li>' for title in d.get('titles',[]))}</ul>
<p>시장 조사 도구 호출 {d.get("calls",0)}회</p></details></td>
<td>{d.get('match',0)} / {d.get('n',0)}</td>
<td>{cell(pm[1])}<small>{cell(pm[2])}</small></td>
<td>{d['tokens']:,}<div class="meter"><div class="{color}" style="width:{min(100,ratio*50):.1f}%"></div></div></td></tr>''')
        name='충격 전후' if k=='A' else '정례 발표가 적은 대조 구간'
        days=list(r['days'])
        arms=r['privateArms']
        personal=' · '.join(f"{name} {arms.get(code,[0])[0]}건" for code,name in [('independent','독립'),('augmented','글 추가'),('combined','종합')])
        blocks.append(f'''<section><h2>{k}　{name}</h2>
<p>{days[0]} ~ {days[-1]} · 감시 {r['tables']['pulses']}회 · 원문 대조 성공 {r['proofs'].get('match',0)}건 · 개인 글 {r['tables']['expert_posts']}건</p><p>공개 심층 장부와 별도로 저장된 개인 비교 사례　{personal}</p>
<div class="scroll"><table><thead><tr><th>날짜</th><th>AI가 제시한 조사 방향 · 펼쳐서 기사 보기</th><th>인용 일치</th><th>장후 조사</th><th>UTC 일별 토큰</th></tr></thead>
<tbody>{''.join(rows)}</tbody></table></div></section>''')
    html='''<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'">
<title>G1.3 · 연속 구간 시험</title><style>
*{box-sizing:border-box}body{margin:auto;max-width:1120px;padding:4vw 2vw;background:#f4f6f7;color:#142a3b;font:16px/1.6 system-ui,sans-serif;word-break:keep-all}
h1,h2,p{margin:0 0 12px}header,section{border-radius:18px;padding:26px;margin-bottom:24px;background:white}header{background:#123044;color:#fff}
h1{font-size:clamp(1.5rem,3vw,2rem)}h2{font-size:1.3rem}p{font-size:.9rem;color:#506477}header p{color:#c5e2eb}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:15px;margin:22px 0}b{display:block;font-size:1.65rem;color:#85e2d1}
.warn{background:#fff4dd;padding:16px;border-left:4px solid #bf751e;margin-bottom:20px}.scroll{overflow:auto}table{border-collapse:collapse;width:100%;min-width:825px}
td,th{padding:13px 10px;text-align:left;vertical-align:top;border-bottom:1px solid #e3e9ee;font-size:.9rem;font-variant-numeric:tabular-nums}th{white-space:nowrap}thead{background:#edf4f6}
td:nth-child(2){width:49%}td:nth-child(3),td:last-child{text-align:right}small{display:block;color:#536579;margin-top:4px}summary{cursor:pointer;color:#0a545c}details[open] summary{font-weight:600;margin-bottom:10px}
.meter{position:relative;background:#e7edef;height:6px;margin-top:9px}.meter:after{content:"";position:absolute;top:-2px;height:10px;left:50%;width:2px;background:#26384b}.over,.under{height:100%}.over{background:#e39d45}.under{background:#0b9b90}
</style>''' + f'''<header><p>G1.3　 / 　운영 재생 01　 / 　미국 동부시간</p><h1>20거래일 동안 AI의 판단이 어떻게 이어졌나</h1>
<div class="stats"><div>시장 브리핑<b>{total('market_views')}건</b></div><div>신규 심층 조사 기록<b>{sum(r['runs']['cases'] for r in results)}건</b></div><div>공개 심층 추적 가설<b>{total('paths')}건</b></div><div>기록된 토큰<b>{tokens:,}</b></div></div>
<p>각 구간은 빈 장부에서 시작했다. 표는 당시 AI의 조사 메모이며 언급된 기업에 대한 투자 판단은 검증되지 않았다.</p></header>
<div class="warn">중요 기사 등급과 장중 시세를 복원하지 못했다. 감시 {total("pulses")}회 중 운영 코드가 수집 장애로 기록한 횟수는 {sum(r["states"]["pulse/수집 장애"] for r in results)}회다. 이 시험으로 시장 탈출·복귀 성능이나 수익률을 판단할 수 없다.</div>
<p>인용 일치는 보관 본문에서 문구를 찾은 건수 / 브리핑 기사 수다. 관련 종목은 추적 가설과 다르다. 토큰 막대의 검은 선은 호출 전 운영 기준 16만을 나타낸다. 장후 완료는 작업 프로세스 기준이다.</p>
{''.join(blocks)}<p>로컬 기록 · 과거 자료 검색 · 실시간 매매 및 외부 배포 없음</p></html>'''
    (HERE/'data/first-report.html').write_text(html)
if __name__=='__main__':render()
