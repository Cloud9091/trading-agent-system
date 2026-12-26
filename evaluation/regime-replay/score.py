from common import *
import random,urllib.parse as qp
def views():
 out=defaultdict(list)
 for r in read('audience'):
  p=Path('raw/views')/(qp.quote(r['title'],safe='')+'.json')
  if not p.exists():continue
  days={dt.datetime.strptime(x['timestamp'][:8],'%Y%m%d').date().isoformat():x['views']for x in json.load(p.open())['items']}
  out[tickers[r['sector']]].append(days)
 print('pages', {s:len(v)for s,v in out.items()})
 return out
def readerlift(book,startday,endday):
 def date(s):return dt.date.fromisoformat(s)
 a,b=date(startday),date(endday)
 prior=[str(a-dt.timedelta(days=i))for i in range(28)]
 # Wikipedia uses UTC, so skip the entire decision date in the outcome.
 future=[str(a+dt.timedelta(days=i))for i in range(1,(b-a).days+1)]
 answer={}
 for s,articles in book.items():
  relative=[]
  for z in articles:
   old=[z[d]for d in prior if d in z];new=[z[d]for d in future if d in z]
   if len(old)>=25 and len(new)==len(future)and avg(old)>0:relative.append(avg(new)/avg(old)-1)
  answer[s]=st.median(relative)if relative else 0.
 return answer
def paths():
 ds=[];sp=[];ro=[];cl=[];volume=[];latest={}
 for d,p,x,_,_ in orig():
  if not p['live'] or not p['spy']:continue
  ds.append(d);ro.append({i:latest.get(i,1.)*gap for i,(k,gap)in x.items()})
  cl.append({i:latest.get(i,1.)*k for i,(k,gap)in x.items()});latest.update(cl[-1])
  volume.append({i:v for i,_,_,_,_,_,v in p['rows']})
 return ds,ro,cl,volume
def main():
 book=views();dates,o,c,vol=paths();px={s:quotes(s)for s in funds}
 states={r['day']:r for r in read('outcomes')};rows=[];picks=[];companies=[];ranksheet=[]
 for line in open('orders.jsonl'):
  z=json.loads(line);w=z['week']
  if not w:continue
  d=z['day'];i=dates.index(d);st0=z['market'];obs=w['companies'];eligible=w['sectors']['baseline'];metric=w['metrics']
  for k in funds:ranksheet.append(dict(day=d,state=st0,sector=k,forecast=int(k in w['sectors']['rotate']),**metric[k]))
  for n in [5,21,63]:
   if i+n>=len(dates):continue
   a=i+1;b=i+n;first=dates[a];last=dates[b]
   bench=c[b]['M']/o[a]['M']-1
   profit={x:c[b][x]/o[a][x]-1 for x in obs if x in c[b] and x in o[a]}
   trade=Counter()
   for u in vol[a:b+1]:trade.update(u)
   corporate={x:trade[x]/n/max(1,obs[x]['v20'])for x in profit}
   meanvol=st.median(corporate.values());strength=ranks(profit)
   sets=defaultdict(list)
   for x in profit:
    if obs[x]['s']:sets[obs[x]['s']].append(x)
   for policy,tickers0 in w['stocks'].items():
    chosen=[x for x in tickers0 if x in profit];base=[x for x in obs if x in profit]
    def excitement(x):return strength[x]<=len(profit)*.2 and profit[x]>max(0,bench)and corporate[x]>=1.25*meanvol
    companies.append(dict(day=d,fill=first,until=last,state=st0,bull=int(st0 in ('bull','heat')),opportunity=int(states[d]['upside']=='True'),span=n,policy=policy,n=len(chosen),unpriced=len(tickers0)-len(chosen),universe_lost=len(obs)-len(profit),excess=avg([profit[x]-bench for x in chosen]),lag=avg([obs[x]['r21']<(metric[obs[x]['s']]['r21'] if obs[x]['s']else 0) for x in chosen]),winners=avg([excitement(x) for x in chosen]),base=avg([excitement(x)for x in base]),wins=avg([profit[x]>bench for x in chosen]),mean=avg([profit[x]for x in chosen])))
   et={k:p[last][1]/p[first][0]-1 for k,p in px.items()}
   turnover={k:sum(p[day][2]for day in dates[a:b+1]) for k,p in px.items()}
   rank=ranks(et);newshare={k:turnover[k]/sum(turnover.values()) for k in funds}
   broad={k:avg([profit[x]>bench for x in sets[k]])for k in funds}
   reader=readerlift(book,d,last)
   contest={}
   for k in funds:
    up=et[k]>bench;lead=rank[k]<=3 and up
    gain=newshare[k]>metric[k]['share'];wide=broad[k]>=.5
    event=lead and gain and wide
    detail=dict(hit=int(event),lead=int(lead),spread=int(wide),inflow=int(gain),attention=int(reader[k]>st.median(reader.values())),views=reader[k],excess=et[k]-bench,positive=int(et[k]>0),share_delta=newshare[k]-metric[k]['share'])
    contest[k]=detail
    rows.append(dict(day=d,span=n,sector=k,prior=metric[k]['prior'],call=int(k in w['sectors']['rotate']),rank=rank[k],ret=et[k],breadth=broad[k],**detail))
   arms={**w['sectors'],'repeat':[k for k in funds if k not in eligible]}
   for policy,calls in arms.items():
    selected=[contest[k]for k in calls]
    picks.append(dict(day=d,year=period(d),fill=first,until=last,span=n,policy=policy,state=st0,bull=int(st0 in ('bull','heat')),opportunity=int(states[d]['upside']=='True'),alert=int(states[d]['alert']=='True'),sectors=' '.join(calls),anyhit=int(any(v['hit']for v in selected)),**{m:avg([x[m]for x in selected])for m in selected[0]}))
 write('rankings',ranksheet);write('forecast',picks);write('scored_sectors',rows);write('scored_stocks',companies)
 out=[]
 for typename,table,cols in [('sector',picks,'hit lead spread inflow attention excess positive anyhit'.split()),('company',companies,'winners base wins lag excess'.split())]:
  for n in (5,21,63):
   for name in sorted({t['policy']for t in table}):
    subset=[t for t in table if t['policy']==name and t['span']==n]
    for group in ('all','bull','rest','opportunity','quiet','y1','y2','heat','defense'):
     a=[r for r in subset if group=='all'or (group=='bull'and r['bull'])or(group=='rest'and not r['bull'])or(group=='quiet'and r['state']=='bull')or(group=='opportunity'and r['opportunity'])or r['state']==group and group in ('heat','defense')or period(r['day'])==group]
     if not a:continue
     out.append(dict(kind=typename,policy=name,span=n,group=group,weeks=len(a),**{k:avg([r[k]for r in a]) if k in cols else ''for k in 'hit lead spread inflow attention excess positive anyhit winners base wins lag'.split()}))
 write('opportunities',out)
 # Weeks overlap. Resample joint calendar blocks before conditioning on regime.
 rng=random.Random(177);report=[]
 for table,m,one,two in [(picks,'hit','rotate','baseline'),(picks,'hit','rotate','momentum'),(picks,'attention','rotate','baseline'),(companies,'winners','previous','base'),(companies,'winners','rotate','base')]:
  a=[t for t in table if t['span']==21 and t['policy']==one];b=[t for t in table if t['span']==21 and t['policy']==two]
  delta=[r[m]-(r['base']if two=='base'else b[j][m])for j,r in enumerate(a)]
  for segment in ('all','bull'):
   vals=[x if segment=='all' or a[j]['bull']else None for j,x in enumerate(delta)]
   n=len(vals);sample=[]
   for _ in range(3000):
    idx=[rng.randrange(n)for _ in range((n+4)//5)]
    batch=[vals[(k+x)%n]for k in idx for x in range(5)][:n]
    sel=[v for v in batch if v!=None]
    if sel:sample.append(avg(sel))
   sample.sort()
   report.append(dict(metric=m,method=one,comparison=two,segment=segment,delta=avg([x for x in vals if x!=None]),p025=sample[74],p975=sample[2924]))
 write('uncertainty',report)
if __name__=='__main__':main()
