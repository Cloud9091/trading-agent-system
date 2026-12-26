"""Aggregate-only trial tables. Do not emit post text, account names, links or trading recommendations."""
from measure import measure
def output():
    a,b=[measure(k,True) for k in 'AB']
    def pair(key,sub):
        return [r[key].get(sub,0) for r in (a,b)]
    def row(label,vs):
        print(f"| {label} | {vs[0]:,} | {vs[1]:,} | {sum(vs):,} |")
    print('| 운영 장부 | A | B | 합계 |\n|---|---:|---:|---:|')
    for label,key,sub in [
        ('감시 기록','tables','pulses'),('감시 중 수집 장애','states','pulse/수집 장애'),
        ('조사 작업 완료','states','research/완료'),('조사 작업 보류','states','research/보류'),
        ('조사 작업 실패','states','research/실패'),('장전 브리핑','tables','market_views'),
        ('장후 신규 심층 조사','runs','cases'),('심층 조사에서 제안한 기업 수','runs','rawFirms'),
        ('공개 심층 기업 가설','tables','paths'),('일반 기사 신호','signals','feed'),
        ('브리핑 기사 인용 일치','proofs','match'),('도메인 검사 미통과','proofs','domain'),
        ('본문 조회 불가','proofs','unavailable'),('개인 수신 글','tables','expert_posts'),
        ('개인 종합 응답','experts','combined'),('시장 모델 호출 성공','calls','market/ok'),
        ('심층 검색 호출 성공','calls','search/ok'),('전문가 분석 호출 성공','calls','insight/ok'),
        ('과거 검색 도구 재대조','audit','replayed'),('과거 검색 응답 차이','audit','different'),
        ('빈 도구 결과','audit','empty'),('본문 있는 열람 응답','audit','readText'),
        ('입력 토큰','usage','input_tokens'),('입력 중 캐시','usage','cached_input_tokens'),
        ('출력 토큰','usage','output_tokens'),('합계 토큰','usage','tokens')]:
        row(label,pair(key,sub))
    for label,key in [('직전 기록 연결','linked'),('기본 예약 누락','absent'),('기본 외 추가 작업','extra'),
                      ('운영판이 당일 지수를 신선하다고 판정한 감시','priceFresh'),
                      ('공개 미리보기 통과','preview'),('미리보기 등 오류','issues')]:
        row(label,[a[key],b[key]])
    print('\n| 뉴욕 날짜 | 브리핑 기사 | 인용 일치 | 장후 처리 | UTC 일별 토큰 |')
    print('|---|---:|---:|---|---:|')
    for r in [a,b]:
        for day,d in r['days'].items():
            _,state,task=d['tasks'][1]
            print(f"| {day} | {d.get('n',0)} | {d.get('match',0)} | {state} · {task} | {d['tokens']:,} |")
if __name__=='__main__':output()
