from broker import *
def read(k):return list(csv.DictReader(open(k+'.csv')))
def pack():
 cal=read('calendar');chart=read('path')
 dates={r['day']:r for r in read('slow_nav')}
 changes={r['day']:int(r['state'])for r in read('slow_shifts')if r['strategy']=='link'}
 risk={r['day']:r for r in read('risk')}
 links={r['day']:r['word']for r in read('linked')}
 archive=[];phase=1;position=1;week='';size=None;new=[];owned=[];nav=[100]*4;today=0
 for r,(d,c,v)in zip(cal,(row for row in map(json.loads,open('orders.jsonl'))if row[0]>='2024-12-25')):
  assert d==r['day']
  if d in dates:
   position=phase;owned=[l[0]for l in new] if position else []
   nav=[round(float(dates[d][k]),7)for k in ('story_5_none','story_5_link','chips_5_none','chips_5_link')]
  if 'picks'in v:
   new=[];week=d;size=len(v['eligible'])
   for x in v['picks']['story']:
    a=v['scores'][x]['features']
    new.append([name(x),*[round(100*a[i],1) for i in (2,3,0)],round(a[7],2),', '.join(a[6])])
  phase=changes.get(d,phase)
  archive.append([d,week,size,new,owned,position,phase,links.get(d,''),r['titles'],r['sec'],nav,round(100*v['sector'],2)if d in risk else None,v.get('fall',False),r['hot']])
 return archive
if __name__=='__main__':
 data=json.dumps(pack(),ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c')
 Path('index.html').write_text(Path('template.html').read_text().replace('/*PAYLOAD*/',data))

