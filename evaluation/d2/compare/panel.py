"""Build a new, local observation from existing public price archives only."""
import shutil,csv,datetime as dt,json,hashlib,re,os
from pathlib import Path
os.umask(0o077)
work=Path(__file__).resolve().parent
base=work.parents[4]/'blind-replay'
out=work.parent/'next/inputs'
out.mkdir(exist_ok=True,parents=True)
for filename in ['articles.jsonl','observation.json','radar.db']:
    dst=out/filename
    if not dst.exists():shutil.copyfile(work.parent/'inputs'/filename,dst)
home=out.parent/'home'
home.mkdir(exist_ok=True)
if not (home/'config.json').exists():
    (home/'config.json').write_text(json.dumps(dict(discovery=dict(strategies=['swingNext','swing'],discoveryPlan=dict(reviewBatches=1)))))
panel={}
for row in csv.DictReader((base/'coverage.csv').open()):
    s=row['symbol']
    if not re.fullmatch(r'[A-Z.-]{1,10}',s): continue
    file=base/'prices'/(s+'.json')
    if not file.exists():continue
    chart=json.loads(file.read_bytes())['chart']['result']
    if not chart:continue
    a=chart[0]
    if not a.get('timestamp') or a['meta']['symbol']!=s:continue
    block=a['indicators']
    data=block['quote'][0]
    bars={}
    for t,p,c,v in list(zip(a['timestamp'],block['adjclose'][0]['adjclose'],data['close'],data['volume']))[-75:]:
        d=dt.datetime.fromtimestamp(t,dt.timezone.utc).date().isoformat()
        if p and c and v and p>0 and v>0:bars[d]=[p,round(c*v)]
    if bars:panel[s]=dict(industry=row['industry'],bars=bars)
raw=json.dumps(panel,separators=(',',':')).encode()
digest=hashlib.sha256(raw).hexdigest()
f=out/(digest+'.json')
if not f.exists():f.write_bytes(raw)
with (out/'panel.json').open('x') as stream:
    json.dump(dict(received=dt.datetime.now(dt.timezone.utc).isoformat(),digest=digest),stream)
print(len(panel),sum(bool(v['industry']) for v in panel.values()),max(max(i['bars'])for i in panel.values()))
