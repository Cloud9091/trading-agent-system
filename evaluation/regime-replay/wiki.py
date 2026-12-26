import urllib.request as http,urllib.parse as qp,json,time,re,csv,datetime as dt
from pathlib import Path
p=Path('raw/views');p.mkdir(exist_ok=True)
def get(f,url):
 if f.exists():return json.loads(f.read_bytes())
 try:
  with http.urlopen(http.Request(url,headers={'User-Agent':'TradingAgentsResearch/1.0 (https://github.com/Cloud9091/trading-agent-system; historical article readership)'}),timeout=15)as r:b=r.read(5000000)
  j=json.loads(b);f.write_bytes(b);return j
 except Exception as e:
  print(f,str(e)[:70],flush=True)
  if getattr(e,'code',0)in (403,429):raise
 finally:time.sleep(1.15)
def views(title):
 url='https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia.org/all-access/user/'+qp.quote(title.replace(' ','_'),safe='')+'/daily/2024110100/2026122400'
 return get(p/(qp.quote(title,safe='')+'.json'),url)
def listings():
 params=dict(action='query',format='json',prop='revisions',titles='List of S&P 500 companies',rvprop='timestamp|content|ids',rvslots='main',rvstart='2024-12-25T02:00:00Z',rvlimit=1)
 j=get(p/'list.json','https://en.wikipedia.org/w/api.php?'+qp.urlencode(params))
 return list(j['query']['pages'].values())[0]['revisions'][0]
if __name__=='__main__':
 v=listings();print(v['timestamp'],v['revid'],v['slots']['main']['*'][:680],flush=True)
 t=views('Nvidia')
 if t:print(len(t['items']),t['items'][-1])
