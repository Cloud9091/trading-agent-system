"""Exploratory second pass, separate from the locked original."""
from collections import deque,defaultdict
from math import prod
import re,gzip,sys,json,hashlib,csv
from engine import topics,emerging
eff=re.compile(r'\b(?:cheap\w*|low[- ]cost|costs?|efficien\w*|fewer|less compute|lower price|at a fraction|on a budget)\b',re.I)
exposed=re.compile(r'\b(?:stocks?|shares?|chip\w*|semi[- ]?conductors?|gpus?|servers?|hardware|datacenters?|data centers?|spending|capex|infrastructure)\b',re.I)
harm=re.compile(r'\b(?:threat\w*|fall\w*|cut\w*|plung\w*|disrupt\w*|drop\w*|sink\w*|sell.off|crash\w*|rout|tumble\w*|hurt|hit|wipe\w*|fear\w*|slump\w*|loss\w*|cancel\w*|down)\b',re.I)
stop=set('cheaper cheap costs efficient efficiency technology infrastructure semiconductor chips shares stocks spending servers companies business building markets market economy energy government stock research startup million software hardware could demand revenue price company cutting learning financial billion industry datacenter compute computing coming models'.split())
class Link:
 def __init__(self):
  self.buf=deque(maxlen=35);self.last=deque(maxlen=7);self.active=set();self.risk=False
  self.spy=[];self.group=[];self.back=1.;self.buyers=set();self.vendor=False;self.robust=1.
 def step(self,news,bar,notes):
  self.buf.append(topics(news));self.last.append(news)
  links={};heads=sum(self.last,[])
  for w,n,_,m in emerging(self.buf):
   if w in stop:continue
   token=re.compile(r'\b'+re.escape(w)+r'\b',re.I)
   cluster=[h for h in heads if token.search(h)]
   a=[h for h in cluster if eff.search(h)]
   b=[h for h in cluster if exposed.search(h) and harm.search(h)]
   if a and b and len(set(a+b))>=2:links[w]=[a[0],next((h for h in b if h!=a[0]),b[0])]
  trig=bool(links) and not self.active
  self.active=set(links)
  if trig:self.risk=True
  for kind,entity in notes:
   if kind=='external':self.back=self.robust=0.
   if kind=='buyer':self.buyers.add(entity)
   if kind=='supplier':self.vendor=True
  if bar:
   k,z,breadth,bounce=bar;self.spy.append(k);self.group.append(1+z)
   slow=prod(self.group[-10:])>max(1,prod(self.spy[-10:])) and breadth>=.5
   if self.risk and not links and bounce:self.risk=False
   if slow:
    self.robust=1.
    if len(self.buyers)>=2:self.back=1. if self.vendor else .5
  return dict(links=links,trigger=trig,link_exit=int(not self.risk),case10=self.back,fast10=self.robust)
def run():
 l=Link();notes=defaultdict(list)
 for r in csv.DictReader(open('case.csv')):notes[r['day']].append((r['role'],r['company']))
 with gzip.open('tape.gz','rt')as tape,open('orders.jsonl')as orders,open('extra_orders.jsonl','w')as out:
  for row,line in zip(tape,orders):
   d,p,_=json.loads(row);dd,_,v=json.loads(line);assert d==dd
   bar=(p['spy'],v['sector'],v['up'],v['rebound'])if 'sector'in v else None
   resp=l.step(p['news'],bar,notes[d])
   print(json.dumps([d,resp],ensure_ascii=False),file=out,flush=True)
if __name__=='__main__':run()
