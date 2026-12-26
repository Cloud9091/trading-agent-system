"""Supplemental matched diagnostics, never fed back to forecasts."""
import csv,random,json,statistics as st,math,collections
def read(p):return list(csv.DictReader(open(p+'.csv')))
rows=read('picks');weeks=read('weeks')
def flags(arm):return {r['day']:r for r in weeks if r['arm']==arm and r['n']=='21'}
def sel(arm):return [r for r in rows if r['n']=='21'and r['arm']==arm and int(r['bull'])]
def contrast(left,right,stat,L=5):
 old,new=flags(left),flags(right);dates=sorted(old.keys()&new.keys())
 x=[float(new[d][stat])-float(old[d][stat])if int(old[d]['bull']) else None for d in dates]
 v=[z for z in x if z!=None];rng=random.Random(197);dist=[];n=len(x)
 for _ in range(10000):
  starts=[rng.randrange(n) for i in range(0,n,L)]
  z=[x[(i+j)%n]for i in starts for j in range(L)][:n]
  use=[a for a in z if a!=None]
  if use:dist.append(sum(use)/len(use))
 dist.sort()
 return dict(old=left,new=right,stat=stat,n=len(v),up=sum(q>0 for q in v),down=sum(q<0 for q in v),diff=st.mean(v),lo=dist[int(.025*len(dist))],hi=dist[int(.975*len(dist))])
out={}
out['contrasts']=[contrast(left,right,stat)for left,right in [('previous','D2price'),('previous','theme-follower3'),('previous','industry-follower3'),('previous7','industry-follower7'),('previous7','theme-follower7')]for stat in ('success','net','ran')]
a=flags('previous');b=flags('D2price')
out['set_change']=sum(set(r['symbols'].split())!=set(b[d]['symbols'].split())for d,r in a.items()if r['bull']=='1')
out['added']=sum(len(set(b[d]['symbols'].split())-set(r['symbols'].split()))for d,r in a.items()if r['bull']=='1')
out['winners_changed']=sum(set(r['winners'].split())!=set(b[d]['winners'].split())for d,r in a.items()if r['bull']=='1')
out['sample']=[]
for d,r in flags('pool').items():
 m=len(r['winners'].split());size=int(r['selected']);z={'day':d,'total':size,'winners':r['winners'],'size':m}
 for k in ['G13','D2raw','D2']:
  z[k]=flags(k)[d]['symbols']
 for k in ['G13','D2raw','D2']:
  q=len(z[k].split());z['p0'+k]=math.comb(size-m,q)/math.comb(size,q)
 out['sample'].append(z)
out['random_no_hit']={k:math.prod(z['p0'+k]for z in out['sample'])for k in ['G13','D2raw','D2']}
out['breakdown']={}
for k in ('previous','D2price','previous7','theme-follower7','industry-follower7','theme-follower3','industry-follower3','rss3'):
 r=sel(k)
 out['breakdown'][k]=dict(hits=[sum(int(x['success']) for x in flags(k).values()if x['year']==yr and x['bull']=='1') for yr in ['y1','y2']],distinct_wins=len({x['symbol'] for x in r if x['freshwin']=='1'}),minor=sum(x['kind']in ('mid','small')for x in r),minor_wins=sum(int(x['freshwin'])for x in r if x['kind']in('mid','small')))
json.dump(out,open('effects.json','w'),ensure_ascii=False,indent=2)
print(out['set_change'],out['added'],out['winners_changed'],out['random_no_hit'])
print(out['breakdown'])
for r in out['contrasts']:
 if r['stat']=='success'or r['new']=='D2price':print(r)
