"""Optional local cross-check. Public feed only, without advisor or trading records."""
import datetime as dt, json, sqlite3, pathlib, urllib.parse
dev=pathlib.Path(__file__).resolve().parents[2]
where=dev/'evaluation/g15-l2'
db=sqlite3.connect((dev.parent/'evaluation/g13/watch.sqlite').as_uri()+'?mode=ro&immutable=1',uri=True)
cut=json.loads((where/'scan.json').read_text())['cut']
start=(dt.datetime.fromisoformat(cut)-dt.timedelta(days=7)).isoformat()
rows=[]
for body,observed in db.execute("""SELECT s.body,s.observed FROM signals s
WHERE s.observed BETWEEN ? AND ? AND json_extract(s.body,'$.source')='feed'
AND NOT EXISTS(SELECT 1 FROM signals n WHERE n.prior=s.id AND n.observed<=?)""",(start,cut,cut)):
 x=json.loads(body)
 u=urllib.parse.urlsplit(x['url'])
 if u.scheme!='https' or not u.hostname or u.username or u.password:continue
 if not all(x.get(k) and dt.datetime.fromisoformat(x[k])<=dt.datetime.fromisoformat(cut) for k in ['time','available']):continue
 rows.append(dict(url='https://'+u.hostname+u.path,title=x['title'],symbols=x.get('symbols',[]),at=observed,source='feed'))
db.close()
with (where/'headlines.json').open('x') as out:json.dump(rows,out)
print(len(rows))
