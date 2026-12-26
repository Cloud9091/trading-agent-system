"""Daily information set, weekly forecasts. No subsequent outcome fields."""
from common import *
class Rotate:
 def __init__(self):
  self.et={s:[]for s in funds};self.v={s:[]for s in funds}
  self.h={};self.spy=[1.];self.flow=deque(maxlen=35);self.n=0;self.docs=defaultdict(dict)
 def step(self,p,et,ids,weekly):
  self.flow.append(p['flow']);self.n+=int(bool(p['spy']))
  for x,k in p['filings']:self.docs[x][k]=self.n
  if not p['spy']:return
  self.spy.append(self.spy[-1]*p['spy'])
  for s,(price,vol)in et.items():self.et[s].append(price);self.v[s].append(vol)
  now={};by=defaultdict(list)
  for x,sec,ind,ch,route,k,v in p['rows']:
   prev,z,m=self.h.get(x,(-1,[],[]))
   if prev!=self.n-1:z=[];m=[]
   z.append((z[-1]if z else 1)*k);m.append(v);self.h[x]=(self.n,z,m)
   if not weekly or len(z)<64 or avg(m[-21:-1])<5e6:continue
   s=ids.get(x)
   now[x]=dict(s=s or '',sub=ind,chip=ch,group=route,r5=ret(z,5),r21=ret(z,21),v20=avg(m[-20:]),v5=avg(m[-5:])/max(1,avg(m[-25:-5])),above=z[-1]>avg(z[-20:]))
   if s:by[s].append(x)
  if not weekly:return
  sizes={k:len(v)for k,v in by.items()};assert set(by)==set(funds)
  flow=list(self.flow);press=[clip((sum(z[i] for z in flow[-7:])-sum(z[i]for z in flow[:-7])/4)/4)for i in range(len(flow[0]))]
  r21={s:ret(z,21)for s,z in self.et.items()};r5={s:ret(z,5)for s,z in self.et.items()}
  current=ranks(r21);non=[s for s in funds if current[s]>2]
  breadth={s:avg([now[x]['r5']>ret(self.spy,5) for x in xs])for s,xs in by.items()}
  trade={s:st.median(now[x]['v5']for x in xs) for s,xs in by.items()}
  topic={s:avg([max([press[i]for i in now[x]['group']]or[0])for x in xs])for s,xs in by.items()}
  lag={s:avg([now[x]['r21']<r21[s]and now[x]['r5']>0 for x in xs])for s,xs in by.items()}
  reversal={s:r5[s]-(r21[s]-r5[s])/3.2 for s in by}
  def relative(z):
   return {s:(sum(z[t]<z[s]for t in funds)-sum(z[t]>z[s]for t in funds))/10 for s in funds}
  factors=[relative(z)for z in (trade,breadth,reversal,lag,topic)]
  predictions={}
  for key,weights in {'rotate':[3,2,2,1,1],'noTopic':[3,2,2,1,0],'noTrade':[0,2,2,1,1],'participation':[1,1,0,0,0]}.items():
   predictions[key]={s:sum(a*f[s]for a,f in zip(weights,factors))for s in non}
  predictions.update(momentum=r21,reversal={s:-v for s,v in r21.items()},legacy=Counter(now[x]['s']for x in weekly['story']))
  selected={k:sorted(non,key=lambda s:(-vals.get(s,0),current[s],s))[:2]for k,vals in predictions.items()}
  selected['baseline']=non
  lift={}
  for x,z in now.items():
   s=z['s'];a=r21[s]if s else ret(self.spy,21);b=r5[s]if s else ret(self.spy,5)
   early=1-min(2,abs(a-z['r21']-.06)/.1)
   event=any(t in ['earnings','agreement','report','acquisition']and self.n-age<=5 for t,age in self.docs[x].items())
   lift[x]=early+.8*clip((z['r5']-b)/.06)+.6*clip(z['v5']-1)+.3*event
  fresh=[]
  for s in selected['rotate']:
   count=Counter();acc=[]
   for x in sorted(by[s],key=lambda x:(-lift[x],x)):
    g=now[x]['sub']or x
    if count[g]>=2:continue
    acc.append(x);count[g]+=1
    if len(acc)==5:break
   fresh.extend(acc)
  base={s:sum(self.v[s][-20:])for s in funds}
  info={s:dict(prior=current[s],count=sizes[s],r21=r21[s],r5=r5[s],activity=trade[s],breadth=breadth[s],late=lag[s],news=topic[s],score=predictions['rotate'].get(s),share=base[s]/sum(base.values()))for s in funds}
  return dict(sectors=selected,metrics=info,companies=now,stocks=dict(previous=weekly['story'],momentum=weekly['strong'],random=weekly['random'],rotate=fresh))
def run(until=end):
 states={z['day']:z for z in load_json('states')}
 ids={x:tickers.get(r['sector'])for x,r in meta().items()}
 et={k:quotes(k)for k in funds};model=Rotate();trace=b'';state=None
 for d,p,x,v,note in orig():
  if d>until:break
  if p['spy']:state=states[d]
  obs=model.step(p,{s:(z[d][1],z[d][2])for s,z in et.items()}if p['spy']else {},ids,v.get('picks'))
  if not p['live']:continue
  assert p['spy']is None or abs(p['spy']-1-state['spy'])<.0001
  if obs:assert set(obs['companies'])==set(v['eligible'])
  line=dict(day=d,bar=bool(p['spy']),market=state['state'],target=state['size'],event=note['state']['blend'],week=obs)
  trace=hashlib.sha256(trace+enc(line).encode()).digest();line['chain']=trace.hex()
  yield line
if __name__=='__main__':
 with open('orders.jsonl','w')as f:
  for r in run():print(enc(r),file=f,flush=True)
