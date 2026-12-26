from broker import *
import random
def avg(a):return st.fmean(a) if a else None
def arrays():
 dates=[];records=[];opens=[];closes=[];last={}
 for d,v,u,t in stream():
  if 'chips' not in v:continue
  dates.append(d);records.append(v)
  opens.append({x:b*last.get(x,1) for x,(k,b)in t.items()})
  close={x:k*last.get(x,1) for x,(k,b)in t.items()}
  closes.append(close);last.update(close)
 return dates,records,opens,closes
def run():
 ds,vs,op,cl=arrays();prior=defaultdict(set);output=[];weekly=[];age={};sessions=[]
 for i,v in enumerate(vs):
  if 'picks'not in v:continue
  sessions.append(dict(day=ds[i],size=len(v['eligible']),**{k:' '.join(map(name,l)) for k,l in v['picks'].items()}))
  for k,items in v['picks'].items():
   for x in items:
    if x in prior[k]:continue
    p=v['scores'][x];a=p['features'];other=meta[x]
    row=dict(strategy=k,decision=ds[i],fill=ds[i+1]if i+1<len(ds)else '',symbol=name(x),size=other['class'],industry=other['industry'],r5=a[0],peer5=a[1],r21=a[2],peer21=a[3],r63=a[4],volume=a[5],recent_tags=' '.join(a[6]),topic=a[7],score=p[k],block=i//25)
    if i+1<len(ds):
     b=op[i+1]
     for n in [5,21,63,126,252]:
      if i+n>=len(ds) or x not in b or x not in cl[i+n]:continue
      end=cl[i+n];raw=end[x]/b[x]-1;market=end['M']/b['M']-1
      peers=[end[y]/b[y]-1 for y,g in v['eligible'].items()if g==p['peer']and g!='all'and y!=x and y in b and y in end]
      row['raw'+str(n)]=raw;row['ex'+str(n)]=raw-market
      if peers:row['rel'+str(n)]=raw-avg(peers)
      if n==21:
       row['worst']=min(cl[j][x]/b[x]-1 for j in range(i+1,i+22)if x in cl[j])
       row['best']=max(cl[j][x]/b[x]-1 for j in range(i+1,i+22)if x in cl[j])
       row['finish']=ds[i+21]
    output.append(row)
   prior[k]=set(items)
 save('weekly',sessions)
 fields=dict.fromkeys(dict.fromkeys(f for r in output for f in r))
 save('entries',[{**fields,**r}for r in output])
 tab=[]
 for k in list(prior)+['story_lag','story_outside','story_signal','story_sec','story_offroute']:
  sample=[r for r in output if r['strategy']==k.split('_')[0]]
  if k=='story_lag':sample=[r for r in sample if r['r21']<r['peer21']]
  if k=='story_outside':sample=[r for r in sample if r['size']not in ('large','new')]
  if k=='story_signal':sample=[r for r in sample if r['topic']>0]
  if k=='story_sec':sample=[r for r in sample if r['recent_tags']]
  if k=='story_offroute':sample=[r for r in sample if r['topic']<=0]
  for n in [5,21,63,126,252]:
   nm=str(n);a=[r for r in sample if 'ex'+nm in r];e=[r['ex'+nm]for r in a];rel=[r['rel'+nm]for r in a if 'rel'+nm in r]
   if not a:continue
   y=[avg([r['ex'+nm]for r in a if (r['decision']<='2025-12-24')==b])for b in (True,False)]
   tab.append(dict(mode=k,N=n,n=len(a),unique=len(set(r['symbol']for r in a)),mean=avg([r['raw'+nm] for r in a]),excess=avg(e),mid=st.median(e),beats=avg([r>0 for r in e]),matched=len(rel),peer=avg(rel),beats_peer=avg([r>0 for r in rel]),Y1=y[0],Y2=y[1]))
 save('ability',tab)
 # Resample 5-week blocks together. Rolling 21-day cohorts overlap, never treat individual names as independent.
 groups=defaultdict(list);rng=random.Random(20241224)
 for r in output:
  if r['strategy']=='story'and 'ex21'in r:groups[r['decision']].append(r['ex21'])
 vals=[avg(v)for v in groups.values()];sims=[]
 for _ in range(3000):
  picks=[]
  while len(picks)<len(vals):
   s=rng.randrange(len(vals));picks.extend([vals[(s+j)%len(vals)]for j in range(5)])
  sims.append(avg(picks[:len(vals)]))
 sims.sort()
 print('cohort 21d',len(vals),avg(vals),sims[74],sims[2924])
 print('sample',len(set().union(*(v.get('eligible',{}).keys()for v in vs))),len(output))
 if __name__=='__main__':print(*[r for r in tab if r['mode']=='story'and r['N']==21])
if __name__=='__main__':run()
