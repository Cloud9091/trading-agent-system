from accounts import *
def check(h,px):
 rows=[];details=[];stats=[];warning=[];events=[]
 for label,lo,hi in [('legacy','2010',start),('2010-14','2010','2015'),('2015-19','2015','2020'),('2020-24','2020',start),('recent',start,'2027')]:
  obs=[a for a in h if lo<=a['day']<hi]
  t={z['day']:i for i,z in enumerate(obs)}
  active=('hold','market','trend','hard','probe')
  accts={k:Account(.002)for k in active}
  trace=defaultdict(list);old={}
  for i,r in enumerate(obs):
   d=r['day'];op,cl,_=px[d];prev=px[obs[i-1]['day']][1]if i else cl
   for k,book in accts.items():
    trace[k].append(execute([book],d,dict(M=(cl/prev,op/prev))))
    target=controls(r,1)[k][0]
    if target!=old.get(k):book.next=(['M'],target);old[k]=target
  for k in active[1:]:trace[k+'Fixed']=matched(trace['hold'],trace[k])
  for k,x in trace.items():
   n=len(x)
   rows.append(dict(period=label,rule=k,n=n,cagr=(x[-1].nav/100)**(252/(n-1))-1,mdd=mdd([u.nav for u in x]),invested=avg([u.weight for u in x]),cost=sum(u.fee for u in x),turn=sum(u.turnover for u in x)))
  if label not in ('recent','legacy'):continue
  for ep in read('episodes'):
   if ep['period']!=label:continue
   p,b,j=[t[ep[s]]for s in ('peak','threshold','trough')]
   for k in active:
    a=trace[k]
    first=next((i for i in range(max(0,p-10),b)if controls(obs[i],1)[k][0]<1),None)
    resume=next((i for i in range(j,n-1)if controls(obs[i],1)[k][0]>.2),None)
    full=next((i for i in range(j,n-1)if controls(obs[i],1)[k][0]==1),None)
    events.append(dict(period=label,peak=ep['peak'],rule=k,drop=ep['dd'],trough=ep['trough'],threshold=ep['threshold'],
     prior=int(controls(obs[b-1],1)[k][0]<1),prepeak=int(first!=None and first<p),lead=b-first if first!=None else '',
     net=a[j].nav/a[p].nav-1,delay=resume+1-j if resume!=None else '',first=a[resume+1].day if resume!=None else '',
     full=full+1-j if full!=None else '',rebound21=a[j+21].nav/a[j].nav-1 if j+21<n else ''))
  for k in ('alert','simple','defense','hot','tired'):
   prev=next((z for z in reversed(h) if z['day']<lo),None)
   last=-100;seen=[]
   prior=prev and (prev['state']=='defense'if k=='defense'else prev['trend']<1 if k=='simple'else prev[k])
   for i,r in enumerate(obs[:-21]):
    flag=r['state']=='defense'if k=='defense'else r['trend']<1 if k=='simple'else r[k]
    onset=flag and not prior;prior=flag
    if not onset or i-last<21:continue
    last=i;op=px[obs[i+1]['day']][0];fwd=[px[u['day']][1]for u in obs[i+1:i+22]]
    peak=px[r['day']][1]/(1+r['high'])
    record=dict(period=label,rule=k,day=r['day'],late=int(r['high']<=-.05),hit=int(min(fwd)/op<=.95),
     opportunity=int(fwd[-1]/op>=1.03 and min(fwd)/op>.97),breach=int(min(fwd)/peak<=.95),worst=min(fwd)/op-1)
    seen.append(record);details.append(record)
   timely=[r for r in seen if not r['late']]
   warning.append(dict(period=label,rule=k,n=len(seen),hits=sum(r['hit']for r in seen),late=len(seen)-len(timely),timely_hit=sum(r['breach']for r in timely),opportunities=sum(r['opportunity']for r in seen)))
  for k in active:
   e=[r for r in events if r['period']==label and r['rule']==k]
   stats.append(dict(period=label,rule=k,total=len(e),any_signal=sum(r['lead']!=''for r in e),
    before_peak=sum(r['prepeak']for r in e),prior_day=sum(r['prior']for r in e),large=sum(float(r['drop'])<=-.1 for r in e),
    missed_large=sum(not r['prior']and float(r['drop'])<=-.1 for r in e),
    mean_dd=avg([r['net']for r in e]),mean_rebound=avg([r['rebound21']for r in e if r['rebound21']!='']),
    median_delay=st.median([r['full']for r in e if r['full']!=''])))
 write('spy_history',rows);write('alerts_detail',details);write('alerts_summary',warning);write('timing',events);write('timing_summary',stats)
if __name__=='__main__':check(list(tracks()),quotes('SPY'))
