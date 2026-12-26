import csv,gzip,json,hashlib
from collections import defaultdict,Counter
from pathlib import Path
from sample import load
P=Path('../blind-replay')
def save(file,rows):
 if rows:
  with open(file+'.csv','w')as f:
   w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
def read(p):return list(csv.DictReader(open(p+'.csv')))
def build():
 labels={}
 for line in open('labels.tsv'):
  idx,label,model,task,note=line.strip().split(' ',4);assert idx not in labels;labels[idx]=(label,model,task,note)
 items=load()
 if Path('annotation_lock').exists():
  assert Path('annotation_lock').read_text()==hashlib.sha256(Path('reviews.csv').read_bytes()).hexdigest()
 else:Path('annotation_lock').write_text(hashlib.sha256(Path('reviews.csv').read_bytes()).hexdigest())
 votes=defaultdict(list);sources=defaultdict(list);files=defaultdict(list);rows=[]
 for r in items:
  a,m,k,n=labels.get(r['idx'],('skip','','','비교 판정 보류'))
  rows.append(dict(day=r['day'],id=r['id'],thread=r['thread'],user=r['user'],verdict=a,variant=m,task=k,note=n,source='https://news.ycombinator.com/item?id='+r['id']))
  if a in ('weak','ok','mixed'):votes[r['day']].append([r['id'],r['thread'],r['user'],a,m,k])
 save('verdicts',rows)
 print('reviews',Counter(r['verdict']for r in rows))
 for r in csv.DictReader(open('evidence.tsv'),delimiter='\t'):sources[r['day']].append([r['id'],r['source'],r['role']])
 for r in csv.DictReader((P/'buyer.csv').open()):
  files[r['day']].append([r['sym'],r['end'],float(r['value'])/float(r['prior'])-1])
 count=0
 with gzip.open(P/'tape.gz','rt')as f,open(P/'orders.jsonl')as a,open(P/'extra_orders.jsonl')as b,open('packets.jsonl','w')as dest:
  for tape,v,u in zip(f,a,b):
   d,p,_=json.loads(tape);dd,_,v=json.loads(v);de,u=json.loads(u);assert d==dd==de
   if not p['live']:continue
   count+=1
   bar=None
   if p['spy']:bar=dict(spy=p['spy'],sector=v['sector'],up=v['up'],bounce=v['rebound'],fall=v['fall'])
   print(json.dumps(dict(d=d,bar=bar,shock=u['trigger'],live=bool(u['links']),docs=sources[d],feedback=votes[d],file=files[d]),separators=(',',':')),file=dest)
 assert count==730
if __name__=='__main__':build()
