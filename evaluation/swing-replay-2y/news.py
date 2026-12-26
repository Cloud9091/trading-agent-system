import sys,os,datetime as dt, resource,json,hashlib,csv,re
from pathlib import Path
from zoneinfo import ZoneInfo
from email.utils import parsedate_to_datetime
os.umask(0o077)
D=Path.home()/'investment-agent-system/data'
sys.path.insert(0,str(D.parent/'src'))
from news_narrative_agent.data_ingestion import historical_day as hist,source_bundles as sb
et=ZoneInfo('America/New_York')
def stamp(t):
 if not t:return None
 try:z=dt.datetime.fromisoformat(t)
 except Exception:
  try:z=parsedate_to_datetime(t)
  except Exception:return None
 return z.astimezone(et) if z.tzinfo else None
seen=set()
with open('news.csv','w')as f:
 w=csv.writer(f);w.writerow(['day','pub','collected','ref','title'])
 for j,p in enumerate(sorted((D/'raw/news_narrative_sources').glob('20*.json'))):
  if p.stem>'2026-12-26':break
  try:
   with sb.read_view(D):arr=hist.read_payload(p)
  except Exception as e:print('ERR',p.stem,str(e)[:80]);continue
  for i,r in enumerate(arr):
   if r.get('source_type')!='google_news_rss':continue
   a=stamp(r.get('published_at'));b=stamp(r.get('collected_at'));t=' '.join((r.get('title')or'').split())
   if not a or not b or not t or not 0<=(b-a).total_seconds()<=86400 or b.date().isoformat()>'2026-12-24':continue
   if re.search(r'@|reddit|트위터|레딧|카페|블로그|facebook|stocktwits|threads\.|twitter|social media|x\.com',t,re.I):continue
   key=hashlib.blake2s(re.sub(r'\W+','',t.rsplit(' - ',1)[0].casefold()).encode(),digest_size=12).digest()
   if key in seen:continue
   seen.add(key);w.writerow([b.date(),a.isoformat(),b.isoformat(),p.stem+'#'+str(i),t[:240]])
  del arr
  if j%20==0:print(j,len(seen),resource.getrusage(0).ru_maxrss,flush=True)
print('deduped',len(seen))
