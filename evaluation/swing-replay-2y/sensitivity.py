import backtest as b
from features import *
import statistics as st
b.init()
# Never change b.F during the original comparison. Controlled additional experiments below.
pristine=b.F
base=b.calc
def variant(f,mode):
 if mode=='pull_px':
  r=f['d'];d=f['dd']
  if r[63]<=.03 or not -.30<d<-.04:return
  return .60*clip(r[63]/.35)+.5*clip(-d/.2)+.35*clip(r[3]/.06)
 if mode=='early_px':
  r=f['d'];driver=f['peer'];gap=driver-r[10]
  if driver<.02 or gap<.02 or r[10]<-.2:return
  return .6*clip(driver/.13)+.7*clip(gap/.18)+.25*clip(r[3]/.07)
 if mode in ['pull_prof','early_prof']:
  if f['profit']!='profit':return
  return base(f,mode[:-5])
 if mode=='known':
  if f['profit'] not in ('loss','profit'):return
  return base(f,'spread')
 if mode=='pull_loss':
  if f['profit']!='loss':return
  return base(f,'pull')
 return base(f,mode)
b.calc=variant
allrows=[]
def test(tag,mode,part='full',phases=range(5),**kw):
 lo,hi={'full':(first,last),'y1':(first,cut-1),'y2':(cut,last),'capsec':(first,cal.index('2026-12-02')),'summer':(bisect.bisect_left(cal,'2026-06-01'),last)}[part]
 curves=[];stats=[]
 for phase in phases:
  z,curve,*_=b.run(mode,lo,hi,phase=phase,**kw)
  allrows.append([tag,part,mode,phase,*z.values()])
  curves.append(curve);stats.append(z)
 if len(curves)>1:
  m=[avg(c)for c in zip(*curves)]
  z=b.metrics([1]+m,[avg([x['exposure']for x in stats])/100],avg([x['turnover']for x in stats]),avg([x['cost']for x in stats])/100,avg([x['entries']for x in stats]),avg([x['risk_exits']for x in stats]))
  allrows.append([tag,part,mode,'blend',*z.values()])
def save():
 out('stress','scenario part mode phase net mdd sharpe exposure entries turnover cost risk_exits',allrows)
modes=b.arms+['pull_px','early_px','early_prof','pull_prof','known','pull_loss']
for part in ('full','y1','y2'):
 for arm in modes:test('base',arm,part)
 for arm in ['pull','early','momentum','confirm']:test('risk',arm,part,forcedrisk=True)
save()
print('base',len(allrows),flush=True)
def subset(t):return list(csv.DictReader(open(t+'.csv',encoding='utf-8-sig')))
major=co.defaultdict(co.Counter)
for r in subset('trades'):major[r['arm']][r['symbol']]+=float(r['pnl_pp'])
comps=set([r for r in read('raw/sp500') if r['date']<START][-1]['tickers'].split(','))
print('index overlap',len(comps.intersection(stocks)),flush=True)
for arm in b.arms:
 for tag,kw in [('fee50',{'fee':.005}),('daylate',{'delay':1}),('no_top3',{'pool':[s for s in stocks if s not in dict(major[arm].most_common(3))]}),('preSP',{'pool':[s for s in stocks if s in comps]})]:
  test(tag,arm,**kw)
 test('before_gap',arm,'capsec')
for arm in ['pull','early','spread','momentum']:
 for life in [5,10,21,42,126]:test('life'+str(life),arm,life=life)
save()
print('sensitivity',len(allrows),flush=True)
for n in range(100):
 for part in ('full','y2'):test('seed'+str(n),'random',part,phases=[n%5],seed=1000+n)
save()
print('random',len(allrows),flush=True)
# Defer each stock's filing/press intensity by 20 sessions. Retain current prices, no future data.
def deferred():
 altered={}
 for i,(z,*x)in pristine.items():
  new={}
  for s,cur in z.items():
   old=pristine[max(min(pristine),i-20)][0][s]
   new[s]={**cur,**{p:old[p]for p in ('pos','neg','event','direct')}}
  altered[i]=(new,*x)
 return altered
b.F=deferred()
for mode in ['pull','early','spread','confirm','profit']:
 for part in ['full','y2']:test('stale20',mode,part)
b.F=pristine
save()
print('done',len(allrows),flush=True)
