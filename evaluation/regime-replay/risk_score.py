from common import *
def book():
 a=load_json('states');m=quotes('SPY')
 for i,r in enumerate(a):
  r['close']=m[r['day']][1];r['open']=m[r['day']][0]
  r['simple']=r['trend']<1
  r['onset']=r['alert']and (not i or not a[i-1]['alert'])
  r['late']=r['high']<=-.05
  r['pre']=r['alert'] and not r['late']
 for i,r in enumerate(a):
  if i+21>=len(a):continue
  s=a[i+1]['open'];z=[u['close']/s-1 for u in a[i+1:i+22]]
  r.update(gain=z[-1],low=min(z),drop=min(z)<=-.05,upside=min(z)>-.03 and z[-1]>=.03,until=a[i+21]['day'])
 return a
def events(a,tag):
 out=[];peak=0;breach=None;trough=0
 for j,row in enumerate(a):
  if row['close']<a[peak]['close']:
   if row['close']<a[trough]['close']:trough=j
   if row['close']<=a[peak]['close']*.95 and breach is None:breach=j
  if row['close']>=a[peak]['close'] or j==len(a)-1:
   if breach is not None:
    sel=range(max(0,peak-10),breach)
    first=next((i for i in sel if a[i]['alert']),None)
    simple=next((i for i in sel if a[i]['simple']),None)
    g=next((i for i in range(trough,len(a))if a[i]['state'] in ('bull','heat')),None)
    out.append(dict(period=tag,peak=a[peak]['day'],threshold=a[breach]['day'],trough=a[trough]['day'],dd=a[trough]['close']/a[peak]['close']-1,
      recovered=row['day'] if row['close']>=a[peak]['close']else '',warning=a[first]['day']if first!=None else '',lead=breach-first if first!=None else '',
      relative_peak=first-peak if first!=None else '',before_peak=any(a[i]['alert'] for i in sel if i<peak),on_peak=a[peak]['alert'],
      simple=a[simple]['day']if simple!=None else '',heat=any(a[i]['hot']for i in sel),fragile=any(a[i]['state']=='fragile'for i in sel),
      full_signal=a[g]['day']if g!=None else '',delay=g-trough if g!=None else '',rebound=a[g+1]['open']/a[trough]['close']-1 if g!=None and g+1<len(a)else ''))
   peak=trough=j;breach=None
 return out
def summary(a):
 rows=[];episodes=[];onsets=[]
 for t,left,right in [('legacy','2010-01-01','2024-12-24'),('recent',start,end),('y1',start,cut),('y2','2025-12-25',end)]:
  q=[r for r in a if left<=r['day']<=right]
  # The recent window starts mid-alert. A pre-existing state is not a new signal.
  prev=next((z for z in reversed(a) if z['day']<left),None)
  if t in ('legacy','recent'):episodes.extend(events(q,t))
  eligible=[r for r in q if r.get('until','9999')<=right]
  for k in ['all','alert','simple','pre','tired','hot','onset','quiet','unheated','normalheat','hotweak','bull','heat','mixed','recover','fragile','defense','bullish']:
   def take(r):
    if k=='all':return True
    if k=='bullish':return r['bull']
    if k=='quiet':return not r['alert']
    if k=='unheated':return r['bull']and not r['hot'] and not r['alert']
    if k=='normalheat':return r['hot']and not r['alert']
    if k=='hotweak':return r['hot']and r['alert']
    return r[k] if k in ('alert','simple','pre','tired','hot','onset')else r['state']==k
   obs=list(filter(take,eligible));cnt=len(obs)
   rows.append(dict(period=t,kind=k,days=sum(map(take,q)),observed=cnt,drops=sum(r['drop']for r in obs),prob=avg([r['drop']for r in obs]),capture=sum(r['drop']for r in obs)/max(1,sum(r['drop']for r in eligible)),opportunity=avg([r['upside']for r in obs]),mean=avg([r['gain']for r in obs]),low=avg([r['low']for r in obs])))
  if t in ('legacy','recent'):
   for x in ('alert','simple','tired'):
    last=-100
    for i,r in enumerate(eligible):
     if not r[x] or i-last<21 or (eligible[i-1][x] if i else prev and prev[x]):continue
     last=i
     onsets.append(dict(period=t,rule=x,day=r['day'],state=r['state'],already5=int(r['late']),until=r['until'],drop=int(r['drop']),opportunity=int(r['upside']),gain=r['gain'],low=r['low']))
 write('risk',rows);write('episodes',episodes);write('warnings',onsets)
 write('outcomes',[{k:r.get(k,'')for k in ('day','close','state','size','alert','hot','tired','high','gain','low','drop','upside','until')}for r in a])
if __name__=='__main__':summary(book())
