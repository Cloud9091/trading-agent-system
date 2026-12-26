"""Public closing series. No credentials or trading endpoints."""
from pathlib import Path
import urllib.request as http,time,datetime as dt,json,csv
p=Path('raw');p.mkdir(exist_ok=True)
urls={x+'.csv':'https://cdn.cboe.com/api/global/us_indices/daily_prices/'+x+'_History.csv'for x in ('VIX','VIX3M','VIX9D')}
urls.update({x+'.json':'https://query1.finance.yahoo.com/v8/finance/chart/'+x+'?period1=1167609600&period2=1798243200&interval=1d'for x in ('SPY','QQQ','IWM','RSP','XLY','XLP','XLE','XLF','XLV','XLI','XLB','XLK','XLU','XLRE','XLC')})
urls['hy.csv']='https://fred.stlouisfed.org/graph/fredgraph.csv?id=BAMLH0A0HYM2'
for k,url in urls.items():
 dest=p/k
 if dest.exists():continue
 try:
  with http.urlopen(http.Request(url,headers={'User-Agent':'Mozilla/5.0'}),timeout=42)as r: body=r.read(4000000)
  if k.endswith('.json'):
   t=json.loads(body)['chart']['result'][0]['timestamp'];print(k,len(t),[dt.date.fromtimestamp(t[i]).isoformat()for i in [0,-1]],flush=True)
  else:
   lines=body.splitlines();print(k,len(lines),lines[0][:75],lines[-1][:75],flush=True)
   assert b','in lines[0]and b'<'not in lines[0]
  dest.write_bytes(body)
 except Exception as e: print(k,str(e)[:95],flush=True)
 time.sleep(1.05)
