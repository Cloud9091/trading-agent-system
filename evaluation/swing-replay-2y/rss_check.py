"""Secondary experiment only. Re-rank otherwise eligible candidates using prior observed news."""
import backtest as b,check as c
from features import *
def main():
 b.init()
 tok={
 'compute':'엔비디아|블랙웰|nvidia|gpu|blackwell|advanced micro devices|인텔|broadcom|브로드컴',
 'cloud':'클라우드|cloud computing|hyperscaler|데이터센터|data cent(er|re)s?',
 'memory':'메모리|dram|hbm|micron|마이크론|nand|웨스턴디지털|sk하이닉스',
 'optics':'광통신|광모듈|photonic|optical transceiver|광트랜시버|lumentum',
 'tools':'반도체 장비|semiconductor equipment|asml|lam research|applied materials',
 'server':'액체냉각|liquid cooling|서버|servers?|super micro computer|vertiv',
 'nuclear':'원자력|원전|nuclear power|atomic energy|nuclear reactor|smr|oklo',
 'storage':'태양광|solar|battery|bess|energy storage|전력저장',
 'software':'인공지능|generative ai|에이전트|ai agents?|ai software|palantir|팔란티어',
 'cyber':'보안|cybersecurity|cyber security|crowdstrike|palo alto networks',
 'medical':'의료 ai|의료 인공지능|의료 데이터|tempus ai|genomic|medical ai',
 'biotech':'biotech|모더나|mrna|바이오테크|제약사|biopharma',
 'space':'위성|우주|로켓|satellite|spacex|spacecraft|rocket lab',
 'defense':'드론|방산|무인기|drones?|defense spending|missile',
 'quantum':'양자|quantum|아이온큐|리게티',
 'ev':'전기차|자율주행|테슬라|tesla|electric vehicle|self.driving',
 'finance':'핀테크|대출|fintech|robinhood|sofi|affirm',
 'crypto':'비트코인|bitcoin|crypto|이더리움|ethereum',
 'consumer':'월마트|코스트코|walmart|costco|starbucks',
 'media':'streaming|넷플릭스|netflix|roku|spotify',
 'travel':'airline|air travel|호텔|항공사|airbnb|booking holdings',
 'oil':'유가|원유|oil prices?|crude oil|exxon|chevron',
 'banks':'은행|banks?|jpmorgan|goldman sachs',
 'retail':'소매|retail|애플|아이폰|apple|iphone|nike'}
 match=re.compile('|'.join('(?P<'+k+'>'+v+')' for k,v in tok.items()),re.I)
 hits=co.Counter();n=0
 for r in read('news'):
  i=bisect.bisect_right(cal,r['day']);assert i==len(cal)or cal[i]>r['day']
  text=r['title'].rsplit(' - ',1)[0]
  keys={m.lastgroup for m in match.finditer(text)}
  if keys:n+=1
  for k in keys:hits[i,k]+=1
 print('matched',n)
 for i,(ff,*_)in b.F.items():
  for g,ss in groups.items():
   current=sum(hits[q,g] for q in range(i-2,i+1));past=sum(hits[q,g]for q in range(i-17,i-2))
   for s in ss:ff[s]['news']=clip(math.log((current+2)/(past/5+2))) if current>=3 else 0.
 base=b.calc
 def modified(f,m):
  v=base(f,m)
  return v if v is None else v+factor*f['news']
 b.calc=modified
 rows=[]
 lo=bisect.bisect_left(cal,'2026-06-22')
 for arm in ('early','profit','spread','pull'):
  for factor in (0.,.3):
   curves=[b.run(arm,lo,last,phase=k)[1]for k in range(5)]
   z=b.metrics([1]+[avg(x)for x in zip(*curves)],[0],0,0,0,0)
   rows.append([arm,factor,cal[lo],cal[last],z['net'],z['mdd'],min(x[-1]-1 for x in curves)*100,max(x[-1]-1 for x in curves)*100])
 out('rss_effect','mode factor start end net mdd min max',rows)
if __name__=='__main__':main()
