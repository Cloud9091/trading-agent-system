// The admission cap and all per-role limits remain in the original journal.
// These are soft work allocations. No hidden denial, result trimming or usage discount.
export function envelope(db, day, kind, cap) {
  const rows=db.all("SELECT kind,status,usage FROM calls WHERE day=?",day);
  const used=rows.reduce((n,r)=>n+(JSON.parse(r.usage)?.tokens??0),0);
  const remaining=Math.max(0,cap-used);
  const follow=rows.some(r=>r.kind==="search"&&r.status==="ok");
  const share=kind==="market" ? 0.40 : kind==="insight" ? 0.125 : follow ? 0.14 : 0.30;
  const reserve=kind==="market" ? 0.60 : kind==="insight" ? 0.475 : follow ? 0.035 : 0.175;
  const target=Math.max(0,Math.min(Math.floor(cap*share),remaining-Math.round(cap*reserve)));
  return {kind,day,cap,used,remaining,follow,target};
}
export function guide(e) {
  return "\n공유 예산 운영 지침. 오늘 전체 "+e.cap+"토큰 중 현재 "+e.remaining+
    "토큰이 남았다. 이번 역할의 목표는 누적 입력·캐시·출력 합계 "+e.target+
    "토큰이다. 이후 검증과 반론 몫을 남긴다. 도구를 호출할 때마다 앞선 문맥도 사용량에 다시 포함된다. "+
    "원래의 모든 조사 항목과 검증 기준을 수행한다. 관련 질문은 묶어서 조회하고 중복 조회와 장황한 중간 설명을 피한다. "+
    "본문은 필요한 부분부터 대조하며 최종 필드는 모두 채운다. 근거가 없으면 빈칸 사유를 적는다. 예산 목표 자체를 기권 사유로 쓰지 않는다.";
}
