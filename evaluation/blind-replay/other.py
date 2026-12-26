from quotes import *
import hashlib
pool={r['Symbol']:r['Company Name'] for r in csv.DictReader(open('data/nasdaq.csv')) if r['Test Issue']=='N' and r['ETF']=='N' and 'common stock' in r['Security Name'].lower() and re.fullmatch('[A-Z]{1,5}',r['Symbol'])}
for s in set(next(iter(members().values()))+Path('extra.txt').read_text().split()):pool.pop(s,None)
sel=sorted(pool,key=lambda s:hashlib.sha256(('20241224-'+s).encode()).hexdigest())[:160]
Path('other_dl.txt').write_text(' '.join(sorted(set(sel)-set().union(*members().values()))))
with open('other.csv','w')as f:
 w=csv.writer(f);w.writerow(['symbol','class','sector','industry','name'])
 for s in sel:w.writerow([s,'other','','',pool[s]])
print(len(pool),len(sel))
