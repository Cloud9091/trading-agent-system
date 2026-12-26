"""Second independent run, same public panel + a longer, fixed attention feed."""
import csv,json,os,datetime as dt,hashlib,shutil
from pathlib import Path
os.umask(0o077)
here=Path(__file__).resolve().parent
base=here.parent
dest=base/'replica'
if not dest.exists():
    shutil.copytree(base/'next/inputs',dest/'inputs')
    (dest/'home').mkdir()
    (dest/'home/config.json').write_text(json.dumps({'discovery':{'strategies':['swingNext','swing'],'discoveryPlan':{'ecosystem':{'breadth':True}}}}))
rows=[]
end=max(json.loads(line)['time'][:10] for line in (dest/'inputs/articles.jsonl').open())
for a in csv.DictReader((here.parents[4]/'swing-replay-2y/news.csv').open()):
    if 0<=(dt.date.fromisoformat(end)-dt.date.fromisoformat(a['day'])).days<=45:
        rows.append(dict(time=a['pub'],available=a['collected'],observed=a['collected'],title=a['title']))
data=json.dumps(rows,ensure_ascii=False,separators=(',',':'))
with (dest/'inputs/attention.json').open('x') as f:
    json.dump(dict(hash=hashlib.sha256(data.encode()).hexdigest(),data=data),f,ensure_ascii=False)
print('archive',len(rows))
