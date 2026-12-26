"""A single chronological reader of publications, votes and close observations. No prices for tomorrow."""
import sys,math,statistics,json,hashlib
from collections import deque
MODES='hold cash fast slow allegation volume balance demand story pulse buyerPulse blend freeProbe freshProbe'.split()
def enc(obj):return json.dumps(obj,ensure_ascii=False,sort_keys=True,separators=(',',':'))
class Risk:
 def __init__(self,variant='raw'):
  self.sp=[1.];self.sectors=[];self.t=-1;self.state=dict.fromkeys(MODES,1)
  self.delay=None;self.variant=variant;self.risk='';self.closed=True;self.case=False
  self.notes={};self.reset()
 def reset(self):
  self.recent=deque(maxlen=7);self.buyers=set();self.traces=set();self.stop=False;self.revoked=set();self.reports={}
 def step(self,p):
  d=p['d'];b=p['bar'];self.t+=int(bool(b))
  if p['shock']:
   self.risk=d;self.reset();self.closed=False
   self.case=any(kind=='shock' for _,_,kind in p['docs'])
   for k in MODES:
    if k!='hold':self.state[k]=0
  docs=[r for r in p['docs']if r[2]!='shock'];feedback=p['feedback']
  if self.variant=='lag':
   z=(docs,feedback,p['file'])
   docs,feedback,files=self.delay or ([],[],[]);self.delay=z
  else:files=p['file']
  if self.variant=='noClaim':docs=[r for r in docs if r[2]!='allegation']
  if self.variant=='noUser':feedback=[]
  if self.variant=='strict':feedback=[r for r in feedback if r[4]=='R1']
  if self.variant=='noLater':docs=[r for r in docs if r[2]!='later']
  if self.variant.startswith('drop_'):feedback=[r for r in feedback if r[1]!=self.variant[5:]]
  after=bool(self.risk and d>self.risk)
  self.recent.append(feedback if after and self.case else [])
  users={u:(i,g,x)for window in self.recent for i,g,u,x,_,_ in window}
  weak=[g for i,g,x in users.values()if x=='weak'];ok=[g for i,g,x in users.values()if x=='ok']
  volume=len(set(weak))>=2 and len(weak)>=3
  balance=volume and len(weak)>len(ok)
  warn=False
  if after:
   for firm,end,growth in files:
    if end>self.risk:self.reports[firm]=growth
   for ident,source,kind in docs:
    if kind=='warning':warn=True
    if not self.case:continue
    if kind=='budget':self.buyers.add(source)
    if kind in ('allegation','cost_scope'):self.traces.add(kind)
  claim='allegation'in self.traces
  demand=len(self.buyers)>=2
  story=len(self.traces)+int(balance)>=2
  fresh=sum(v>=.2 for v in self.reports.values())>=2
  if b:
   self.sp.append(self.sp[-1]*b['spy']);self.sectors.append(b['sector']+1)
  green=bool(b and not p['live'] and len(self.sp)>=50 and self.sp[-1]>statistics.fmean(self.sp[-50:])and b['up']>=.50 and math.prod(self.sectors[-21:])>max(1,self.sp[-1]/self.sp[-22]))
  rebound=bool(b and b['bounce'])
  danger=warn or bool(b and b['fall'])
  if after and not p['live'] and rebound:self.state['fast']=1
  if after and not self.closed:
   # A price shock on the first exit day cannot liquidate a probe that has never been opened.
   if danger:
    self.revoked.update(k for k in ('pulse','freshProbe','buyerPulse','blend') if self.state[k]>0)
    self.stop=bool(self.revoked)
   if self.case:
    for k,v in [('allegation',claim),('volume',volume),('balance',balance),('demand',demand),('story',story)]:
     if v:self.state[k]=1
   for k,gate in [('pulse',True),('freshProbe',fresh),('buyerPulse',self.case and demand),('blend',self.case and demand and story),('freeProbe',self.case and demand and story)]:
    if k in self.revoked or (danger and k!='freeProbe'):self.state[k]=0
    elif rebound and gate:self.state[k]=1/3
   if green:
    self.closed=True
    for k in MODES:
     if k not in ('cash','fast'):self.state[k]=1
  return dict(day=d,trigger=p['shock'],episode=self.risk,case=self.case,docs=[x[0]for x in docs],n_weak=len(weak),n_ok=len(ok),n_mixed=len(users)-len(weak)-len(ok),threads=len(set(weak)),claim=claim,volume=volume,balance=balance,story=story,demand=demand,customers=sorted(self.buyers),reports=sum(v>=.2 for v in self.reports.values()),bounce=rebound,green=green,danger=danger,stop=self.stop,bar=bool(b),state=self.state.copy())
def run(source,dest,variant='raw',until=None):
 h=b'';model=Risk(variant)
 for line in source:
  p=json.loads(line);r=model.step(p)
  h=hashlib.sha256(h+line.encode()+enc(r).encode()).digest()
  print(enc(dict(r,hash=h.hex())),file=dest,flush=True)
  if r['day']==until:break
if __name__=='__main__':run(sys.stdin,sys.stdout,*sys.argv[1:])
