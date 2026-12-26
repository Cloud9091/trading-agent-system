"""Conservative text enrichment. Preserve each source's own timestamp and original tier."""
import csv,gzip,hashlib,json,datetime as dt,sqlite3,os,subprocess,sys,shutil
from collections import Counter,defaultdict
from sample import HERE,schedule
from stage import ET,rows,ordering,day_at,midnight
from player import safeurl,evidence
from restore import days
from snapshot import digest
V=HERE/'data/v2'
ROOT=V/'shards'
def stamp(value):
    d=dt.datetime.fromisoformat(value)
    if not d.tzinfo:raise ValueError('timezone')
    return int(d.timestamp())+int(d.microsecond>0)
def build():
    if ROOT.exists():raise FileExistsError('already frozen')
    batches=defaultdict(list)
    raw=Counter()
    for path in sorted((V/'sources').glob('*.gz')):
        data=json.load(gzip.open(path,'rt'))
        if path.name.startswith('cc-'):
            name,records=data
            for t,url,h,summary,b,identifier,i,j in records:
                body=(summary+'\n'+b).strip()
                if body and identifier and safeurl(url) and day_at(stamp(t)) in days:
                    batches[day_at(stamp(t))].append([stamp(t),0,'warc',h,url,body,[name,identifier,i,j],t])
        elif path.name.startswith('wire-'):
            if not data.get('modified') or not data.get('published') or not data.get('body'):
                raw['undated']+=1
                continue
            t=max(stamp(data[x]) for x in ('marker','published','modified'))
            if day_at(t) in days:
                batches[day_at(t)].append([t,2,'wire',data['title'],data['url'],data['body'],
                           'modified '+data['modified'],data['published']])
        elif path.name.startswith('sec-') and day_at(data[0]) in days:
            batches[day_at(data[0])].append(data)
    tmp=V/'shards-building'
    tmp.mkdir()
    stats={}
    def ident(r):return (r[0],safeurl(r[4]),r[2])
    for day in sorted(days):
        old=rows(day,level=2)
        seen={ident(r) for r in old if r[5]}
        extra=[]
        for row in sorted(batches.get(day,[]),key=ordering):
            key=ident(row)
            if key in seen:
                raw['duplicate']+=1
                continue
            extra.append(row);seen.add(key)
        path=tmp/(day+'.gz')
        path.write_bytes(gzip.compress(json.dumps(extra,ensure_ascii=False).encode(),mtime=0))
        stats[day]=dict(new=len(extra),sources=Counter(x[2] for x in extra),before=sum(bool(r[5]) for r in old),
                        sha=digest(path))
    (tmp/'summary.json').write_text(json.dumps(dict(stats=stats,excluded=raw),indent=2))
    tmp.rename(ROOT)
    print('eligible days',len(stats),'new',sum(v['new'] for v in stats.values()),raw,flush=True)
def additions(day):
    dst=ROOT/(day+'.gz')
    if not dst.is_file():return []
    return json.load(gzip.open(dst,'rt'))
def attach(folder,k):
    with sqlite3.connect(folder/'inputs.db') as db:
        # Explicit append after the frozen source id range. Keep original ids and pagination logic.
        start=dt.date.fromisoformat(schedule(k)['sessions'][0])
        end=dt.date.fromisoformat(schedule(k)['sessions'][-1])
        for i in range(-2,(end-start).days+1):
            d=str(start+dt.timedelta(days=i))
            for row in additions(d):
                t,lev,src,h,u,b,_,_=evidence(row)
                db.execute('insert into news(t,source,h,url,body,lev) values(?,?,?,?,?,?)',(t,src,h,u,b,lev))
    if sys.platform=='darwin':
        subprocess.run(['cp','-c',str(V/(k+'-enriched.db')),str(folder/'fresh.db')],check=True)
    else:shutil.copyfile(V/(k+'-enriched.db'),folder/'fresh.db')
    os.replace(folder/'fresh.db',folder/'prefix.db')
if __name__=='__main__':build()
