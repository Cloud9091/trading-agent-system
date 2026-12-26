"""Inspect one ET day; hindsight sections are explicitly opt-in. Uses only local files."""
from pathlib import Path
import argparse,os,datetime as dt,csv,sqlite3
os.chdir(Path(__file__).resolve().parent)
import backtest as b
from features import *
def view():
 a=argparse.ArgumentParser()
 a.add_argument('day',type=dt.date.fromisoformat)
 a.add_argument('--kind',choices=['sec','nvidia','nasa','calendar','world','policy','fed','rss','rates','move'])
 a.add_argument('--symbol',default='')
 a.add_argument('--all',action='store_true')
 a.add_argument('--links',action='store_true')
 a.add_argument('--context',action='store_true',help='include retrospective chronology and calendar, not primary signals')
 a.add_argument('--mode',choices=b.arms,default='early')
 x=a.parse_args();day=x.day.isoformat()
 if not START<=day<=END:a.error('Allowed dates '+START+' through '+END)
 db=sqlite3.connect('file:history.sqlite?mode=ro',uri=True)
 q='select kind,symbol,tag,title,ref from event where day=?';p=[day]
 if x.kind:q+=' and kind=?';p.append(x.kind)
 if x.symbol:q+=' and symbol=?';p.append(x.symbol.upper())
 if not x.context:q+=" and kind not in ('world','calendar')"
 rows=db.execute(q+' order by kind,symbol,title',p).fetchall();db.close()
 print(day,'ET · 장 마감 이후 | 열람 자료',len(rows),'건',dict(co.Counter(r[0]for r in rows)))
 for k,s,t,title,ref in rows[:None if x.all else 18]:
  print(k,s,t,title,ref if x.links else '')
 print('선택한 날까지 확정한 기록만 표시. 당일 이후 가격과 정산 손익은 생략.')
 prev=[r for r in csv.DictReader(open('holdings.csv',encoding='utf-8-sig'))if r['arm']==x.mode and r['date']<=day]
 if prev:
  z=prev[-1];print('기본 시작일 계좌',z['date'],x.mode,round(100*float(z['nav']),2),z['holdings'] or '현금')
 if x.mode=='random':return
 # Reconstruct the next candidate ranking (before portfolio filters) from data up to this day.
 i=bisect.bisect_right(cal,day)
 if i>last:print('관측 종료');return
 import features
 source=features.setupinfo
 features.setupinfo=lambda:tuple(co.defaultdict(list,{idx:[z for z in rows if (z[0] if key==0 else z['date'])<=day]for idx,rows in ob.items()if idx<=i})for key,ob in enumerate(source()))
 features.last=i
 # Only compute through the decision step. Current session t data is not used by any signal.
 f,shock,br,d10=features.makedata()[0][i]
 for m in (['spread','growth'] if x.mode=='mixed' else ['spread'if x.mode=='defense'else x.mode]):
  rank={s:b.calc(v,m)for s,v in f.items()if v['adv']>=5000000}
  rank={s:v for s,v in rank.items()if v is not None}
  print('예비 조사 순위',m,'· 주문과 구별 | 직전 장',cal[i-1],'· 시장 경보',shock)
  for s in sorted(rank,key=lambda s:(-rank[s],s))[:10]:
   z=f[s];print(s,z['group'],z['profit'],round(rank[s],3),z['directdesc'] if m in ('early','confirm')else z['desc']if m not in ('momentum','noevent')else '')
if __name__=='__main__':view()
