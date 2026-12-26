"""Stream only known information to the JS scanner. Dates at 23:59:59 ET."""
import csv,json,gzip,datetime as dt,re,collections
from pathlib import Path
from zoneinfo import ZoneInfo
base=Path('../../../../..');br=base/'blind-replay';sim=base/'regime-replay';swing=base/'swing-replay-2y'
ET=ZoneInfo('America/New_York')
def rows(p):return csv.DictReader(open(p))
meta={r['id']:r['symbol']for r in rows(br/'coverage.csv')}
names={r['Symbol'].replace('.','-'):r['Security']for r in rows(br/'data/large.csv')}
for p in ('extra','other'):names.update({r['symbol']:r['name']for r in rows(br/(p+'.csv'))})
keys=collections.defaultdict(set)
for s,name in names.items():
 stem=re.sub(r'[, .]*(?:Inc\.?|Corp\.?|Corporation|plc|Ltd\.?|Holdings|Group|Company|Co\.?|Class [ABC])\s*$','',name,flags=re.I).strip(' ,.')
 if len(stem)>=5:keys[stem.lower()].add(s)
pattern=re.compile(r'(?<!\w)('+'|'.join(map(re.escape,sorted(keys,key=len,reverse=True)))+r')(?!\w)',re.I)
def symbols(title):
 out={s for s in re.findall(r'(?:\$|NASDAQ:\s*|NYSE:\s*|\()([A-Z]{2,5})\b',title)if s in names}
 for m in pattern.findall(title):
  if len(keys[m.lower()])==1:out.update(keys[m.lower()])
 return sorted(out)
news=[]
for r in rows(swing/'news.csv'):
 if not re.search(r'award|launch|order|approv|rollout|contract|capacity|agreement|expand|deliver|adopt|clearance|breakthrough|turnaround|commercial',r['title'],re.I):continue
 syms=symbols(r['title'].rsplit(' - ',1)[0])
 if not syms:continue
 a,b=[dt.datetime.fromisoformat(r[k])for k in ('pub','collected')]
 assert a<=b
 news.append((b,a,r['title'],syms,r['ref']))
news.sort()
spy=1;cl={};hist=collections.deque(maxlen=64)
with gzip.open(br/'tape.gz','rt')as tape:
 it=iter(tape)
 for row in open(sim/'orders.jsonl'):
  item=json.loads(row);d=item['day']
  for line in it:
   day,p,_=json.loads(line);assert day<=d
   if p['spy']:
    spy*=p['spy'];rec={'SPY':spy}
    for x,_,_,_,_,k,_ in p['rows']:
     cl[x]=cl.get(x,1)*k;rec[meta[x]]=cl[x]
    hist.append((day,rec))
   if day==d:break
  w=item['week']
  if not w:continue
  cut=dt.datetime.fromisoformat(d+'T23:59:59').replace(tzinfo=ET)
  codes={meta[x]:x for x in w['companies']}
  prices={s:{day:r[s] for day,r in hist if s in r} for s in [*codes,'SPY']}
  industries=collections.defaultdict(list)
  for x,o in w['companies'].items():
   if o['sub']:industries[o['sub']].append(meta[x])
   pr=list(prices[meta[x]].values())
   assert len(pr)==64 and abs(pr[-1]/pr[-22]-1-o['r21'])<1e-7
  articles=[]
  for b,a,title,syms,ref in news:
   if b>cut:break
   if cut-a>dt.timedelta(days=7):continue
   tagged=[s for s in syms if s in codes]
   if tagged:articles.append(dict(title=title,symbols=tagged,time=a.isoformat(),observed=b.isoformat(),available=b.isoformat(),url='https://replay.invalid/'+ref.replace('#','-')))
  print(json.dumps(dict(day=d,market=item['market'],cut=cut.astimezone(dt.timezone.utc).isoformat(),articles=articles,prices=prices,codes=codes,industries=[v for v in industries.values()if len(v)>=4]),separators=(',',':')))
