from events import START,END,days,et
import csv,math,statistics as st,collections as co,datetime as dt,json,re,bisect,sqlite3,sys,os
from pathlib import Path
from functools import lru_cache
def read(p):return csv.DictReader(open(p+'.csv'))
def out(p,cols,rows):
 with open(p+'.csv','w',newline='',encoding='utf-8-sig')as f:
  w=csv.writer(f);w.writerow(cols.split());w.writerows(rows)
themes={l.split()[0]:l.split()[1:]for l in open('themes.txt')}
syms={s:k for k,v in themes.items()for s in v}
px={};dvol={};vol={};unavail={};rawclose={}
def date(t):return dt.datetime.fromtimestamp(t,et).date().isoformat()
names={}
for s in Path('tickers.txt').read_text().split():
 r=json.load(open('px/'+s+'.json'))['chart']['result'][0];m=r['meta'];a=r['indicators']['adjclose'][0]['adjclose'];q=r['indicators']['quote'][0]
 dates=list(map(date,r['timestamp']));names[s]=m.get('shortName','')
 if s=='SPY':cal=dates
 if s in syms and m.get('instrumentType')!='EQUITY':unavail[s]='different instrument';continue
 if sum(bool(p)for p in a)<60:unavail[s]='insufficient history';continue
 assert dates==cal and m['symbol']==s and all(p and p>0 for p in a) and m['currency']=='USD',s
 px[s]=a;vol[s]=[v or 0 for v in q['volume']];rawclose[s]=q['close'];dvol[s]=[v*p for v,p in zip(vol[s],q['close'])]
stocks=sorted(set(syms)&set(px))
groups={g:[s for s in v if s in px]for g,v in themes.items()}
first=bisect.bisect_left(cal,START);last=bisect.bisect_right(cal,END)-1
cut=bisect.bisect_right(cal,'2025-12-24')
def ret(s,t,h):return px[s][t]/px[s][t-h]-1
def avg(a):return sum(a)/len(a)
def clip(z):return max(-1,min(z,1))
def ranks(v):
 ordered=sorted(v,key=lambda s:(-v[s],s))
 return {s:i+1 for i,s in enumerate(ordered)}
def setupinfo():
 db=sqlite3.connect('file:history.sqlite?mode=ro',uri=True)
 events=co.defaultdict(list)
 for d,k,s,tag,title,ref in db.execute("select day,kind,symbol,tag,title,ref from event where usable=1 order by day,kind,symbol,title"):
  i=bisect.bisect_right(cal,d)
  if k!='sec' or s in stocks:events[i].append((d,k,s,tag,title,ref))
 db.close()
 facts=co.defaultdict(list)
 for r in read('facts'):
  if r['symbol'] in stocks:facts[bisect.bisect_right(cal,r['date'])].append(r)
 return events,facts
routes={'cloud':['compute','server','optics','nuclear'],'compute':['memory','optics','server','tools'],'memory':['tools'],'server':['storage','nuclear'],'software':['compute','cloud','cyber'],'space':['defense'],'defense':['space'],'ev':['storage'],'crypto':['finance'],'medical':['biotech'],'biotech':['medical'],'banks':['finance'],'nuclear':['storage'],'optics':['tools']}
keys={'compute':r'\b(gpus?|blackwell|rubin|inference|semiconductors?|chips?)\b','software':r'\bagents?\b|generative ai|agentic|artificial intelligence','cloud':r'data centers?|cloud|hyperscal','optics':r'photonic|interconnect|optical|nvlink','space':r'lunar|spacecraft|artemis|moon|satellite|spacex|rocket|launch services|orbital|space (station|computing|flight)','medical':r'healthcare|medical|genomic','defense':r'military|drone|national defense|missile','ev':r'autonomous|electric vehicle|self.driving','nuclear':r'nuclear power|nuclear energy|advanced reactor','storage':r'energy storage|battery|solar','quantum':r'quantum','cyber':r'cybersecurity|cyber security','crypto':r'crypto|digital asset|bitcoin','oil':r'oil and gas|drill|oil production','finance':r'financial technology|digital payment'}
compiled={k:re.compile(p,re.I)for k,p in keys.items()}
def official(k,title):
 if k=='nasa':
  return ['space'] if re.search(r'awards?.*contract|selects.*(launch|mission|services|moon|spacecraft)|contract.*(moon|launch|spacecraft)',title,re.I) and not re.search('student|support services|media|school|university',title,re.I) else []
 if k=='policy' and not re.search('support|advanc|accelerat|promot|invest|strengthen|deployment|expan|develop',title,re.I):return []
 if re.search(r'cancel|suspend|sanction|ban on|prohibit|terminat|failed',title,re.I):return []
 return [g for g,p in compiled.items() if p.search(title)]
def makedata():
 events,facts=setupinfo()
 # Stream admissible items into each trading session only after their local publication date.
 announced=co.defaultdict(list);fin=co.defaultdict(dict);rates=[];docs=co.defaultdict(list)
 daily={};sources=[];sho=[];lead={};adv={};fund={}
 for i in range(last+1):
  j=i-1
  for z in facts[i]:
   key=(z['symbol'],z['field']);period=z['period_end']
   if period>=fin[key].get('period_end',''):fin[key]=z
  for d,k,s,tag,title,ref in events[i]:
   if k=='rates':
    rates.append((d,float(title.split('/')[-1])));continue
   if k=='sec':
    docs[s].append((i,d,tag,title,ref));continue
   for g in official(k,title):
    announced[g].append((i,d,k,title,ref))
    sources.append([cal[i],d,g,k,title,ref])
  if i<68:continue
  market={n:ret('SPY',j,n) for n in (1,3,5,10,20,21,63)}
  feat={};shockmarks={};rps={}
  for s in stocks:
   rr={n:ret(s,j,n)-market[n]for n in market};rps[s]=rr
   adv[s]=avg(dvol[s][j-19:j+1])
   vr=vol[s][j]/max(1,avg(vol[s][j-20:j]))
   if abs(ret(s,j,1))>=.07 or vr>=2.5:sho.append([cal[j],s,round(ret(s,j,1)*100,3),round(vr,3)])
   # Filing type is not treated as positive news without a contemporaneous price response.
   pos=neg=0;why=[];raw=0
   for idx,d,tag,title,ref in reversed(docs[s]):
    if idx<i-10:break
    dec=(11-(i-idx))/11
    move=ret(s,j,min(3,i-idx+1))-ret('SPY',j,min(3,i-idx+1))
    if tag in ('listing','default','issue','termination','supply'):
     neg=max(neg,dec);continue
    m={'agreement':1.,'acquisition':.75,'earnings':1.,'report':.65,'disclosure':.5,'other-event':.45,'owner':.8,'restructuring':.35}.get(tag,0)
    if m:
     raw=max(raw,m*dec)
     strength=m*dec*max(0,min(1,.35+move/.08))
     if strength>pos:pos=strength;why=[d,s,title]
   ns=fin[s,'income'];shares=fin[s,'shares']
   current=lambda row:bool(row) and (dt.date.fromisoformat(cal[i])-dt.date.fromisoformat(row['period_end'])).days<=210
   profit='unknown' if not current(ns) else ('loss' if float(ns['value'])<0 else 'profit' if float(ns['value'])>0 else 'zero')
   cap=float(shares['value'])*rawclose[s][j] if current(shares) else 0
   # Adjusted prices are unsuitable for multiplying by an unadjusted historic share count. No size filter uses cap.
   gain=px[s][j]/max(px[s][j-20:j+1])-1
   feat[s]={'d':rr,'dd':gain,'pos':pos,'neg':neg,'raw':raw,'why':why,'profit':profit,'adv':adv[s],'volume':vr,'filing':ns.get('date',''),'period':ns.get('period_end','')}
  gret={g:{h:avg([rps[s][h]for s in a])for h in [1,5,10,20,21,63]}for g,a in groups.items()}
  leader=ranks({g:r[20]for g,r in gret.items()})
  lead[j]={g for g in groups if leader[g]<=len(groups)//5 and gret[g][20]>0}
  # Independent event signal and price component. Only earlier events can be used.
  active={};info={}
  for g,ls in groups.items():
   s=max(ls,key=lambda s:feat[s]['pos']);p=feat[s]['pos'];why=feat[s]['why']
   if announced[g] and announced[g][-1][0]>=i-7:
    n,d,src,title,_=announced[g][-1]
    val=.7*(8-i+n)/8
    if val>p:p=val;why=[d,src,title]
   active[g]=p;info[g]=why
  for g,ls in groups.items():
   for s in ls:
    f=feat[s];r=f['d']
    peers=[a for a in ls if a!=s];peer=avg([rps[a][10]for a in peers])
    # Do not use a stock's own move as evidence of diffusion to itself.
    candidates=[(active[g],g,info[g])]
    for origin,targets in routes.items():
     if g in targets:candidates.append((.8*active[origin],origin,info[origin]))
    e,source,desc=max(candidates,key=lambda z:z[0])
    neighbor=max([gret[t][10] for t,targets in routes.items()if g in targets]+[peer])
    f.update(event=e,source=source,desc=' | '.join(desc),direct=active[g],directdesc=' | '.join(info[g]),neighbor=neighbor,peer=peer,grank=leader[g],group=g,relative=peer-r[10],group20=gret[g][20])
  breadth=sum(ret(s,j,1)<0 for s in stocks)/len(stocks)
  d10=rates[-1][1]-rates[-6][1]if len(rates)>5 else 0
  crisis=(ret('SPY',j,1)<=-.025 and breadth>.75)or (ret('SPY',j,5)<-.045)or(d10>=.3 and ret('SPY',j,5)<-.02)
  daily[i]=(feat,crisis,breadth,d10)
 lead[last]={g for g,v in ranks({g:avg([ret(s,last,20) for s in ls])for g,ls in groups.items()}).items()if v<=len(groups)//5 and avg([ret(s,last,20) for s in groups[g]])>ret('SPY',last,20)}
 return daily,lead,sources,sho
if __name__=='__main__':
 daily,lead,officials,sho=makedata()
 print(len(stocks),unavail,cal[first],cal[cut],cal[last],len(officials))
 out('official_tags','decision available group source label link',officials)
 out('price_events','date symbol change_pct volume_ratio',[r for r in sho if START<=r[0]<=END])
 out('universe','symbol group name status',[[s,g,names[s],unavail.get(s,'used')]for s,g in syms.items()])
 print(co.Counter(f['profit']for i,(v,*_) in daily.items()if i>=first for f in v.values()))
 print('days with shock',sum(z[1] for i,z in daily.items()if i>=first))
 print('observations',sum(f['event']>0 for i,(v,*_) in daily.items()if i>=first for f in v.values()))

