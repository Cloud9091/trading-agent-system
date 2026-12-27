"""One optional, frozen public sample. Never import private tables or historical judgments."""
from pathlib import Path
from urllib.parse import urlsplit,urlunsplit
from datetime import datetime
import sqlite3,json,sys
src,dst=map(Path,sys.argv[1:])
db=sqlite3.connect(src.resolve().as_uri()+'?mode=ro&immutable=1',uri=True)
v=json.loads(db.execute("select body from market_views order by cutoff desc limit 1").fetchone()[0])
db.close()
cut=v['cut']
rows=[]
for n in v['headlines']['entries']:
 u=urlsplit(n['url'])
 if u.scheme!='https' or not u.hostname or u.username or u.password:continue
 if max(datetime.fromisoformat(n[k]) for k in ['available','time'])>datetime.fromisoformat(cut):continue
 rows.append(dict(url=urlunsplit(('https',u.hostname,u.path,'','')),title=n['title'],time=n['time']))
with dst.open('x') as f:json.dump(dict(cut=cut,headlines=rows),f,ensure_ascii=False)
print(cut,len(rows))
