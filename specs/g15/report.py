from pathlib import Path
import json,csv
p=Path(__file__).resolve().parents[2]
d=p/'evaluation/g15'
out=p/'docs/investing/g15-l1'
out.mkdir(parents=True,exist_ok=True)
data=json.loads((d/'scores.json').read_text())
s=data['summary']
r=data['runs']
cases=json.loads((p/'specs/g15/cases.json').read_text())
events=[event for event,_,_,notes in cases for note in notes]
name={'forward':'정순','reverse':'역순'}
def val(xs):return ' + '.join(xs) or '—'
def ratio(a,b):return f'{a/b:.2f}'
def stable(x):return x['exact']
def get(version,order):return next(x for x in s if x['order']==order and x['version']==version)
def best(v):return [get(v,o)['exact'] for o in name]
def check(order):
 a=get('G1.3',order);b=get('G1.5',order)
 return b['exact']>a['exact'] and b['dual']>=a['dual'] and b['abstain']>=a['abstain'] and b['lossMiss']<=a['lossMiss']
def grouped(n,version):return [next(x for x in r if x['n']==n and x['version']==version and x['order']==o) for o in name]
def render(n,version):
 a,b=grouped(n,version)
 return ' / '.join(('✓ ' if q['exact'] else '✗ ')+val(q['got']) for q in [a,b])
def both(v):return sum(all(t['exact']for t in grouped(n,v)) for n in range(1,17))
def tokens(v):return sum(t['tokens'] for t in s if t['version']==v)
total=sum(tokens(v) for v in ['G1.3','비교만','G1.5'])
rows=['# G1.5 L0~L1 · 신규 16문항 기업 선별 비교','',
'**사전 규칙 기준의 정확도·보존 조건은 '+('통과했다.' if all(check(o)for o in name) else '충족하지 못했다.')+'** 두 순서 모두 정확했던 문제는 G1.3과 G1.4가 각각 '+str(both('G1.3'))+'개, 비교 지시만 추가하면 '+str(both('비교만'))+'개, G1.5는 '+str(both('G1.5'))+'개다.','',
'시험한 능력은 처음 보는 가상 사건과 두 회사의 설명에서 1~3개월 내 독자적인 기대 상향 근거가 있는 기업을 빠짐없이 고르는 것이다. 실제 투자 수익, 종목을 처음부터 발견하는 능력, 전문가를 대체할 성능은 미측정이다.','',
'## 어떤 조건에서 비교했나','',
'- [고정 문항](../../../specs/g15/cases.json) · [사전 규약](../../../specs/g15/protocol.md) · [채점 기준](../../../specs/g15/key.json) · [문항별 결과](results.csv). 원본 문항과 정답 및 요청 지문은 모델 호출 전 커밋 4e4d025에 고정했다.',
'- Codex gpt-6.2-sol low. 도구와 검색을 끈 독립 호출 96건이다. 16개 문항을 회사 설명 정순과 역순으로 제시했다. 반복은 16개로 센다. 세 조건의 순서를 섞었다. 정답은 모델 입력에서 제외했다.',
'- 실제 심층 조사 첫 응답을 각 버전의 research에 주입했다. 단위시험에서는 추가 검색과 독립 반론을 실행하지 않고 시세·공시를 가상 조회로 대체했다. G1.3·G1.4는 이 단계의 질문과 스키마가 같아서 한 응답을 공유하고 실제 함수로 각각 추출했다. G1.4의 전체 시장 전략은 아래 별도 진단에만 포함한다.',
'- 비교만은 경쟁 대안과 기존 기대 차이만 물은 조건이다. G1.5는 질문, 구조화된 출력과 전달 코드를 함께 바꿨다. 개선분 전체를 어느 한 변경의 효과로 귀속할 수 없다.','',
'## 결과','',
'| 조건 | 순서 | 정확 /16 | 첫 기업 /14 | 단독 /8 | 공동 /2 | 기권 /2 | 조달 밖 /4 | 불필요 추가 | 누락 | 적자 누락 /5 |',
'|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
for t in s:rows.append('| '+' | '.join(map(str,[t['version'],name[t['order']]]+[t[k] for k in ['exact','first','single','dual','abstain','other','extra','miss','lossMiss']]))+' |')
rows+=['','기업 집합이 정확할 때만 성공이다. 첫 기업은 기권 2건을 뺀 값이며, 공동 수혜는 양쪽 중 한 곳이면 첫 기업으로 인정한다. 추가와 누락은 기업 수다.','',
'## 모든 문항','',
'앞이 정순, 뒤가 역순이다. —는 빈 목록이다. 가상 약호는 실제 매매 대상이 아니다.','',
'| 번호 | 상황 | 기대 | G1.3·G1.4 | 비교만 | G1.5 |','|---:|---|---|---|---|---|']
for n in range(1,17):
 rows.append('| '+' | '.join([str(n),events[n-1],val(grouped(n,'G1.3')[0]['target'])]+[render(n,v) for v in ['G1.3','비교만','G1.5']])+' |')
rows+=['','## 사용량과 순서 영향','',
'| 조건 | 설명 역순에도 같은 집합 /16 | 두 순서 모두 정확 /16 | 총 토큰 | 캐시 입력 포함분 | 호출당 평균 시간 |','|---|---:|---:|---:|---:|---:|']
for v in ['G1.3','비교만','G1.5']:
 a,b=[get(v,o)for o in name]
 rows.append(f'| {v} | {a["stable"]} | {both(v)} | {tokens(v):,} | {a["cached"]+b["cached"]:,} | {(a["ms"]+b["ms"])/32000:.1f}초 |')
rows+=['',f'가상 시험 합계 {total:,}토큰. G1.4와 공유한 호출을 두 번 더하지 않았다. G1.5의 호출당 총 토큰은 기준의 {ratio(tokens("G1.5"),tokens("G1.3"))}배다. 캐시를 포함한 입력과 출력 합계이며 청구 비용과 다르다. 정기운영 일일 예산은 바꾸지 않았다.','',
'## G1.4 순위 기능 보조 진단','']
for order in name:
 x=[t for t in data['diag'] if t['order']==order]
 rows.append(f'- {name[order]} 16건에서 G1.5 응답의 firms를 G1.3 추출기에 통과시키면 {sum(len(t["g13"]) for t in x)}개, G1.4 D2.2 상단에 남은 기업은 {sum(len(t["g14"])for t in x)}개, G1.5가 ideas에서 전달한 기업은 {sum(len(t["g15"])for t in x)}개였다.')
rows+=['','이 진단은 동일한 한 응답이 추출·순위 처리 중 어떻게 바뀌는지 확인한다. G1.4에는 원래 응답에 포함된 회사만 해당 회사 설명과 함께 입력했다. 가격과 그래프 관측은 없고 회사 진술은 제공된 문서 안의 일치로만 처리했다. 이 수치는 G1.4 자체 시장 조사 성적이 아니다.']
(out/'results.ko.md').write_text('\n'.join(rows)+'\n')
with (out/'results.csv').open('w',encoding='utf-8-sig',newline='')as f:
 w=csv.writer(f);w.writerow(['번호','사건','순서','버전','기대','전달','정확','추가','누락','적자 누락','토큰','캐시 입력','소요 ms'])
 for a in sorted(r,key=lambda x:(x['n'],x['order'],x['version'])):
  w.writerow([a['n'],events[a['n']-1],name[a['order']],a['version'],val(a['target']),val(a['got']),int(a['exact']),val(a['extras']),val(a['miss']),val(a['lossMiss']),a['tokens'],a['cached'],a['ms']])
