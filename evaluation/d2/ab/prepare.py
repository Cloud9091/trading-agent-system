import gzip,json,csv,hashlib,collections,math,statistics as st
from pathlib import Path
base=Path('../../../../..')
sim=base/'regime-replay'
blind=base/'blind-replay'
def digest(s):return hashlib.sha256(s.encode()).hexdigest()
meta={r['id']:r for r in csv.DictReader(open(blind/'coverage.csv'))}
def stable(x):return json.dumps(x,ensure_ascii=False,separators=(',',':'),sort_keys=True)
def pct(x):return round(x*100,2)
def avg(a):return st.mean(a)
spy=[1];watch=collections.defaultdict(list);news=collections.deque(maxlen=35);count=0
sample=[]
with open('weekly.jsonl','w') as f,gzip.open(blind/'tape.gz','rt') as tape:
 it=iter(tape)
 for raw in open(sim/'orders.jsonl'):
  item=json.loads(raw);day=item['day']
  for row in it:
   d,p,_=json.loads(row);assert d<=day
   if p['spy']:spy.append(spy[-1]*p['spy'])
   for x,k in p['filings']:watch[x].append((len(spy),k))
   news.append(p['flow'])
   if d==day:break
  w=item['week']
  if not w:continue
  co=w['companies'];bull=item['market'] in ('bull','heat')
  count+=int(bull)
  benchmark={i:spy[-1]/spy[-1-i]-1 for i in [5,21]}
  sub=collections.defaultdict(list)
  for x,r in co.items():
   for k in (r['sub'],r['s']):
    if k:sub[k].append(x)
  def data(x):
   r=co[x];g=next((sub[k]for k in [r['sub'],r['s']] if k and len(sub[k])>=4),[])
   others=[q for q in g if q!=x]
   out={str(n):{'spy':pct(r['r'+str(n)]-benchmark[n]),'group':pct(r['r'+str(n)]-avg([co[q]['r'+str(n)]for q in others])) if others else None}for n in (5,21)}
   return out
  short={'day':d,'market':item['market'],'picks':w['stocks'],'px':{x:data(x) for x in w['stocks']['previous']}}
  print(stable(short),file=f)
  if not bull or count%6!=3:continue
  tags={x:sorted(set(t for stamp,t in watch[x]if len(spy)-stamp<=5))for x in co}
  def top(key,eligible=co,n=5):return sorted(eligible,key=lambda x:(-key(co[x]),x))[:n]
  ids=list(dict.fromkeys(w['stocks']['previous']+top(lambda r:r['r21'])+top(lambda r:r['v5'],[x for x in co if tags[x]],7)+top(lambda r:r['r5'],[x for x,r in co.items()if r['r21']<benchmark[21]],5)+w['stocks']['rotate'][:5]))
  ids.sort(key=lambda x:digest(day+x))
  names={'Q'+chr(65+i//26)+chr(65+i%26):x for i,x in enumerate(ids)}
  rows=[]
  for code,x in names.items():
   r=co[x];z=data(x)
   rows.append([code,meta[x]['industry']or meta[x]['sector']or 'unknown',pct(r['r5']),pct(r['r21']),z['5']['group'],z['21']['group'],round(r['v5'],2),tags[x],r['group']])
  topic=[[sum(k[i] for k in list(news)[-7:]),sum(k[i] for k in list(news)[:-7])/4]for i in range(5)]
  feed={'market5_21':list(map(pct,benchmark.values())),'industry21':{s:pct(y['r21'])for s,y in w['metrics'].items()},'topics':topic,'companies':rows}
  sample.append({'day':d,'aliases':names,'px':{k:data(x)for k,x in names.items()},'feed':stable(feed),'hash':digest(stable(feed))})
Path('sample.json').write_text(stable(sample))
print(len(sample),[s['day']for s in sample],len(spy))

