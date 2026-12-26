import datetime as dt, json, time, csv,sys,calendar,os,urllib.request as rq,urllib.parse as up
from pathlib import Path
def get(url,p,nap=1.3):
 p=Path(p)
 if p.exists():return True
 req=rq.Request(url,headers={'User-Agent':'Mozilla/5.0 (compatible; historical public data study)'})
 try:
  with rq.urlopen(req,timeout=22) as r:b=r.read(10000000)
  if len(b)<100:raise ValueError(str(b[:75]))
  p.write_bytes(b)
  print(p,len(b),flush=True)
  return True
 except Exception as e:
  print('error',p,str(e)[:80],flush=True)
  if getattr(e,'code',None)==429: raise SystemExit(2)
  return False
 finally:time.sleep(nap)
def archives():
 for page in range(1,5):
  url='https://www.federalregister.gov/api/v1/documents.json?'+up.urlencode({'conditions[type][]':'PRESDOCU','conditions[publication_date][gte]':'2024-12-01','conditions[publication_date][lte]':'2026-12-24','per_page':500,'page':page})
  p='raw/orders'+str(page)
  if not get(url,p):break
  if page>=json.loads(Path(p).read_bytes())['total_pages']:break
 for y in (2024,2025,2026):
  for m in range(12 if y==2024 else 1,13):
   name=calendar.month_name[m]+'_'+str(y)
   if name=='January_2025' and Path('raw/wiki').exists():Path('raw/wiki-'+name).write_bytes(Path('raw/wiki').read_bytes())
   get('https://en.wikipedia.org/wiki/Portal:Current_events/'+name,'raw/wiki-'+name)
 for name,url in [('macro','https://fred.stlouisfed.org/releases/calendar?rid=10&y=2025&m=1'),('historical','https://raw.githubusercontent.com/fja05680/sp500/master/S%26P%20500%20Historical%20Components%20%26%20Changes(01-01-1996%20to%2004-18-2025).csv'),('spfiles','https://api.github.com/repos/fja05680/sp500/contents/'),('release','https://alfred.stlouisfed.org/series/downloaddata?seid=CPIAUCSL'),('uscalendar','https://www.census.gov/economic-indicators/indicator-calendar.html')]:
  get(url,'raw/'+name)
def prices():
 Path('px').mkdir(exist_ok=True)
 for sym in Path('tickers.txt').read_text().split():
  url='https://query1.finance.yahoo.com/v8/finance/chart/'+sym+'?period1=1722470400&period2=1798243200&interval=1d'
  get(url,'px/'+sym+'.json',1.65)
if __name__=='__main__':{'archives':archives,'prices':prices}[sys.argv[1]]()
