from pathlib import Path
import json,hashlib,collections,csv,re
here=Path(__file__).resolve().parent
dev=here.parents[2];base=dev.parent/'baseline';project=dev.parents[2];sim=project/'evaluation/regime-replay'
def sha(p):
 h=hashlib.sha256()
 with p.open('rb')as f:
  for b in iter(lambda:f.read(1048576),b''):h.update(b)
 return h.hexdigest()
def read(p):return json.loads(Path(p).read_text())
checks=0
for fn in ['inputs.sha256','decisions.sha256']:
 for row in (sim/fn).read_text().splitlines():
  h,p=row.split(maxsplit=1)
  if fn=='decisions.sha256' or p.startswith('../'):
   assert sha(sim/p)==h,p
   checks+=1
expected=read(dev.parent/'source.json')
history=[]
for p,h in expected.items():
 assert sha(base/p)==h
 if sha(project/p)!=h:
  assert p.startswith('docs/')and re.sub(r'\n> \*\*설계 이력\*\*.*?\n','',(project/p).read_text(),count=1)==(base/p).read_text(),p
  history.append(p)
jobs={p.name:sha(p)for p in (Path.home()/'Library/LaunchAgents').glob('*trading*.plist')}
assert jobs==read(dev.parent/'jobs.json')
assert len(history)==12
s=read('sample.json');P=read('pairs.json');tokens=0
assert len(s)==9 and len(P)==5
receipts=set()
for i,p in enumerate(P):
 assert p['day']==s[i]['day']
 for k in ('G13','D2'):
  r=read('pred/'+str(i)+'-'+k+'.json');q=r['receipt'];receipts.add((q['provider'],q['model'],q['experiment']))
  assert r['input']==hashlib.sha256(s[i]['feed'].encode()).hexdigest()
  assert not q['searches'] and not q['tools']
  tokens+=q['usage']['input_tokens']+q['usage']['output_tokens']
  for x in r['answer']['news']:
   assert x['url'].split('/')[-1] in s[i]['aliases']and x['url'].startswith('https://replay.invalid/')
assert len(receipts)==1
arr=[r for r in csv.DictReader(open('weeks.csv'))if r['n']=='21' and r['arm']=='previous']
assert len(arr)==96 and sum(int(x['bull'])for x in arr)==52
assert all(x['day']<x['fill']<=x['until'] for x in csv.DictReader(open('weeks.csv')))
assert all(x['complete']=='1' for x in csv.DictReader(open('picks.csv')))
result=dict(replay_checksums=checks,verified_sources=len(expected),historical_notices=len(history),unchanged_jobs=len(jobs),calls=2*len(P),searches=0,tools=0,total_tokens=tokens,weekly=101,mature21=len(arr),bull21=52,selected_price_gaps=0)
Path('audit.json').write_text(json.dumps(result,indent=2))
print(result)
