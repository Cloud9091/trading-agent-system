"""Retrospective supply check. Does not change a model query or pass a keyword into a run."""
from supplement import additions,V,days,stamp
from measure import matching,lines
from sample import schedule
from player import evidence
from stage import ET,rows,day_at
import datetime as dt,json,sqlite3
from collections import Counter
def audit(k):
    spec=schedule(k)
    start=spec['sessions'][0]
    low=str(dt.date.fromisoformat(start)-dt.timedelta(days=7))
    selected=sorted(d for d in days if low<=d<=spec['sessions'][-1])
    out=Counter()
    seen=set()
    at=int(dt.datetime(2025,1,27,8,15,tzinfo=ET).timestamp())
    for d in selected:
        for group,batch in [('original',rows(d,level=2)),('added',additions(d))]:
            for r in batch:
                if group=='added':
                    assert r[5] and day_at(r[0])==d
                    if r[2]=='warc':assert stamp(r[-1])==r[0]
                    if r[2]=='wire':assert r[0]>=max(stamp(r[-1]),stamp(r[6][9:]))
                    seen.add(tuple(evidence(r)[:6]))
                if d>=start:
                    out[group+'Records']+=1
                    out[group+'Bodies']+=bool(r[5])
                    if k=='A' and at-86400<=r[0]<=at and matching([r[3],r[5]]):
                        out[group+'Mention24']+=1
                        out[group+'Extract24']+=bool(r[5])
    p=V/'source'/k
    if (p/'done').exists():
        db=sqlite3.connect((p/'prefix.db').as_uri()+'?mode=ro',uri=True)
        distinct=set()
        for clock,scope,name,args,_ in lines(p/'calls.jsonl'):
            if name!='archive_read':continue
            if not args.get('id','').startswith(scope+'-D'):continue
            key=args['id'].split('-D')[-1]
            hit=db.execute('SELECT t,lev,src,h,u,b FROM doc WHERE id=?',(key,)).fetchone()
            if not hit or hit[0]>stamp(clock):continue
            if hit in seen:
                out['readsOfAdded']+=1
                distinct.add(key)
        out['distinctAddedRead']=len(distinct)
        db.close()
    return dict(out)
if __name__=='__main__':
    data={k:audit(k) for k in 'AB'}
    print(data)
    (V/'coverage.json').write_text(json.dumps(data,indent=2))
