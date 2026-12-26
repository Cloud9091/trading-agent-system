"""Offline adapters. No outcome files. Strict availability at the reader, including exports."""
import gzip,json,datetime as dt,sqlite3,sys,os
from pathlib import Path
from sample import HERE,schedule
from stage import rows,ET
from player import EARLY,et,evidence
ROOT=HERE.parents[5]
def build(k,*,workspace=None,source_config=None):
    if k not in tuple('ABCDEFGHIJKL') or (workspace is None and k not in ('A','B')):raise ValueError('unknown window')
    path=(workspace or HERE/'data')/k
    if (path/'runtime').exists():raise FileExistsError('frozen runtime')
    cfg=schedule(k)
    start,last=map(dt.date.fromisoformat,[cfg['sessions'][0],cfg['sessions'][-1]])
    os.chdir(HERE.parent)
    path.mkdir(parents=True,exist_ok=True)
    db=sqlite3.connect(path/'inputs.db')
    db.executescript('''
    DROP TABLE IF EXISTS news; DROP TABLE IF EXISTS bars;
    CREATE TABLE news(id INTEGER PRIMARY KEY,t INTEGER,source TEXT,h TEXT,url TEXT,body TEXT,lev INTEGER);
    CREATE TABLE bars(t INTEGER,symbol TEXT,day TEXT,close REAL,basis TEXT);
    CREATE INDEX feed ON news(t);CREATE INDEX docurl ON news(url);
    CREATE INDEX barsby ON bars(symbol,t); CREATE INDEX closing ON bars(t);
    ''')
    for i in range(-2,(last-start).days+1):
        day=str(start+dt.timedelta(days=i))
        for x in rows(day,level=2):
            t,lev,src,h,u,b,ref,pub=evidence(x)
            db.execute('insert into news(t,source,h,url,body,lev) values(?,?,?,?,?,?)',(t,src,h,u,b,lev))
    def insert(day,symbol,price,basis):
        if day<=str(last):
            db.execute('insert into bars values(?,?,?,?,?)',(et(day,780 if day in EARLY else 960),symbol,day,price,basis))
    with gzip.open('data/benchmark/visible.gz','rt') as f:
        for line in f:
            day,items=json.loads(line)
            if day>str(last):break
            for symbol,v in items.items():
                if v[0]:insert(day,symbol,v[0],'relative')
    with sqlite3.connect((ROOT/'radar/state/radar.db').as_uri()+'?mode=ro',uri=True) as rd:
        for sym,d,c in rd.execute('select * from prices where day<=?',(str(last),)):
            insert(d,sym,c,'radar')
    db.commit()
    print(k,db.execute('select count(*) from news').fetchone(),db.execute('select count(*) from bars').fetchone(),flush=True)
    db.close()
    directory=path/'exports'
    directory.mkdir(exist_ok=True)
    raw=Path.home()/'investment-agent-system/data'
    sys.path.insert(0,str(raw.parent/'src'))
    from news_narrative_agent.data_ingestion import historical_day as hist,source_bundles as sb
    sources=json.loads((source_config or ROOT/'evaluation/g13/experts/config.json').read_text())['sources']
    total=0
    with sb.read_view(raw):
        for i in range(-5,(last-start).days+2):
            day=str(start+dt.timedelta(days=i))
            src=raw/'raw/news_narrative_sources'/(day+'.json')
            if not src.exists():continue
            out=[]
            for r in hist.read_payload(src):
                if r.get('source') not in sources:continue
                try:
                    published,seen=[dt.datetime.fromisoformat(r[x]) for x in ('published_at','collected_at')]
                    if not published.tzinfo or not seen.tzinfo or seen<published:continue
                except (ValueError,KeyError,TypeError):continue
                out.append({key:r[key] for key in ('source','external_id','url','text','summary','published_at','collected_at','quality_flag','withdrawn','related_posts','images') if key in r})
            (directory/src.name).write_text(json.dumps(out))
            total+=len(out)
    print(k,'archived',total)
if __name__=='__main__':
    for k in sys.argv[1:]:build(k)
