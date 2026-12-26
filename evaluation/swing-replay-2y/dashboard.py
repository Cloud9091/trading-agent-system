import json,sqlite3,datetime as dt,collections as co,html,csv
from pathlib import Path
from check import read,num,phases
from backtest import labels,arms
from features import stocks,px,ret,cal,first,last,START,END,days,out,avg,vol
def prepare():
 moves=[]
 for i in range(first,last+1):
  for sym in stocks:
   ratio=vol[sym][i]/max(1,avg(vol[sym][i-20:i]))
   if abs(ret(sym,i,1))>=.07 or ratio>=2.5:moves.append([cal[i],sym,round(100*ret(sym,i,1),3),round(ratio,3)])
 out('price_events','date symbol change_pct volume_ratio',moves)
 db=sqlite3.connect('history.sqlite')
 db.execute("delete from event where kind='move'")
 for r in read('price_events'):
  db.execute('insert or ignore into event values(?,?,?,?,?,?,0)',(r['date'],'move',r['symbol'],'volume or price',r['change_pct']+'% · '+r['volume_ratio']+'×','https://finance.yahoo.com/quote/'+r['symbol']+'/history/'))
 db.commit()
 from events import coverage
 coverage(db)
 return db
def main():
 db=prepare()
 tick=set(stocks)
 meta={k:[v] for k,v in labels.items() if k!='random'}
 meta['profit'][0]='확산 탐색 + 흑자 조건'
 meta['spread'][0]='확산 탐색 · 흑적자 허용'
 r=read('results');lines=read('phase_nav')
 for k,v in meta.items():
  def get(p):return next(x for x in r if x['arm']==k and x['part']==p)
  z=get('full');b=k in arms
  v.extend([num(k) if b else float(z['net']),num(k,key='mdd')if b else float(z['mdd']),num(k,part='y1')if b else float(get('selection')['net']),num(k,part='y2')if b else float(get('check')['net']),float(z['net']),min(phases(k))if b else None,max(phases(k))if b else None])
 nav=[{k:round(100*float(l[k]if k in l else z[k]),3)for k in meta}for l,z in zip(lines,read('nav'))]
 byday={d:{'samples':[],'t':-1,'risk':[],'picks':[]}for d in days()}
 for k in read('calendar'):
  d=k['ET'];byday[d]['counts']={a:int(n)for a,n in k.items()if a not in ['ET','weekday','session']and int(n)}
 for x in read('risk_days'):
  if x['day']in byday:byday[x['day']]['risk']=[x['broad']=='True',x['concurrent']=='True',x['groups']]
 for x in read('trades'):
  if x['arm']in arms:byday[x['entry']]['picks'].append([x['arm'],x['symbol'],x['profit'],x['evidence'][:108]])
 for i,d in enumerate(cal[first:last+1],first):
  t=byday[d];t['t']=i-first
  t['moves']=[[s,round(ret(s,i,1)*100,2)]for s in sorted(stocks,key=lambda s:-abs(ret(s,i,1)))[:4]]
  t['spy']=100*ret('SPY',i,1)
 matches=co.Counter()
 for d,k,s,tag,title,ref in db.execute("select day,kind,symbol,tag,title,ref from event where day>=? and kind not in ('move') order by day,kind,symbol",(START,)):
  if k=='sec'and s not in tick:continue
  if matches[d,k]>=(3 if k in ['sec','world','rss']else 2):continue
  matches[d,k]+=1
  if k=='world':ref=ref.split(' ')[-1]
  if not ref.startswith('https://'):ref=''
  byday[d]['samples'].append([k,(s+' '+title).strip()[:120],ref])
 data=dict(meta=meta,nav=nav,dates=cal[first:last+1],day=byday)
 page=Path('template.html').read_text().replace('/*DATA*/',json.dumps(data,ensure_ascii=False,separators=(',',':'),allow_nan=False).replace('<',r'\u003c'))
 Path('index.html').write_text(page)
if __name__=='__main__':main()
