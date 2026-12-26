from build import *
from testbook import *
from decision import Risk,run
from datetime import datetime
from zoneinfo import ZoneInfo
import io,math
def replay(source,mode='raw',until=None):
 with io.StringIO()as f:
  run(iter(source),f,mode,until)
  return f.getvalue()
def audit():
 tapein=Path('packets.jsonl').read_text().splitlines(True)
 first=Path('decisions.jsonl').read_text()
 assert replay(tapein)==first
 prefix=[s for s in tapein if json.loads(s)['d']<='2025-02-28']
 assert first.startswith(replay(prefix))
 print('replay identical, truncated records',len(prefix))
 dec=list(map(json.loads,first.splitlines()))
 assert len(dec)==730 and sum(r['bar']for r in dec)==501
 assert [r['day']for r in dec if 'CLAUDE'in r['docs']]==['2026-02-23']
 assert all(r['decision']<r['open'] for r in read('transactions'))
 assert all(not r['claim']for r in dec if r['day']<'2025-01-28')
 assert all('CLAUDE'not in r['docs']for r in dec if r['day']<'2026-02-23')
 print('all decisions lead fills; history checks ok')
 rows=[];cases=['raw','noClaim','noUser','noLater','strict','lag']
 t=Counter(r['thread']for r in read('verdicts')if r['verdict']in ('weak','ok')and '2025-01-26'<r['day']<='2025-02-28')
 cases+=['drop_'+x for x in sorted(t)]
 for v in cases:
  z=list(map(json.loads,replay(tapein,v).splitlines()))
  if v=='noLater':assert [r['state']for r in dec]==[r['state']for r in z]
  days=[r['day']for r in z if r['bar']]
  for k in ('allegation','volume','balance','story','demand','blend','slow'):
   act=next(r for r in z if r['case']and r['state'][k]>0)
   d=act['day']
   rows.append(dict(variant=v,rule=k,decision=d,fill=next(day for day in days if day>d),fraction=act['state'][k],weak=act['n_weak'],ok=act['n_ok']))
 save('sensitivity',rows)
 for v in cases[:6]:print(v,*[r['fill'][5:]for r in rows if r['variant']==v])
 print('drop one thread',len(t),Counter(r['fill']for r in rows if r['variant'].startswith('drop_')and r['rule']=='balance'))
 a=read('nav');dc={r['day']:r for r in dec}
 assert all(r[s+'_blend']==r[s+'_buyerPulse'] for r in a for s in ('sector','swing','weekly'))
 print('no incremental timing over buyer + rebound')
def benchmark():
 path=P.parent/'swing-replay-2y/px'
 def series(s):
  x=json.loads((path/(s+'.json')).read_text())['chart']['result'][0]
  q=x['indicators']['quote'][0]
  return {datetime.fromtimestamp(t,ZoneInfo('America/New_York')).date().isoformat():(o/c*a,a) for t,o,c,a in zip(x['timestamp'],q['open'],q['close'],x['indicators']['adjclose'][0]['adjclose'])if c and a}
 px={s:series(s)for s in ['NVDA','AVGO','SMH','QQQ','SPY']}
 a=read('nav');days=[r['day']for r in a]
 rows=[]
 for d in ['2025-01-27','2025-01-28','2025-01-29','2025-01-31','2025-02-05','2025-02-06','2025-02-25','2025-05-05','2025-05-08']:
  i=days.index(d)
  for n in (1,5,10,21,63):
   stop=days[i+n-1]
   for s,q in px.items():
    z=q[d][0];ts=[q[y][1]/z-1 for y in days[i:i+n]]
    rows.append(dict(open=d,n=n,end=stop,symbol=s,close_vs_prev=q[d][1]/q[days[i-1]][1]-1,ret=ts[-1],min_close=min(ts),max_close=max(ts)))
   for s in ['sector','weekly','swing']:
    z=float(a[i][s+'_hold_open']);ts=[float(v[s+'_hold'])/z-1 for v in a[i:i+n]]
    rows.append(dict(open=d,n=n,end=stop,symbol=s,close_vs_prev=float(a[i][s+'_hold'])/float(a[i-1][s+'_hold'])-1,ret=ts[-1],min_close=min(ts),max_close=max(ts)))
 save('comparators',rows)
 graph=[]
 i=days.index('2025-01-24')
 for r in a[i:days.index('2025-06-06')+1]:
  d=r['day'];row=dict(day=d,**{k:q[d][1]/q[days[i]][1]-1 for k,q in px.items()})
  for mode in ['hold','cash','slow','allegation','blend','freeProbe','buyerPulse','pulse','freshProbe','fast']:
   for s in ('sector','weekly','swing'):
    k=s+'_'+mode;row[k]=float(r[k])/float(a[i][k])-1
  graph.append(row)
 save('event_path',graph)
 for s in ('NVDA','AVGO','SMH','QQQ','SPY','sector','weekly','swing'):
  print(s,*[round(100*r['ret'],2) for r in rows if r['open']=='2025-01-29'and r['symbol']==s])
def transfer():
 a=read('after');rows=[]
 for port in ('sector','swing','weekly'):
  for mode in ('pulse','freshProbe','slow','fast','blend'):
   for label,date in [('all','2024-12-25'),('later','2025-06-07')]:
    x=[r for r in a if r['n']=='21'and r['side']=='in'and r['port']==port and r['rule']==mode and r['open']>=date]
    for role in ('partial','full','all'):
     y=[r for r in x if role=='all'or (float(r['target'])==1)==(role=='full')]
     if y:rows.append(dict(account=port,rule=mode,span=label,role=role,n=len(y),negative=sum(float(r['underlying'])<0 for r in y),gain=st.mean(float(r['underlying'])for r in y),relative=st.mean(float(r['excess'])for r in y),min10=sum(float(r['worst'])<-.10 for r in y)))
 save('transfer',rows)
if __name__=='__main__':audit();benchmark();transfer()
