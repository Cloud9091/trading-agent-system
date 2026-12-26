from build import *
def pack():
 days=[r for r in map(json.loads,open('decisions.jsonl'))if '2025-01-24'<=r['day']<='2025-06-06']
 facts=list(csv.DictReader(open('evidence.tsv'),delimiter='\t'))
 moves=read('transactions')
 prices={r['day']:{k:round(float(v)*100,5)for k,v in r.items() if k!='day'}for r in read('event_path')}
 for r in days:
  d=r['day'];r['news']=[dict(src=x['source'],note=x['note'],url=x['url'])for x in facts if x['day']==d]
  r['price']=prices.get(d)
  r['fills']={a['rule']:float(a['target'])for a in moves if a['open']==d}
  r.pop('hash')
 return days
if __name__=='__main__':
 Path('index.html').write_text(Path('template.html').read_text().replace('/*DIARY*/',json.dumps(pack(),ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c')))
