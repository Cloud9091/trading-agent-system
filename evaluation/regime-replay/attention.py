from wiki import *
import collections,gzip,hashlib,statistics as st,sys
def create():
 title={}
 for row in listings()['slots']['main']['*'].split('id="constituents"')[-1].split('|}',1)[0].split('|-')[2:]:
  m=re.search(r'Symbol\|([A-Z.]+)\}\}.*?\[\[([^|\]]+)',row,re.I|re.S)
  if m:title[m[1].replace('.','-')]=m[2].split('#')[0]
 meta={r['id']:r for r in csv.DictReader(open('../blind-replay/coverage.csv'))}
 amounts=collections.defaultdict(list)
 for line in gzip.open('../blind-replay/tape.gz','rt'):
  d,p,t=json.loads(line)
  if p['live']:break
  for x,*_,v in p['rows']:amounts[x].append(v)
 sectors=collections.defaultdict(list)
 for x,r in meta.items():
  s=r['symbol']
  if r['class']=='large' and s in title and len(amounts[x])>=20:sectors[r['sector']].append((st.mean(amounts[x][-20:]),s,title[s]))
 print(len(title),len(sectors))
 with open('audience.csv','w')as f:
  w=csv.writer(f);w.writerow('sector symbol title method'.split());seen=set()
  for sec,values in sorted(sectors.items()):
   distinct=[]
   for a,s,t in sorted(values,reverse=True):
    if t not in seen:distinct.append((s,t));seen.add(t)
   rest=sorted(distinct[7:],key=lambda a:hashlib.sha256(('20241224-'+a[0]).encode()).hexdigest())
   for j,(s,t)in enumerate(distinct[:7]+rest[:3]):w.writerow([sec,s,t,'turnover'if j<7 else 'sample'])
def fetch():
 for r in csv.DictReader(open('audience.csv')):
  z=views(r['title']);print(r['symbol'],len(z['items'])if z else 'na',flush=True)
if __name__=='__main__':create() if len(sys.argv)==1 else fetch()
