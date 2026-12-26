from common import *
from accounts import tracks,controls
def compact(row,keys):
 return [round(float(row[k]),5)for k in keys.split()]
def build():
 q={z['day']:z for z in tracks()};labels={x['day']:x for x in read('outcomes')};ids=meta()
 daily=[];leaders=[]
 stats={r['rule']:compact(r,'weight chance risk dd ret') for r in read('portfolio')if r['book']=='previous'and r['group']=='all'}
 rules=['hard','hold','hardFixed','market','trend','probe','hardLocal','event','combined']
 nav={k:[]for k in rules}
 for r in read('nav'):
  if r['book']=='previous'and r['rule']in nav:nav[r['rule']].append(compact(r,'nav weight'))
 outcomes={(r['day'],r['sector']):r for r in read('scored_sectors')if r['span']=='21'}
 stocks=defaultdict(list)
 for row in read('candidates'):
  if row['policy']=='previous':stocks[row['day']].append(row)
 last=None
 for z in map(json.loads,open('orders.jsonl')):
  if not z['bar']:continue
  d=z['day'];a=q[d];label=labels[d]
  if z['week']:
   w=z['week'];ss=w['sectors']['rotate'];lst=[ids[x]['symbol']for x in w['stocks']['previous']]
   sector=[(s,w['metrics'][s]['prior'])for s in ss]
   res=None
   if stocks[d]:
    res=[[s,int(outcomes[d,s]['hit']),round(float(outcomes[d,s]['ret']),4)]for s in ss]
   last=dict(day=d,s=sector,lst=lst,res=res,winners=[x['symbol']for x in stocks[d]if x['freshwin']=='1'],until=label['until'])
   leaders.append(last)
  flags=[s for s,x in [('과열권',a['hot']),('과열 후 약화',a['tired']),('고점 부근 내부 약화',a['hollow']),('변동성 압력',a['vol']),('회사채 상대 약세',a['credit']),('장기채 하락',a['bonds']),('단기 급락',a['rolling']),('방어 조건 발생',a['shock'])]if x]
  daily.append(dict(d=d,s=a['state'],f=flags,ma=round(a['ma50gap'],4),v=a['vix'],n=a['width'],p=round(float(label['close']),4),e=z['event'],w=len(leaders)-1,
   tail=compact(label,'gain low')if label['until']else None,t={s:round(t,3)for s,(t,_) in controls(a,z['event']).items()if s in rules}))
 data=dict(nav=nav,a=daily,stats=stats,weeks=leaders)
 Path('index.html').write_text(Path('page.html.in').read_text().replace('/*DATA*/',enc(data).replace('</','<\\/')))
if __name__=='__main__':build()
