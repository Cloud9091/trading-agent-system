"""Portable frozen replay runner. One independent ledger per window. No live timers."""
from sample import HERE,schedule,draw
from inputs import build
from snapshot import bind_calendar,digest
from variants import BASE,change,copy
from run import run
import datetime as dt,os,json,sys,shutil,subprocess,time,hashlib,sqlite3
from pathlib import Path
from history import Prefix,midnight
from stage import ET
N=BASE/'overnight'
CAP=1_000_000
T=N/'frozen'
CFG=Path('evaluation/g13/experts/config.json')
LOGS=['ticks.csv','operations.jsonl','models.jsonl','children.jsonl','issues.jsonl','calls.jsonl','reads.jsonl','limits.jsonl']
def read(p):return json.loads(p.read_text())
def save(p,v):
    tmp=p.with_suffix(p.suffix+'.tmp')
    tmp.write_text(json.dumps(v,ensure_ascii=False,indent=2))
    tmp.replace(p)
def hashes(root):
    return {str(p.relative_to(root)):digest(p) for p in root.rglob('*') if p.is_file() and 'evaluation' not in p.relative_to(root).parts}
def frozen():
    src=BASE/'v2/discovery/A'
    assert (src.parent/'validated').is_file()
    assert hashes(src/'runtime')==read(src/'manifest.json')['variant']
    assert not T.exists()
    shutil.copytree(src/'runtime',T,ignore=shutil.ignore_patterns('evaluation','__pycache__'))
    h=T/'discovery/hybrid'
    plan=h/'ops/plan.mjs'
    shutil.copy(BASE/'reference/discovery/hybrid/ops/plan.mjs',plan)
    bind_calendar(plan)
    profile=h/'memory/research.json'
    save(profile,{**read(profile),'tokenCap':CAP})
    # Handle the older wire representation on the statement branch only.
    # Never fill absent coverage metadata, or relax statement facts / sources / cutoff.
    schema=T/'dist/data/tauric/openapi.json'
    spec=read(schema)
    defs=spec['components']['schemas']
    statement=defs['SecStatementResponse']
    for key in ['lineage','continuity_coverage']:statement['required'].remove(key)
    registrants=statement['properties']['registrants']
    assert registrants['items']['$ref'].endswith('/FinancialsRegistrantCoverage')
    coverage=json.loads(json.dumps(defs['FinancialsRegistrantCoverage']))
    for key in ['facts_pending','concepts_pending']:coverage['required'].remove(key)
    registrants['items']=coverage
    save(schema,spec)
    # Record the provider refusal without retaining prompts, account IDs or error text.
    change(h/'runtime/codex.mjs','    if (code !== 0 || !last || failed)\n      throw Error(','''    if ((code !== 0 || !last || failed) && /limit|quota|429|auth|sign in|login|401/i.test(failure))
      Sim.log("limits.jsonl", {type:/auth|sign in|login|401/i.test(failure)?"authentication":"quota"});
    if (code !== 0 || !last || failed)
      throw Error(''')
    files=hashes(T)
    old=read(src/'manifest.json')['variant']
    delta=sorted(k for k,v in files.items() if old.get(k)!=v)
    assert len(delta)==4 and old.keys()==files.keys(),delta
    config=read(BASE/'A/runtime'/CFG)
    config.pop('exports',None)
    save(N/'expert-config.json',config)
    windows=draw()
    assert len(set(sum(windows.values(),[])))==120
    selection={k:hashlib.sha256(json.dumps(s).encode()).hexdigest() for k,s in windows.items()}
    save(N/'protocol.json',dict(selection=selection,code=files,delta=delta,cap=CAP,
        expert=digest(N/'expert-config.json'),parent=digest(src/'manifest.json'),
        score=['market_views','new cases','named cases','unique symbols','finance ok','matched claim',
               'critic watch/wait/reject','paths and revisions','expert calls','risk2','budget holds',
               'schedule gaps','future timestamps','replay mismatches','tokens','forward relative returns']))
    print('frozen',delta,flush=True)
def seed(k,p):
    if k in 'AB':copy(BASE/'v2'/(k+'.db'),p/'prefix.db')
    else:
        with Prefix(p/'prefix.db') as db:db.advance(midnight(schedule(k)['sessions'][0])-1)
def verify(k):
    p=N/k
    protocol=read(N/'protocol.json')
    m=read(p/'manifest.json')
    grid=schedule(k)
    assert m['protocol']==digest(N/'protocol.json')
    assert hashlib.sha256(json.dumps(grid['sessions']).encode()).hexdigest()==protocol['selection'][k]
    assert grid==read(p/'schedule.json')
    assert protocol['code']==hashes(p/'runtime')
    assert m['inputs']==digest(p/'inputs.db') and m['exports']==hashes(p/'exports')
    assert digest(N/'expert-config.json')==protocol['expert']
    assert read(p/'runtime'/CFG)=={**read(N/'expert-config.json'),'exports':str(p/'exports')}
def prepare(k):
    assert k in draw()
    if k in 'IJKL':assert (N/'phase2.json').exists()
    p=N/k
    p.mkdir()
    if k in 'AB':
        copy(BASE/k/'inputs.db',p/'inputs.db')
        shutil.copytree(BASE/k/'exports',p/'exports')
    else:build(k,workspace=N,source_config=N/'expert-config.json')
    shutil.copytree(T,p/'runtime')
    (p/'runtime'/CFG).parent.mkdir(parents=True)
    save(p/'runtime'/CFG,{**read(N/'expert-config.json'),'exports':str(p/'exports')})
    save(p/'schedule.json',schedule(k))
    save(p/'manifest.json',dict(protocol=digest(N/'protocol.json'),inputs=digest(p/'inputs.db'),exports=hashes(p/'exports')))
    verify(k)
    seed(k,p)
    (p/'ready').touch()
def snapshot(p,clock):
    tmp=p/'saving'
    if tmp.exists():shutil.rmtree(tmp)
    shutil.copytree(p/'runtime/evaluation',tmp/'evaluation')
    for name in LOGS:
        if (p/name).exists():shutil.copyfile(p/name,tmp/name)
    save(tmp/'restart.json',clock)
    old=p/'previous'
    if old.exists():shutil.rmtree(old)
    if (p/'checkpoint').exists():(p/'checkpoint').rename(old)
    tmp.rename(p/'checkpoint')
def recover(k,p):
    cp=p/'checkpoint'
    if not cp.exists():cp=p/'previous'
    clock=read(cp/'restart.json')
    dest=p/'interruptions'/str(time.time_ns())
    dest.mkdir(parents=True)
    (p/'runtime/evaluation').rename(dest/'evaluation')
    shutil.copytree(cp/'evaluation',p/'runtime/evaluation')
    for name in LOGS:
        if (p/name).exists():(p/name).rename(dest/name)
        if (cp/name).is_file():shutil.copyfile(cp/name,p/name)
    for suffix in ('','-journal','-wal','-shm'):
        (p/('prefix.db'+suffix)).unlink(missing_ok=True)
    seed(k,p)
    return clock
class Paused(Exception):pass
def play(k):
    p=N/k
    if not p.exists():prepare(k)
    assert (p/'ready').exists() and not (p/'done').exists()
    verify(k)
    days=set(schedule(k)['mid'].values())
    start=min(days)
    first=None
    if (p/'ticks.csv').exists():first=recover(k,p)
    else:snapshot(p,start)
    def check(clock):
        if (p/'limits.jsonl').exists():raise Paused('provider')
        if clock in days and clock>start and clock!=first:snapshot(p,clock)
    try:
        run(k,workspace=N,first=first,checkpoint=check)
    except Paused:
        print('provider pause',flush=True)
        return 75
    (p/'done').touch()
    return 0
if __name__=='__main__':
    op=sys.argv[1]
    if op=='freeze':frozen()
    elif op=='prepare':prepare(sys.argv[2])
    elif op=='play':sys.exit(play(sys.argv[2]))
    else:raise ValueError(op)
