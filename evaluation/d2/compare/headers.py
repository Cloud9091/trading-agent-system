"""Supplemental paired replay. Exact issuer matching only, at most two titles per issuer."""
import json,hashlib,datetime as dt,re,csv,os
from pathlib import Path
from zoneinfo import ZoneInfo
os.umask(0o077)
base=Path('../../../../..')
br=base/'blind-replay'
def rows(file):return csv.DictReader(file.open())
symbols={r['id']:r['symbol'] for r in rows(br/'coverage.csv')}
names={r['Symbol'].replace('.','-'):r['Security']for r in rows(br/'data/large.csv')}
for p in ('extra','other'):names.update({r['symbol']:r['name']for r in rows(br/(p+'.csv'))})
def stem(name):return re.sub(r'[, .]*(?:Inc\.?|Corp\.?|Corporation|plc|Ltd\.?|Holdings|Group|Company|Co\.?|Class [ABC])\s*$','',name,flags=re.I).strip(' ,.')
out=[]
for sample in json.load(open('../ab/sample.json')):
 cut=dt.datetime.fromisoformat(sample['day']+'T23:59:59').replace(tzinfo=ZoneInfo('America/New_York'))
 if sample['day']<'2026-05-28':continue
 aliases={symbols[v]:k for k,v in sample['aliases'].items()}
 patterns={}
 for symbol,code in aliases.items():
  name=stem(names.get(symbol,''))
  part=r'(?<!\w)'+re.escape(name)+r'(?!\w)|' if len(name)>=5 else ''
  patterns[code]=re.compile(part+r'(?:\$|NASDAQ:\s*|NYSE:\s*|\()'+re.escape(symbol)+r'\b',re.I)
 matches={}
 for row in rows(base/'swing-replay-2y/news.csv'):
  if not cut-dt.timedelta(days=7)<=dt.datetime.fromisoformat(row['pub'])<=dt.datetime.fromisoformat(row['collected'])<=cut:continue
  title=row['title'].rsplit(' - ',1)[0]
  if re.search('reddit|twitter|threads.net|stocktwits|x.com/',row['title'],re.I):continue
  keys=[k for k,p in patterns.items() if p.search(title)]
  if len(keys)!=1:continue
  code=keys[0]
  label=patterns[code].sub(code,title)
  for ticker,tag in aliases.items():
   if len(ticker)>1:label=re.sub(r'\b'+re.escape(ticker)+r'\b',tag,label)
  label=re.sub(r'20[12]\d','YEAR',label)
  matches.setdefault(code,{})[label]=row['collected']
 headlines={k:sorted(d,key=d.get,reverse=True)[:2]for k,d in matches.items()}
 feed=json.dumps(dict(**json.loads(sample['feed']),headlines=headlines),ensure_ascii=False,sort_keys=True,separators=(',',':'))
 out.append(dict(sample,feed=feed,hash=hashlib.sha256(feed.encode()).hexdigest()))
 print(sample['day'],len(headlines),sum(map(len,headlines.values())))
Path('headlines.json').write_text(json.dumps(out,ensure_ascii=False))
