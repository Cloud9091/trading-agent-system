from hub import *
import csv,collections,datetime as dt,resource
from zoneinfo import ZoneInfo
et=ZoneInfo('America/New_York')
start='2024-08-01'
end='2026-12-24'
forms={'8-K','6-K','10-K','10-Q','20-F','40-F','SC 13D','SCHEDULE 13D','S-1','S-3','S-4','424B5','424B3','NT 10-Q','NT 10-K','DEF 14A','25-NSE','15-12B','F-1','S-3ASR','425','SD'}
def series(a,f,sub):
 facts=f.get('facts',{});r=sub['filings']['recent']
 published={acc:max(d,dt.datetime.fromisoformat(at).astimezone(et).date().isoformat())for acc,d,at in zip(r['accessionNumber'],r['filingDate'],r['acceptanceDateTime'])if at}
 states={}
 for field,metrics in [('income',['NetIncomeLoss','ProfitLoss']),('revenue',['RevenueFromContractWithCustomerExcludingAssessedTax','Revenues','SalesRevenueNet']),('shares',['EntityCommonStockSharesOutstanding'])]:
  for metric in metrics:
   for z in facts.get('dei' if field=='shares' else 'us-gaap',{}).get(metric,{}).get('units',{}).get('shares' if field=='shares' else 'USD',[]):
    if z.get('form') not in ('10-Q','10-K') or not z.get('filed') or z['filed']<'2023-01-01' or z['filed']>end:continue
    filed=max(z['filed'],published.get(z['accn'],''))
    if z['end']>filed:continue
    length=(dt.date.fromisoformat(z['end'])-dt.date.fromisoformat(z.get('start',z['end']))).days
    if field!='shares' and not 78<=length<=103:continue
    if field=='shares' and z['val']<=0:continue
    k=(filed,field,z['end'])
    if k not in states:states[k]=(z['val'],metric,z['accn'])
 for k,x in sorted(states.items()):yield [a,*k,*x]
def main():
 m=mapping(); stocks=set(Path('tickers.txt').read_text().split())
 counts=collections.Counter(); index=set()
 with open('sec.csv','w')as f,open('facts.csv','w')as g,open('mapping.csv','w')as h:
  w,v,b=map(csv.writer,[f,g,h])
  w.writerow('date symbol cik accession form items document'.split())
  v.writerow('symbol date field period_end value metric accession'.split())
  b.writerow('symbol cik snapshot sic oldest newest'.split())
  for j,(s,(p,ref,fact,cut))in enumerate(m.items()):
   if j%400==0:print(j,counts.total(),resource.getrusage(0).ru_maxrss,flush=True)
   try:
    sub=json.load(gzip.open(H/ref));r=sub['filings']['recent'];cik=int(sub['cik'])
    if s in stocks and fact:v.writerows(series(s,json.load(gzip.open(H/fact)),sub))
    dates=r['filingDate']
    b.writerow([s,cik,cut,p.get('sic',''),min(dates,default=''),max(dates,default='')])
    for i,form in enumerate(r['form']):
     if not start<=dates[i]<=end or form.split('/')[0]not in forms:continue
     stamp=r['acceptanceDateTime'][i]
     available=max(dates[i],dt.datetime.fromisoformat(stamp).astimezone(et).date().isoformat() if stamp else '')
     acc=r['accessionNumber'][i]
     if acc in index or available>end:continue
     index.add(acc);counts[form]+=1
     w.writerow([available,s,cik,acc,form,r['items'][i],r['primaryDocument'][i]])
   except Exception as e:print('ERR',s,str(e)[:90],flush=True)
 print(counts)
if __name__=='__main__':main()
