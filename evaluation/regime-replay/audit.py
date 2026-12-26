"""Prefix reproducibility, date boundaries and separate checks of financial accounting."""
import market as monitor, signals, risk_score
from common import *
from accounts import Account,tracks,controls
from itertools import zip_longest
def test():
 with open('orders.jsonl')as f:
  bars=[];weeks=[];symbols=set()
  for i,line in enumerate(f):
   z=json.loads(line)
   assert z['day']==str(dt.date.fromisoformat(start)+dt.timedelta(days=i))
   if z['bar']:bars.append(z['day'])
   w=z['week']
   if not w:continue
   assert z['bar'] and len(bars)%5==1
   weeks.append(z['day'])
   assert all(len(set(v))==10 and set(v)<=set(w['companies'])for v in w['stocks'].values())
   assert len(w['sectors']['rotate'])==2 and set(w['sectors']['rotate'])<=set(w['sectors']['baseline'])
   assert all(w['metrics'][s]['prior']>2 for s in w['sectors']['rotate'])
   symbols.update(w['companies'])
  assert (i+1,len(bars),len(weeks),len(symbols))==(730,501,101,832)
 print('days, sessions, weekly forecasts, eligible names',i+1,len(bars),len(weeks),len(symbols))
 for until in ('2025-05-30','2026-06-12'):
  for path,source in (('states',monitor.run),('orders',signals.run)):
   with open(path+'.jsonl')as f:
    for j,z in enumerate(source(until)):
     assert enc(z)==next(f).strip()
    assert json.loads(next(f))['day']>until
    print('identical prefix',path,until,j+1)
 assert len(list(tracks()))==4271
 assert len(read('audience'))==110
 assert len([r for r in read('forecast')if r['span']=='21'and r['policy']=='rotate'])==96
 for r in read('forecast'):
  i=bars.index(r['day'])
  assert r['fill']==bars[i+1] and r['until']==bars[i+int(r['span'])]
 assert all(int(r['unpriced'])==0 for r in read('scored_stocks')if r['span']=='21')
 print('weekly fills and endpoints checked. No missing 21-day endpoint in selected names.')
 # Isolated gap test. Never award a pre-fill rise or erase an exit gap.
 b=Account(0);b.next=(['M'],1)
 assert abs(b.execute({'M':(1.32,1.2)})['nav']-110)<1e-8
 b.next=([],0);assert abs(b.execute({'M':(.7,.9)})['nav']-99)<1e-8
 book=defaultdict(dict)
 for r in read('nav'):
  if r['book']=='previous':book[r['rule']][r['day']]=r
  assert -1e-7<=float(r['weight'])<=1.000001
 for r in read(N/'nav'):
  for k,n in [('hold','swing_hold'),('event','swing_blend')]:
   assert abs(float(book[k][r['day']]['nav'])-float(r[n]))<1e-7
 for r in read('portfolio'):
  if r['book']!='previous'or r['group']!='all':continue
  path=book[r['rule']]
  assert abs(float(r['dd'])-mdd([float(x['nav'])for x in path.values()]))<1e-10
  if r['rule'].endswith('Fixed'):
   target=book[r['rule'][:-5]]
   assert abs(float(r['weight'])-avg([float(x['weight'])for x in target.values()]))<1e-8
 print('Opening gaps, NAV, drawdown, cash matching, two previous paths x 501 closes OK.')
 a=[dict(close=x,day=str(i),state='bull',alert=False,hot=False,simple=False,open=x)for i,x in enumerate([100,101,97,92])]
 last=risk_score.events(a,'test')
 assert len(last)==1 and last[0]['threshold']==last[0]['trough']=='3' and not last[0]['recovered']
 q=[r for r in read('episodes')if r['period']=='recent']
 assert len(q)==4 and sum(v['before_peak']=='True'for v in q)==2
 assert len([x for x in read('outcomes')if x['day']>=start and x['until']])==480
 fresh=[x for x in read('warnings')if x['period']=='recent'and x['rule']=='alert']
 assert len(fresh)==12 and sum(int(x['drop'])for x in fresh)==1
 assert fresh[0]['day']>'2024-12-26'
 print('Censored labels and terminal drawdowns OK.')
if __name__=='__main__':test()
