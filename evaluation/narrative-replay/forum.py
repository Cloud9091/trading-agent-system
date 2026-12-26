"""Public HN Algolia search. Keep de-duplicated text, original times and anonymous author IDs locally."""
import calendar,datetime as dt, gzip, hashlib, html, json, re, sys,time,urllib.request as http, urllib.parse as up
from pathlib import Path
from zoneinfo import ZoneInfo
et=ZoneInfo('America/New_York')
root=Path('forum');root.mkdir(exist_ok=True)
def day(t):return dt.datetime.fromtimestamp(t,et).date().isoformat()
def stamp(d):return int(dt.datetime.fromisoformat(d).replace(tzinfo=et).timestamp())
def collect(a,b,term='deepseek'):
 file=root/f'{term}-{a}-{b}.gz'
 if file.exists():return
 split=file.with_suffix('.split')
 if split.exists():mid=int(split.read_text())
 else:
  q=dict(tags='comment',query=term,restrictSearchableAttributes='comment_text',attributesToRetrieve='objectID,created_at_i,author,story_id,comment_text',attributesToHighlight='',numericFilters=f'created_at_i>={a},created_at_i<{b}',hitsPerPage=1000)
  url='https://hn.algolia.com/api/v1/search_by_date?'+up.urlencode(q)
  time.sleep(1.15)
  try:
   with http.urlopen(http.Request(url,headers={'User-Agent':'HistoricalMarketStudy/1.0'}),timeout=30)as f:j=json.load(f)
  except Exception as e:
   print('issue',a,b,str(e)[:80],flush=True)
   if getattr(e,'code',0)in(429,403):raise
   time.sleep(4)
   with http.urlopen(url,timeout=35)as f:j=json.load(f)
  print(day(a),day(b-1),j['nbHits'],len(j['hits']),flush=True)
  if j['nbHits']<=len(j['hits']):
   with gzip.open(file,'wt')as h:
    for r in j['hits']:
     t=r['created_at_i'];txt=html.unescape(re.sub(r'<[^>]+>',' ',r.get('comment_text')or''))
     if not a<=t<b or not txt or not r.get('author'):continue
     msg=' '.join(txt.split())
     print(json.dumps([day(t),t,r['objectID'],str(r.get('story_id')),hashlib.sha256(r['author'].encode()).hexdigest()[:14],msg],ensure_ascii=False),file=h)
   return
  mid=(a+b)//2
  split.write_text(str(mid))
 collect(a,mid,term);collect(mid,b,term)
if __name__=='__main__':
 limits=['2025-01-01','2025-01-27','2025-01-30','2025-02-06','2025-02-28','2025-06-01','2026-01-01','2026-07-01','2026-12-25']
 for a,b in zip(limits,limits[1:]):collect(stamp(a),stamp(b))
