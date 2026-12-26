from quotes import *
import hashlib,datetime as dt,sqlite3,collections,gzip,math
from zoneinfo import ZoneInfo
sys.path.insert(0,str(base))
from hub import H,mapping
et=ZoneInfo('America/New_York')
def day(t):return dt.datetime.fromtimestamp(t,et).date().isoformat()
def mask(s):return hashlib.sha256(('fixed-'+s).encode()).hexdigest()[:10] if s else ''
def emit(f,o):print(json.dumps(o,ensure_ascii=False,separators=(',',':')),file=f)
def capex():
 m=mapping()
 for i,s in enumerate(('META','MSFT','AMZN','GOOGL')):
  a,ref,fact,_=m[s]
  j=json.load(gzip.open(H/fact))['facts']['us-gaap']
  r=json.load(gzip.open(H/ref))['filings']['recent']
  seen={n:max(d,dt.datetime.fromisoformat(t).astimezone(et).date().isoformat()) for n,d,t in zip(r['accessionNumber'],r['filingDate'],r['acceptanceDateTime'])if t}
  by=collections.defaultdict(dict)
  for x in j['PaymentsToAcquirePropertyPlantAndEquipment']['units']['USD']:
   if x['form']in ('10-Q','10-K')and x.get('start')and '2024-08'<=x['filed']<='2026-12-24':
    by[x['accn']][x['start'],x['end']]=x['val']
  for acc,z in by.items():
   if acc not in seen:continue
   end=max(b for a,b in z)
   start=min(a for a,b in z if b==end)
   prior=lambda d:str(int(d[:4])-1)+d[4:]
   old=z.get((prior(start),prior(end)))
   if old and (dt.date.fromisoformat(seen[acc])-dt.date.fromisoformat(end)).days<100:
    yield seen[acc],i,s,start,end,z[start,end],old,acc
def stories():
 # Only complete intervals. Do not include parent queries with clipped results.
 dates=set();index={}
 for fn in sorted(Path('data/hn').glob('*.json')):
  x=json.load(fn.open())
  if x['nbHits']>len(x['hits']):continue
  a,b=map(dt.date.fromisoformat,fn.stem.split('_'))
  dates.update(a+dt.timedelta(days=i)for i in range((b-a).days))
  for r in x['hits']:
   if r['title'] and re.search(r'\bAI\b',r['title'],re.I):index[r['objectID']]=(r['created_at_i'],r['title'])
 a=dt.date(2024,11,1)
 print('missing title days UTC',[str(a+dt.timedelta(days=i))for i in range((dt.date(2026,12,26)-a).days)if a+dt.timedelta(days=i)not in dates][:15])
 seen=set()
 for n,(t,h) in sorted(index.items(),key=lambda x:x[1][0]):
  key=re.sub(r'\W','',h.lower())
  if key in seen:continue
  seen.add(key)
  yield day(t),n,h,t
routes=[
 (r'data cent[er]{2}s?|compute capacity|AI (infrastructure|cluster)|power demand|grid expansion',r'electric|power producer|multi-util|construction & engineering|semiconductor|communication[s]? equipment|hardware, storage'),
 (r'satellite|orbit|launch vehicle|rocket|spacecraft|lunar',r'aerospace|electronic components|electronic equipment|communications equipment'),
 (r'genom|cancer|drug discovery|medical AI|diagnos',r'biotech|health care (equipment|technology|services)|life sciences'),
 (r'\bagent[s]?\b|automati(on|ng)|AI coding|inference',r'software|technology hardware|semiconductor|IT consulting'),
 (r'tariff|import dut|reshoring|domestic manufactur',r'industrial machinery|steel|construction mach|electrical components')]
routes=[(re.compile(q,re.I),re.compile(k,re.I))for q,k in routes]
def run():
 active=members()
 universe=set().union(*active.values())
 initial=set(next(iter(active.values())))
 meta={r['Symbol'].replace('.','-'):('large',r['GICS Sector'],r['GICS Sub-Industry'],r['CIK'])for r in csv.DictReader(open('data/large.csv'))}
 fixed={}
 for p in ('extra','other'):
  for r in csv.DictReader(open(p+'.csv')):
   s=r['symbol'];fixed[s]=meta[s]=(r['class'],r['sector'],r['industry'],'')
 syms=sorted(universe|fixed.keys())
 ids={s:mask(s)for s in syms}
 assert len(set(ids.values()))==len(syms)
 official=collections.defaultdict(list);headlines=collections.defaultdict(list);caps=collections.defaultdict(list)
 tags=collections.defaultdict(list);hits=collections.Counter()
 db=sqlite3.connect((base/'history.sqlite').resolve().as_uri()+'?mode=ro',uri=True)
 for d,k,s,t,h,ref in db.execute("select day,kind,symbol,tag,title,ref from event where usable=1 and kind in ('nvidia','nasa','policy','sec') order by day,ref"):
  if k!='sec':official[d].append(h);continue
  if s not in ids:continue
  cik=meta.get(s,('','','',''))[-1]
  if cik and '/data/'+str(int(cik))+'/'not in ref:continue
  tags[d].append((ids[s],t));hits[s]+=1
 with open('buyer.csv','w')as f:
  w=csv.writer(f);w.writerow('day id sym start end value prior accession'.split())
  for r in sorted(capex()):
   w.writerow(r);caps[r[0]].append((r[1],r[5]/r[6]-1))
 with gzip.open('headlines.csv.gz','wt')as f:
  w=csv.writer(f)
  for d,n,h,t in stories():w.writerow([d,n,h,t]);headlines[d].append(h)
 mkt={day(t)for t in load('SPY')['timestamp']}
 begin='2024-08-01';end='2026-12-24'
 px=collections.defaultdict(list)
 with open('coverage.csv','w')as f,open('large_moves.csv','w')as g:
  w=csv.writer(f);j=csv.writer(g);w.writerow('symbol id class sector industry first last sessions sec'.split())
  for s in ['SPY']+syms:
   cl,sec,ind,_=meta.get(s,('new','','',''))
   chip=ind.startswith('Semiconductor')
   profile=[ids.get(s,'M'),mask(sec),mask(ind),int(chip),[i for i,(_,r)in enumerate(routes)if r.search(ind)]]
   x=load(s);loc=[];last=None
   if x and x.get('timestamp')and x['indicators'].get('adjclose'):
    q=x['indicators']['quote'][0]
    for t,o,c,v,a in zip(x['timestamp'],q['open'],q['close'],q['volume'],x['indicators']['adjclose'][0]['adjclose']):
     d=day(t)
     if d not in mkt or not (begin<=d<=end)or not all(y and y>0 and math.isfinite(y)for y in [o,c,a])or(loc and d<=loc[-1]):continue
     gain=a/last if last else 1.;gap=gain*o/c if last else o/c
     if last and(gain<.55 or gain>1.8):j.writerow([s,d,gain])
     px[d].append((s,profile,gain,gap,round((v or 0)*c)));loc.append(d);last=a
   if s!='SPY':w.writerow([s,ids[s],cl,sec,ind,loc[0]if loc else '',loc[-1]if loc else '',len(loc),hits[s]])
 dates=sorted(active);members_now=initial
 with gzip.open('tape.gz','wt',compresslevel=2)as f:
  dt0=dt.date.fromisoformat(begin)
  while str(dt0)<=end:
   d=str(dt0);dt0+=dt.timedelta(days=1)
   if d in active:members_now=set(active[d])
   news=headlines[d]+official[d]
   flow=[sum(bool(r.search(h))for h in news)for r,_ in routes]
   rows=[];execution={};spy=None
   for s,p,k,b,v in px.pop(d,[]):
    id=p[0];execution[id]=[k,b]
    if s=='SPY':spy=k;continue
    if s in members_now or s in fixed:rows.append([*p,k,v])
   if d in mkt:assert spy
   emit(f,[d,dict(live=d>='2024-12-25',spy=spy,rows=rows,news=headlines[d],flow=flow,filings=tags[d],buyers=caps[d]),execution])
 print('names',len(syms),'SEC',sum(hits.values()),len(hits),'HN',sum(map(len,headlines.values())),'agency',sum(map(len,official.values())))
if __name__=='__main__':run()
