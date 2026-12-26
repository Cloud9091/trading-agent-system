"""Online state from today's ETF and option closes. No knowledge of events or future dates."""
from common import *
class Watch:
 def __init__(self):
  self.history={s:[]for s in market};self.warm=deque(maxlen=10);self.streak=0;self.defend=False;self.stable=0;self.risk=False;self.was_defense=False
 def step(self,px,v,three):
  h=self.history
  for s,a in px.items():h[s].append(a)
  p=h['SPY'];q=h['QQQ']
  if len(p)<121:return None
  ma=lambda a,n:st.fmean(a[-n:])
  p50=ma(p,50);p100=ma(p,100)
  width=sum(h[s][-1]>ma(h[s],50) for s in ('RSP','QQQ','IWM'))
  breadth=sum(h[s][-1]>ma(h[s],20) for s in ('RSP','QQQ','IWM'))
  primary=p[-1]>p100 and p50>st.fmean(p[-70:-20])
  bull=primary and width>=2
  high=p[-1]/max(p[-63:])-1
  hot=p[-1]/p50>=1.04 or q[-1]/ma(q,50)>=1.06
  self.warm.append(hot)
  hollow=high>-.03 and (breadth<=1 or (ret(h['RSP'],21)-ret(p,21)<-.025 and ret(h['IWM'],21)-ret(p,21)<-.03))
  vol=v>=25 or (v>three and v>=18)
  rel=ret(h['HYG'],10)-ret(h['IEF'],10)
  credit=rel<=-.015
  bonds=ret(h['TLT'],10)<-.035
  roll=ret(p,5)<=-.02 or ret(q,5)<=-.035
  cracks=sum([breadth<=1,vol,credit,bonds,roll,p[-1]<ma(p,20)])
  tired=any(self.warm)and (hollow or cracks>=2)
  warn=tired or (hollow and cracks>=2)or (p[-1]<p50 and width<=1)or (vol and cracks>=2)or cracks>=3
  crisis=(p[-1]<p50 and width<=1 and (vol or credit or high<=-.05))or (ret(p,1)<=-.03 and breadth<=1)or(p[-1]<p100 and high<=-.08)
  self.streak=self.streak+1 if p[-1]>ma(p,20)and breadth>=2 and not vol and not credit else 0
  self.stable=self.stable+1 if bull and not warn and p[-1]>p50 and breadth>=2 else 0
  if crisis:self.defend=self.risk=self.was_defense=True
  elif self.defend and self.streak>=3:self.defend=False
  if warn:self.risk=True
  if self.stable>=3:self.risk=self.was_defense=False
  if self.defend:state='defense'
  elif warn:state='fragile'
  elif self.risk and self.was_defense:state='recover'
  elif self.risk and self.stable<3 and not bull:state='mixed'
  elif bull and hot:state='heat'
  elif bull:state='bull'
  else:state='mixed'
  size=dict(defense=.2,fragile=.55,recover=.70,mixed=.85,heat=1.,bull=1.)[state]
  return dict(state=state,size=size,primary=primary,bull=bull,hot=hot,tired=tired,hollow=hollow,width=width,above20=breadth,credit=credit,bonds=bonds,rel=rel,vol=vol,vix=v,vix3=three,cracks=cracks,high=high,shock=crisis,alert=state in ('fragile','defense'),warn=warn,rolling=roll,trend=1. if p[-1]>p50 else .2,spy=ret(p,1),ma50gap=p[-1]/p50-1)
def feed():
 quoteset={x:quotes(x)for x in market};v=cboe('VIX');t=cboe('VIX3M')
 for d in sorted(quoteset['SPY']):
  if d<'2009-01':continue
  yield d,{k:z[d][1]for k,z in quoteset.items()},v[d],t.get(d,999.)
def run(until=end):
 a=Watch();chain=b''
 for d,p,v,t in feed():
  if d>until:break
  r=a.step(p,v,t)
  if d<'2010':continue
  assert t<999
  chain=hashlib.sha256(chain+enc([d,p,v,t,r]).encode()).digest()
  yield dict(day=d,**r,trace=chain.hex())
if __name__=='__main__':
 with open('states.jsonl','w')as f:
  for row in run():print(enc(row),file=f,flush=True)
 write('states',load_json('states'))
