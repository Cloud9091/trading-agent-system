"""Can reporting-period evidence improve a market-only release? Post-hoc ablation."""
from slow import Trend
from broker import *
def run():
 # A release counts only when its fiscal period ENDS after the alarm.
 # This is stricter than looking at the filing day, weaker than demanding a whole new quarter.
 by=defaultdict(list)
 for r in csv.DictReader(open('buyer.csv')):by[r['day']].append(r)
 state=Trend()
 labels=['fresh','both','half']
 phases={k:1. for k in labels};reading={};rows=[];events=[]
 accounts={(m,n,k):[Account()for i in range(n)] for m,n in [('chips',1),('story',1),('story',12)]for k in labels}
 nav=defaultdict(list);rankings={};i=-1;alarm=None;used=[]
 for d,v,u,t in stream():
  bar='sector'in v
  if bar:
   for key,books in accounts.items():
    a=[b.execute(t)for b in books]
    nav[key].append(dict(day=d,**{z:st.mean(r[z]for r in a)for z in a[0]}))
  state.observe(v,u,t['M'][0]if bar else None)
  if 'picks'in v:i+=1;rankings[i%12]=dict(story=v['picks']['story'],chips=v['chips'])
  if u['trigger']:alarm=d;reading.clear()
  if i<0:continue
  for r in by[d]:
   if alarm and r['end']>alarm:reading[r['id']]=float(r['value'])/float(r['prior'])-1
  count=sum(x>=.2 for x in reading.values())
  stable=bool(state.flag['link'])
  for k in labels:
   old=phases[k]
   if u['trigger']:phases[k]=0.
   elif bar and not u['links'] and count>=2 and (stable or v['rebound']):
    if k=='fresh'or stable:phases[k]=1.
    elif k=='half':phases[k]=max(.5,old)
   if phases[k]!=old:events.append(dict(day=d,rule=k,alarm=alarm,buyers=count,stable=stable,state=phases[k]))
   if phases[k]!=old or 'picks'in v:
    for (m,n,z),books in accounts.items():
     if z!=k:continue
     for j in range(min(i+1,n)) if phases[k]!=old else [i%n]:
      books[j].next=(rankings[i%12 if n==1 else j][m],phases[k])
  rows.append(dict(day=d,alarm=alarm,confirmed=count,market=stable,**phases))
 save('demand_state',rows);save('demand_trades',events)
 save('demand_summary',[dict(account=m,weeks=n,rule=k,**metric(a))for (m,n,k),a in nav.items()])
if __name__=='__main__':run()
