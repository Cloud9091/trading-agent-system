import urllib.request as u,urllib.error,time,json,os,sys,re,csv
from pathlib import Path
base=Path('../swing-replay-2y')
def path(s):
 p=base/'px'/(s+'.json')
 return p if p.exists() else Path('prices')/(s+'.json')
def members():
 rows=list(csv.DictReader((base/'raw/sp500.csv').open()))
 rows=[max((r for r in rows if r['date']<='2024-12-24'),key=lambda x:x['date'])]+[r for r in rows if '2024-12-24'<r['date']<='2026-12-24']
 return {r['date']:r['tickers'].replace('.','-').split(',')for r in rows}
def load(s):
 p=path(s)
 if not p.exists():return
 return json.loads(p.read_bytes())['chart']['result'][0]
if __name__=='__main__':
 syms=sorted({s for ls in members().values()for s in ls}) if len(sys.argv)==1 else Path(sys.argv[1]).read_text().split()
 print('planned',len(syms),flush=True)
 for s in syms:
  assert re.fullmatch(r'[A-Z0-9\-]{1,10}',s)
  if path(s).exists():continue
  url='https://query1.finance.yahoo.com/v8/finance/chart/'+s+'?period1=1722470400&period2=1798243200&interval=1d'
  try:
   with u.urlopen(u.Request(url,headers={'User-Agent':'Mozilla/5.0'}),timeout=10)as h:b=h.read(1000000)
   x=json.loads(b)['chart']['result'][0]
   assert x['meta']['symbol']==s
   path(s).write_bytes(b)
   print(s,len(x['timestamp']),flush=True)
  except Exception as e:
   print(s,'error',str(e)[:55],flush=True)
   if getattr(e,'code',0)in [403,429]:break
  time.sleep(.87)
