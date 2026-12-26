"""Copy only previously public market observations, never any portfolios, prompts or model outputs."""
import json, os, sqlite3, datetime, pathlib, hashlib
from contextlib import closing
os.umask(0o077)
root=pathlib.Path(__file__).resolve().parents[3]
project=root.parents[2]
assert (project/'evaluation/g13-design-20261226/development').resolve()==root
target=root/'evaluation/d2/inputs'
target.mkdir(mode=0o700,parents=True,exist_ok=True)
assert target.resolve()==target
def source(path):
    return closing(sqlite3.connect((project/path).as_uri()+'?mode=ro', uri=True,timeout=1))
def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')
start=now()
with source('radar/state/radar.db') as s, closing(sqlite3.connect(target/'radar.db')) as t:
    t.execute('create table prices(symbol text,day text,close real,primary key(symbol,day))')
    t.executemany('insert into prices values(?,?,?)',s.execute('select symbol,day,close from prices where close>0 and day<? order by day,symbol',(start[:10],)))
    t.commit()
    print(t.execute('select min(day),max(day),count(*),count(distinct symbol) from prices').fetchone())
with source('evaluation/g13/watch.sqlite') as s, (target/'articles.jsonl').open('x') as f:
    count=0
    for ts,body in s.execute("select observed,body from signals where observed<=? and json_extract(body,'$.source')='feed' order by observed,rowid",(start,)):
        x=json.loads(body)
        if not x.get('url','').startswith('https://'):continue
        item={k:x.get(k) for k in ('title','url','time','available','publisher','articleId','symbols')}
        f.write(json.dumps(dict(item,observed=ts),ensure_ascii=False)+'\n')
        count+=1
end=now()
out=dict(start=start,received=end,articles=count,files={})
for name in ['articles.jsonl','radar.db']:
    p=target/name
    out['files'][name]=hashlib.sha256(p.read_bytes()).hexdigest()
    p.chmod(0o400)
(target/'observation.json').write_text(json.dumps(out,indent=2))
print(out)
