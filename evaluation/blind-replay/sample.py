from quotes import *
import hashlib
def names():
 out={}
 for k in ('mid','small'):
  p=list(json.load(open('data/'+k+'.json'))['query']['pages'].values())[0]['revisions'][0]
  t=p['slots']['main']['*'].split('id="constituents"',1)[-1].split('|}',1)[0]
  pool={}
  for row in t.split('|-')[2:]:
   r=[x.lstrip('|').strip()for x in row.strip().splitlines()if x.startswith('|')]
   if len(r)<4:continue
   m=re.search(r'Symbol\|([A-Z.]+)\}\}',r[0],re.I)
   if not m:continue
   s=m[1].replace('.','-')
   def clean(x):return re.sub(r'\[\[(?:[^|\]]+\|)?(.+?)\]\]',r'\1',x.replace('style="border-color:inherit;" |','')).strip()
   if s not in next(iter(members().values())):pool[s]=(k,clean(r[2]),clean(r[3]),clean(r[1]))
  h=lambda s:hashlib.sha256(('20241224-'+s).encode()).hexdigest()
  print(k,len(pool))
  for s in sorted(pool,key=h)[:125]:out[s]=pool[s]
 return out
if __name__=='__main__':
 d=names()
 Path('extra.txt').write_text(' '.join(sorted(d)))
 with open('extra.csv','w')as f:
  w=csv.writer(f);w.writerow(['symbol','class','sector','industry','name'])
  for s,v in sorted(d.items()):w.writerow([s,*v])
 print(len(d))
