from pathlib import Path
import json,sqlite3,gzip
H=Path.home()/'investment-agent-system/data/outputs/market_data_hub_validation/foundation-20260919'
def openhub():
 db=sqlite3.connect((H/'hub.sqlite3').as_uri()+'?mode=ro',uri=True)
 db.executescript('pragma query_only=on;pragma cache_size=-6000;pragma temp_store=file;')
 return db
def mapping():
 db=openhub()
 d={}
 for m,ref,fact,day in db.execute("select submissions_projection, submissions_ref,facts_raw_ref,as_of_date from issuer_captures where submissions_projection is not null order by as_of_date desc"):
  a=json.loads(m)
  for sym in (a.get('tickers')or [])[:1]:
   if sym not in d and ref:d[sym]=(a,ref,fact,day)
 db.close()
 return d
if __name__=='__main__':
 d=mapping();print(len(d))
 for s in ('NVDA','AAOI','TEM','PLTR','MU','VRT','RKLB','TSLA','IONQ'):
  if s in d:print(s,d[s][0]['sic'],d[s][-1],bool(d[s][2]))
 for p in d['NVDA'][1:3]:
  j=json.load(gzip.open(H/p))
  print(list(j)[:18]);print(str(j)[:160]);r=j.get('filings',{}).get('recent',{});print(r.get('filingDate',[''])[0],r.get('filingDate',[''])[-1])
