"""Evaluate earlier filing interpretations. No scores are updated from forward prices."""
from build import *
import statistics as st
def main():
 meta={r['symbol']:r['id']for r in read('../blind-replay/coverage')}
 today='2025-01-13'
 previous=next(v for d,_,v in map(json.loads,open(P/'orders.jsonl'))if d==today)
 pool={r['symbol']for r in csv.DictReader(open(P.parent/'swing-replay-2y/sec.csv'))if r['date']==today and '2.02'in r['items']and meta.get(r['symbol'])in previous['eligible']}
 picked={k for k,x in meta.items()if x in previous['picks']['story']}
 labels={r['symbol']:r for r in csv.DictReader(open('review13.tsv'),delimiter='\t')}
 assert pool==set(labels)==set(json.load(open('filings.json')))and len(pool)==15 and len(picked)==10
 priority={s for s,r in labels.items()if r['growth']==r['second']=='1'}
 groups={'priority':priority,'withoutTEM':priority-{'TEM'},'strict':priority-{'GERN','PGNY'},'others':pool-priority,'all':pool,'old':picked,'market':{'SPY'}}
 res={s:dict(decision=today,priority=int(s in priority),old=int(s in picked),**labels.get(s,dict(symbol=s,growth='',second='',reading='',source='')))for s in sorted(pool|picked|{'SPY'})}
 val={s:1. for s in res}
 i=0
 for line in gzip.open(P/'tape.gz','rt'):
  d,p,t=json.loads(line)
  if d<=today or not t:continue
  i+=1
  for s,r in res.items():
   k,b=t['M' if s=='SPY'else meta[s]]
   if i==1:r['fill']=d
   val[s]*=k/b if i==1 else k
   if i in (5,21,63):r['r'+str(i)]=val[s]-1;r['until'+str(i)]=d
  if i==63:break
 save('filing_outcomes',list(res.values()))
 table=[]
 for g,syms in groups.items():
  row=dict(group=g,size=len(syms),symbols=' '.join(sorted(syms)))
  for n in (5,21,63):
   v=[res[x]['r'+str(n)]for x in sorted(syms)]
   row['r'+str(n)]=st.fmean(v);row['nwin'+str(n)]=sum(r>res['SPY']['r'+str(n)] for r in v)
  table.append(row)
 save('filing_baskets',table)
if __name__=='__main__':main()
