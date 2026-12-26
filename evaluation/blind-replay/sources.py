import urllib.request as u,urllib.parse,json,re,sys,time,datetime as dt
from pathlib import Path
def get(k,url):
 p=Path('data')/k
 if p.exists():return p.read_bytes()
 try:
  with u.urlopen(u.Request(url,headers={'User-Agent':'HistoricalMarketStudy/1.0'}),timeout=18) as f:bb=f.read(12000000)
  print(k,len(bb),bb[:64],flush=True)
  p.write_bytes(bb);return bb
 except Exception as e:print('error',k,str(e)[:82],flush=True);return b''
 finally:time.sleep(1)
if __name__=='__main__':
 for tag,repo in [('large','datasets/s-and-p-500-companies'),('nasdaq','datasets/nasdaq-listings'),('other','datasets/nyse-other-listings')]:
  d=get(tag+'.json','https://api.github.com/repos/'+repo+'/commits?until=2024-12-24T23:59:59Z&per_page=1')
  if not d or not json.loads(d):continue
  sh=json.loads(d)[0]['sha']
  tree=get(tag+'tree.json','https://api.github.com/repos/'+repo+'/contents/data?ref='+sh)
  if tree:
   for p in json.loads(tree):
    if p['name'].endswith('.csv'):get(tag+'.csv',p['download_url']);break
 get('hn.json','https://hn.algolia.com/api/v1/search_by_date?tags=story&numericFilters=created_at_i%3E1737676800%2Ccreated_at_i%3C1737936000&hitsPerPage=1000')
 get('wikinews','https://en.wikipedia.org/w/api.php?action=query&prop=revisions&titles=Portal%3ACurrent_events%2F2025_January_27&rvstart=2025-01-28T01%3A00%3A00Z&rvprop=timestamp%7Ccontent&rvslots=main&format=json')
 get('ijr.csv','https://www.ishares.com/us/products/239774/ishares-core-sp-smallcap-etf/1467271812596.ajax?fileType=csv&fileName=IJR_holdings&dataType=fund&asOfDate=20241220')
 get('iwm.csv','https://www.ishares.com/us/products/239710/ishares-russell-2000-etf/1467271812596.ajax?fileType=csv&fileName=IWM_holdings&dataType=fund&asOfDate=20241220')
