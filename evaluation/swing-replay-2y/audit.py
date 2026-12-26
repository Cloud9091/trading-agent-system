import backtest as b,check as c
from features import *
def score(curves):
 nav=[avg(x)for x in zip(*curves)]
 z=b.metrics([1]+nav,[0],0,0,0,0)
 return z['net'],z['mdd'],z['sharpe']
def verify():
 b.init()
 # Recompute past daily decisions after dropping all newer facts and releases and perturbing later quotes.
 import features as f
 ge=f.setupinfo;orig=f.px;oraw=f.rawclose;ovol=f.vol;odv=f.dvol
 for t in [first+50,cut+7,last-60]:
  f.setupinfo=lambda:tuple(co.defaultdict(list,{i:rows for i,rows in z.items()if i<=t})for z in ge())
  def scramble(px):return {s:v[:t]+[x*1.4 for x in v[t:]]for s,v in px.items()}
  f.px=scramble(orig);f.rawclose=scramble(oraw);f.vol=scramble(ovol);f.dvol=scramble(odv)
  dd,*_=f.makedata()
  assert all(dd[i]==b.F[i] for i in range(first,t+1))
  print('prefix stable through',cal[t])
 f.setupinfo=ge;f.px=orig;f.vol=ovol;f.rawclose=oraw;f.dvol=odv
 # Independent trade-to-NAV check from recorded fractional trade notionals.
 tr=c.read('trades');curves=c.read('nav')
 for m in b.arms:
  tt=[z for z in tr if z['arm']==m];value=1.
  p=co.Counter()
  for z in tt:
   s=z['symbol'];i=cal.index(z['entry']);j=cal.index(z['exit']);v=float(z['debit'])
   delta=v*(px[s][j]/px[s][i]*(.998/1.002)-1)
   assert abs(delta-float(z['pnl_pp'])/100)<1e-8
   for n in range(i,j+1):
    p[n]+=v*(px[s][n]/px[s][i]*((.998 if n==j else 1)/1.002)-1)
   p['closed',j]+=delta
  for i,row in enumerate(curves,first):
   assert abs(value+p[i]-float(row[m]))<1e-7, (m,cal[i])
   value+=p['closed',i]
  print(m,'NAV check',len(tt),round(value-1,6))
def analyze():
 # Auxiliary experiments: compare designs without optimizing allocations or stops.
 compare=[];cohorts=[];pnl=[];profiles=[];blends={}
 for part,lo,hi in [('full',first,last),('y1',first,cut-1),('y2',cut,last)]:
  for arm in b.arms+['random']:
   cl=[];aa=[];contrib=co.Counter()
   for k in range(5):
    z,cc,tt,sig=b.run(arm,lo,hi,trace=True,phase=k);cl.append(cc)
    aa+=tt
    for h in tt:contrib[h['symbol']]+=h['pnl']*20
   blends[part,arm]=[avg(u)for u in zip(*cl)]
   for subgroup in ['profit','loss','unknown','all']:
    seq=[h for h in aa if subgroup=='all'or h['profit']==subgroup]
    if not seq:continue
    n=len(seq);d=sum(h['debit'] for h in seq);pl=sum(h['pnl']for h in seq)
    pnl.append([part,arm,subgroup,n,d/5,pl*20,pl/d*100,100*sum(x['pnl']>0 for x in seq)/n,st.median(x['exit']-x['open']for x in seq)])
   for s,con in contrib.most_common():profiles.append([part,arm,s,con])
   # Collapse repeated choices for the same topic within a 5-session window.
   used={};u=[]
   for h in sorted(aa,key=lambda z:z['open']):
    i=h['open'];g=syms[h['symbol']]
    if i-used.get(g,-500)<5:continue
    used[g]=i
    if g in b.L[i-1] or i+5>hi:continue
    s=next((t for t in range(i,i+5)if g in b.L[t]),None)
    u.append((g,i,'miss' if s is None else 'held' if g in b.L[s+1]else 'temp'))
   ratios=co.Counter(r[-1]for r in u)
   # Entry records, not independent observations. Compare on the same maturity for each endpoint.
   for n in [5,21,63,126,252]:
    ex=[100*(ret(h['symbol'],h['open']+n,n)-ret('SPY',h['open']+n,n))for h in aa if h['open']+n<=hi]
    if ex:cohorts.append([part,arm,n,len(ex),avg(ex),st.median(ex),100*sum(x>0 for x in ex)/len(ex),len(u),ratios['held'],ratios['temp']])
  for name,keys in [('half',['early','profit']),('thirds',['early','profit','pull']),('open',['early','spread'])]:
   compare.append([part,name,*score([blends[part,x]for x in keys])])
 out('phase_nav','date '+' '.join(b.arms+['random']),zip(cal[first:last+1],*[blends['full',a]for a in b.arms+['random']]))
 out('profiles','part mode symbol contribution',profiles)
 out('cohort','part mode horizon n avg median beat sectors first_held first_temp',cohorts)
 out('breakdown','part mode subgroup entries capital contribution return_on_traded win median_days',pnl)
 out('posthoc','part trial net mdd sharpe',compare)
 # Does 20-session lag or a different sector impulse make the same choices effective? 
 F=b.F;shadow=[]
 for seed in range(30):
  import random
  rnd=random.Random(300+seed);shuffled={}
  for i,(ff,*info)in F.items():
   order=list(stocks);rnd.shuffle(order)
   shuffled[i]=({s:dict(ff[s],**{k:ff[j][k]for k in ['event','pos','neg','direct']})for s,j in zip(stocks,order)},*info)
  b.F=shuffled
  for arm in ('early','spread','profit','pull'):
   z,*_=b.run(arm,first,last,phase=seed%5)
   shadow.append([seed,arm,seed%5,z['net'],z['mdd']])
  b.F=F;del shuffled
 out('shuffle','seed mode phase net mdd',shadow)
if __name__=='__main__':verify();analyze()
