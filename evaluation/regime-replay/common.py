import csv,json,math,hashlib,gzip,datetime as dt,statistics as st
from pathlib import Path
from collections import defaultdict,Counter,deque
from zoneinfo import ZoneInfo
B=Path('../blind-replay');N=Path('../narrative-replay')
ET=ZoneInfo('America/New_York')
start='2024-12-25';cut='2025-12-24';end='2026-12-24'
market=['SPY','QQQ','RSP','IWM','HYG','IEF','TLT']
funds=dict(zip('XLC XLY XLP XLE XLF XLV XLI XLB XLRE XLK XLU'.split(),['Communication Services','Consumer Discretionary','Consumer Staples','Energy','Financials','Health Care','Industrials','Materials','Real Estate','Information Technology','Utilities']))
tickers={v:k for k,v in funds.items()}
def avg(x):return st.fmean(x)if len(x)else None
def clip(x):return min(1,max(-1,x))
def write(stem,rows):
 rows=list(rows)
 if not rows:return
 with open(stem+'.csv','w')as f:
  w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
def read(file):return list(csv.DictReader(open(str(file)+'.csv')))
def enc(x):return json.dumps(x,ensure_ascii=False,sort_keys=True,separators=(',',':'))
def meta():return {r['id']:r for r in read(B/'coverage')}
def orig():
 with gzip.open(B/'tape.gz','rt')as t,open(B/'orders.jsonl')as v,open(N/'decisions.jsonl')as src:
  for s,row in zip(t,v):
   d,p,x=json.loads(s);day,_,orders=json.loads(row);assert d==day
   note=json.loads(next(src))if p['live']else None
   if note:assert note['day']==d
   yield d,p,x,orders,note
def quotes(s):
 x=json.load(open('raw/'+s+'.json'))['chart']['result'][0];q=x['indicators']['quote'][0];v={}
 for t,o,c,a,z in zip(x['timestamp'],q['open'],q['close'],x['indicators']['adjclose'][0]['adjclose'],q['volume']):
  d=dt.datetime.fromtimestamp(t,ET).date().isoformat()
  if o and c and a and d<=end:v[d]=(o/c*a,a,c*z if z else 0)
 return v
def cboe(k):
 return {dt.datetime.strptime(r['DATE'],'%m/%d/%Y').date().isoformat():float(r['CLOSE']) for r in read('raw/'+k) if r['CLOSE']}
def mdd(values):
 peak=values[0];worst=0
 for x in values:peak=max(x,peak);worst=min(worst,x/peak-1)
 return worst
def ret(p,n):return p[-1]/p[-n-1]-1
def ranks(values):
 return {k:i+1 for i,k in enumerate(sorted(values,key=lambda k:(-values[k],k)))}
def period(d):return 'legacy' if d<start else 'y1' if d<=cut else 'y2'
def load_json(file):return list(map(json.loads,open(file+'.jsonl')))
