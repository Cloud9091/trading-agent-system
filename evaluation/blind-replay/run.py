"""Advance one ET calendar day, flush the resulting order before advancing."""
import csv,json,gzip,sys,hashlib,subprocess
from pathlib import Path
def encode(v):return json.dumps(v,ensure_ascii=False,separators=(',',':')).encode()
def main(stop=None):
 conditional={};customer=set();supplier=False;state=1.;hit=False
 for r in csv.DictReader(open('case.csv')):conditional.setdefault(r['day'],[]).append(r)
 tag='prefix' if stop else 'orders'
 chain=b''
 with subprocess.Popen([sys.executable,'-I','engine.py'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,bufsize=-1)as job,open(tag+'.jsonl','wb')as dest, gzip.open('tape.gz','rt')as tape:
  for n,line in enumerate(tape):
   d,p,execution=json.loads(line)
   # No trading dates or future price paths go to the worker.
   packet=encode(p)
   job.stdin.write(packet+b"\n");job.stdin.flush()
   reply=job.stdout.readline()
   if not reply:raise RuntimeError(d)
   v=json.loads(reply)
   for r in conditional.get(d,[]):
    if r['role']=='external':state=0.;hit=True
    if r['role']=='buyer':customer.add(r['company'])
    if r['role']=='supplier':supplier=True
   if v.get('rebound')and len(customer)>=2:state=1. if supplier else .5
   v.update(case=state,hold_cash=0. if hit else 1.)
   if 'rebound' in v:
    if not hit:fast=1.
    elif any(r['role']=='external' for r in conditional.get(d,[])):fast=0.
    elif v['rebound']:fast=1.
    v.update(fast=fast)
   chain=hashlib.sha256(chain+packet+encode(v)).digest()
   dest.write(encode([d,chain.hex(),v])+b'\n');dest.flush()
   if stop and d==stop:break
  job.stdin.close()
  assert job.wait()==0
 print(tag,n+1,d,chain.hex())
if __name__=='__main__':main(*sys.argv[1:])
