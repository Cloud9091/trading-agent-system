"""Stream only known information to the JS scanner. Dates at 23:59:59 ET."""
import csv,json,gzip,datetime as dt,re,collections
from pathlib import Path
from zoneinfo import ZoneInfo
base=Path('../../../../..');br=base/'blind-replay';sim=base/'regime-replay';swing=base/'swing-replay-2y'
ET=ZoneInfo('America/New_York')
def rows(p):return csv.DictReader(open(p))
meta={r['id']:r['symbol']for r in rows(br/'coverage.csv')}
hist=collections.deque(maxlen=64)
spy=1;cl={}
with gzip.open(br/'tape.gz','rt')as tape:
 it=iter(tape)
 for row in open(sim/'orders.jsonl'):
  item=json.loads(row);d=item['day']
  for line in it:
   day,p,_=json.loads(line);assert day<=d
   if p['spy']:
    spy*=p['spy'];rec={'SPY':spy};volume={}
    for x,_,_,_,_,k,v in p['rows']:
     cl[x]=cl.get(x,1)*k;rec[meta[x]]=cl[x];volume[meta[x]]=v
    hist.append((day,rec,volume))
   if day==d:break
  w=item['week']
  if not w:continue
  cut=dt.datetime.fromisoformat(d+'T23:59:59').replace(tzinfo=ET)
  codes={meta[x]:x for x in w['companies']}
  prices={s:{day:r[s] for day,r,_ in hist if s in r} for s in [*codes,'SPY']}
  amounts={s:{day:v[s] for day,_,v in list(hist)[-25:] if s in v} for s in codes}
  industries=collections.defaultdict(list)
  for x,o in w['companies'].items():
   if o['sub']:industries[o['sub']].append(meta[x])
   pr=list(prices[meta[x]].values())
   assert len(pr)==64 and abs(pr[-1]/pr[-22]-1-o['r21'])<1e-7
  print(json.dumps(dict(day=d,market=item['market'],cut=cut.astimezone(dt.timezone.utc).isoformat(),amounts=amounts,prices=prices,codes=codes,industries={k:v for k,v in industries.items() if len(v)>=4}),separators=(',',':')))
