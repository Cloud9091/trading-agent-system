from sources import get
import datetime as dt,json,urllib.parse as up,csv,hashlib,sys
from pathlib import Path
def stockpages():
 for k,n in [('mid','List of S&P 400 companies'),('small','List of S&P 600 companies'),('nd','Nasdaq-100')]:
  params=dict(action='query',format='json',prop='revisions',titles=n,rvprop='timestamp|content|ids',rvslots='main',rvstart='2024-12-25T02:00:00Z',rvlimit=1)
  get(k+'.json','https://en.wikipedia.org/w/api.php?'+up.urlencode(params))
def collect():
 p=Path('data/hn');p.mkdir(exist_ok=True)
 def segment(d,e):
  k='hn/'+str(d)+'_'+str(e)+'.json'
  a,b=map(lambda v:int(dt.datetime.combine(v,dt.time(),dt.timezone.utc).timestamp()),(d,e))
  params=dict(tags='story',query='AI',restrictSearchableAttributes='title',attributesToRetrieve='created_at_i,title,objectID',attributesToHighlight='',numericFilters=f'created_at_i>={a},created_at_i<{b}',hitsPerPage=1000)
  r=get(k,'https://hn.algolia.com/api/v1/search_by_date?'+up.urlencode(params))
  if not r:return
  j=json.loads(r)
  if j['nbHits']>len(j['hits'])and(e-d).days>=2:
   mid=d+dt.timedelta(days=(e-d).days//2)
   segment(d,mid);segment(mid,e)
 d=dt.date(2024,11,1);end=dt.date(2026,12,26)
 while d<end:
  u=min(end,d+dt.timedelta(days=7));segment(d,u);d=u
if __name__=='__main__':stockpages();collect()
