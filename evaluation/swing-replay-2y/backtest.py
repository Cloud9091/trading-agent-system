from features import *
from collections import Counter
import random,hashlib
labels={'momentum':'63일 강세','confirm':'사건 후 강세 확인','early':'같은 분야 후발주','pull':'상승 후 눌림','spread':'인접 분야 선제','profit':'선제 + 흑자 필수','defense':'선제 + 위험 대응','mixed':'순환·성장 각 절반','noevent':'가격만으로 후발주','random':'무작위','equal':'종목군 동일가중','SPY':'SPY','QQQ':'QQQ','IWM':'IWM'}
arms=list(labels)[:9]
def calc(f,mode):
 r=f['d'];peer=f['peer'];d=f['dd'];p=f['pos'];event=f['event']
 # Scores only rank, without forecasting dollar returns.
 if mode=='momentum':return r[63]
 if mode=='random':return 0
 if mode=='confirm':
  if f['direct']<.25 or r[5]<=0 or r[20]<=0:return
  return 1.1*f['direct']+.45*p+.55*clip(r[20]/.20)+.3*clip(r[5]/.08)+.10*clip(f['volume']-1)-f['neg']
 if mode=='pull':
  if event<.25 or r[63]<=.03 or not -.30<d<-.04:return
  return .8*event+.60*clip(r[63]/.35)+.5*clip(-d/.2)+.35*clip(r[3]/.06)-f['neg']
 if mode=='growth':
  if event<.25 or r[63]<=0:return
  return event+.60*clip(r[63]/.3)+.3*clip(r[21]/.2)+.2*p-f['neg']
 if mode=='profit' and f['profit']!='profit':return
 a=f['direct'] if mode=='early' else event
 driver=peer if mode=='early' else f['neighbor']
 if mode=='noevent':a=0
 elif a<.25:return
 gap=driver-r[10]
 if driver<.02 or gap<.02 or r[10]<-.2:return
 return a+.6*clip(driver/.13)+.7*clip(gap/.18)+.25*clip(r[3]/.07)+.20*p*(mode!='noevent')-(mode!='noevent')*f['neg']
def metrics(nav,exps,turn,fees,n,forced):
 peak=nav[0];dd=0;rr=[]
 for prev,now in zip(nav,nav[1:]):
  rr.append(now/prev-1);peak=max(peak,now);dd=min(dd,now/peak-1)
 return dict(net=100*(nav[-1]-1),mdd=100*dd,sharpe=st.mean(rr)/st.stdev(rr)*math.sqrt(252) if len(rr)>1 and st.stdev(rr)>0 else 0,exposure=100*avg(exps),entries=n,turnover=turn,cost=100*fees,risk_exits=forced)
def benchmark(mode,lo,hi,fee=.002,pool=None):
 ss=[mode]if mode in ('SPY','QQQ','IWM')else sorted(pool or stocks)
 curve=[1]+[avg([px[s][t]/px[s][lo] for s in ss])/(1+fee) for t in range(lo,hi+1)]
 fee2=curve[-1]*fee;curve[-1]-=fee2
 return metrics(curve,[1],1/(1+fee)+curve[-1]/(1-fee),fee/(1+fee)+fee2,len(ss),0),curve[1:],[],[]
def run(mode,lo,hi,fee=.002,delay=0,pool=None,seed=543,phase=0,trace=False,forcedrisk=None,life=None):
 if mode in ('equal','SPY','QQQ','IWM'):return benchmark(mode,lo,hi,fee,pool)
 rng=random.Random(seed)
 eligible=sorted(pool or stocks);hold={};cash=1;turn=cost=0;curve=[1];expo=[];trades=[];signals=[];block=-1;safe=0
 exits=0;num=0
 defensive=mode in ('defense','mixed') if forcedrisk==None else forcedrisk
 for t in range(lo,hi+1):
  i=t-delay;j=i-1;feat,crisis,breadth,d10=F[i]
  if defensive and crisis:block=i+5;safe=0
  elif defensive and block>=0:
   safe=safe+1 if ret('SPY',j,1)>0 or (ret('SPY',j,1)>-.005 and breadth<.5) else 0
   if i>=block and safe>=2 and ret('SPY',j,5)>0:block=-1
  tosell={};plan=[]
  reb=(t-lo-phase)%5==0 and t>=lo+phase
  slots=[('spread',5),('growth',5)] if mode=='mixed' else [('spread' if mode=='defense' else mode,10)]
  for s,h in hold.items():
   if t==hi:tosell[s]='end';continue
   if j>=h['open']:h['high']=max(h['high'],px[s][j])
   if defensive:
    if block>=0:tosell[s]='shock'
    elif j>=h['open'] and px[s][j]/h['high']<.82:tosell[s]='trail'
   if t-h['open']>=(life or (252 if h['leg']=='growth' else 63)):tosell.setdefault(s,'time')
  if reb and block<0 and t<hi:
   for leg,slotsize in slots:
    scores={}
    for s in eligible:
     f=feat[s]
     if f['adv']<5000000:continue
     w=calc(f,leg)
     if w!=None:scores[s]=w if leg!='random' else rng.random()
    order=sorted(scores,key=lambda s:(-scores[s],s))
    keep=set(order[:slotsize*2])
    for s,h in hold.items():
     if h['leg']==leg and t-h['open']>=(63 if leg=='growth'else 21)and s not in keep:tosell.setdefault(s,'swap')
    counts=Counter(syms[s] for s in hold if s not in tosell)
    counts.update(syms[s]for s,_,__ in plan)
    n=slotsize-sum(h['leg']==leg and s not in tosell for s,h in hold.items())
    for s in order:
     if n<=0:break
     if s in hold or counts[syms[s]]>=2 or any(s==x[0]for x in plan):continue
     plan.append((s,leg,scores[s]));n-=1;counts[syms[s]]+=1
  # Orders and selection are formed before inspecting the fill close. Fractional notional orders, no borrowing.
  limit=curve[-1]*.1
  for s,why in tosell.items():
   if not vol[s][t]:continue
   h=hold.pop(s);value=h['qty']*px[s][t]
   money=value*(1-fee);cash+=money;turn+=value;cost+=value*fee
   if why in ('shock','trail'):exits+=1
   if trace:
    h.update(exit=t,reason=why,pnl=money-h['debit'],trade_ret=100*(money/h['debit']-1))
    trades.append(h)
  for s,leg,score in plan:
   if not vol[s][t] or len(hold)>=10 or cash<1e-7 or sum(syms[x]==syms[s]for x in hold)>=2:continue
   debit=min(limit,cash);value=debit/(1+fee)
   if debit<.001*curve[-1]:continue
   num+=1;cash-=debit;turn+=value;cost+=value*fee
   h=hold[s]=dict(symbol=s,leg=leg,open=t,high=px[s][t],qty=value/px[s][t],debit=debit,decision=i)
   if trace:
    f=feat[s];desc=f['directdesc']if leg in ('confirm','early')else f['desc'] if leg not in ('noevent','random','momentum')else ''
    h.update(profit=f['profit'],score=score,evidence=desc,prior10=f['d'][10]*100,prior63=f['d'][63]*100,group=syms[s],origin=f['source'] if leg not in ('early','confirm') else f['group'])
  value=sum(h['qty']*px[s][t]for s,h in hold.items());nav=cash+value
  assert min(cash,nav)>=-1e-9 and len(hold)<=10
  expo.append(value/nav);curve.append(nav)
  if trace:signals.append([cal[t],cal[j],nav,cash,value/nav,block>=0,' '.join(sorted(hold))])
 assert not hold
 if trace:assert abs(1+sum(h['pnl']for h in trades)-curve[-1])<1e-7
 return metrics(curve,expo,turn,cost,num,exits),curve[1:],trades,signals
def init():
 global F,L
 F,L,*_=makedata()
def main():
 init()
 runs=[];alltr=[];navs={};positions=[];ans={}
 for part,lo,hi in [('selection',first,cut-1),('check',cut,last),('full',first,last)]:
  for mode in labels:
   z,nav,tr,sig=run(mode,lo,hi,trace=part=='full');ans[part,mode]=z
   runs.append([part,mode,*z.values(),z['net']+z['mdd']])
   if part=='full':
    navs[mode]=nav
    for h in tr:
     t=h['open'];s=h['symbol'];k=h['decision'];g=h['group']
     assert k<=t and (not h['evidence']or h['evidence'][:10]<cal[k])
     if F[k][0][s]['filing']:assert F[k][0][s]['filing']<cal[k]
     horizon=[100*(ret(s,t+n,n)-ret('SPY',t+n,n))if t+n<=last else '' for n in [5,21,63,126,252]]
     status='prior' if g in L[k-1]else 'pending' if k+5>last else 'miss'
     if status=='miss':
      f=next((a for a in range(k,k+5)if g in L[a]),None)
      if f!=None:status='held' if g in L[f+1]else 'temp'
     alltr.append([mode,h['leg'],cal[k-1],cal[t],cal[h['exit']],s,g,h['profit'],h['prior10'],h['prior63'],h['reason'],h['debit'],100*h['pnl'],h['trade_ret'],status,*horizon,h['evidence'],F[k][0][s]['filing']])
    positions.extend([mode,*p] for p in sig)
  score=lambda s:ans[part,s]['net']+ans[part,s]['mdd']
  print(part,'score leader',max(arms,key=score),'total leader',max(arms,key=lambda s:ans[part,s]['net']),flush=True)
 out('results','part arm '+' '.join(z)+' score',runs)
 out('nav','date '+' '.join(navs),zip(cal[first:last+1],*navs.values()))
 out('holdings','arm date signal_close nav cash exposure blocked holdings',positions)
 out('trades','arm leg signal_close entry exit symbol group profit relative10 relative63 reason debit pnl_pp net_pct lead ex5 ex21 ex63 ex126 ex252 evidence income_date',alltr)
 for mode in labels:print(mode,*(round(ans['full',mode][k],2) for k in ('net','mdd','sharpe','entries','exposure')))
if __name__=='__main__':main()
