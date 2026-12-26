"""Measure receipts only. Cached input is a subset, not another charge."""
import json,sqlite3,statistics,os
from pathlib import Path
os.umask(0o077)
here=Path(__file__).resolve().parent
records=[]
def add(group,label,u):
    i,o,c=u['input_tokens'],u['output_tokens'],u.get('cached_input_tokens',0)
    assert 0<=c<=i
    records.append(dict(group=group,label=label,total=i+o,input=i,cached=c,output=o,uncached_plus_output=i-c+o))
for arm in ('D2','next'):
    for f in sorted((here/'pred').glob('*-'+arm+'.json')):
        a=json.loads(f.read_text())
        add(('news-' if f.stem.startswith('news-') else '')+arm,f.stem,a['receipt']['usage'])
for exp in ['next','replica']:
    file=here.parent/exp/'records/watch.sqlite'
    if not file.exists():continue
    con=sqlite3.connect(file.as_uri()+'?mode=ro',uri=True)
    for k,state,body in con.execute('SELECT kind,status,usage FROM calls ORDER BY rowid'):
        if state!='ok':print('unmeasured',exp,k,state);continue
        add('online',exp+'-'+k,json.loads(body))
    con.close()
stats={}
for name in ['D2','next','news-D2','news-next','online','all']:
    rows=[r for r in records if r['group']==name or name=='all']
    if not rows:continue
    stats[name]={key:sum(x[key]for x in rows)for key in ['total','input','cached','output','uncached_plus_output']}
    stats[name].update(calls=len(rows),mean=round(statistics.mean(x['total']for x in rows)))
    print(name,stats[name])
(here/'usage.json').write_text(json.dumps(dict(summary=stats,records=records),indent=2))
