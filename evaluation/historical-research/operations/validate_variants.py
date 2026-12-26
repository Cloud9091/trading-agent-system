"""Independent schedule, source, MCP and decision comparisons. Does not call a model."""
from variants import HERE,BASE,V,digest,ARMS,schedule
from measure import measure
from audit_search import check
import json,sys,subprocess,sqlite3
def read(path):return json.loads(path.read_text())
def verify(arm,k):
    first=BASE/k
    path=V/arm/k
    m=read(path/'manifest.json')
    assert m['arm']==arm and m['baseline']==digest(first/'manifest.json')
    assert read(path/'schedule.json')==m['grid']==schedule(k)
    assert digest(first/'inputs.db')==m['inputs']
    assert digest(path/'inputs.db')==m.get('effectiveInputs',m['inputs'])
    if arm in ('joint','source'):
        shards=V/'shards'
        assert m['shards']==digest(shards/'summary.json')
        for day,meta in read(shards/'summary.json')['stats'].items():
            assert digest(shards/(day+'.gz'))==meta['sha']
    def exports(x):
        return {p.relative_to(x):digest(p) for p in (x/'exports').rglob('*') if p.is_file()}
    assert exports(path)==exports(first)
    expected=set()
    if arm in ('joint','budget'):expected.update(['allocate.mjs','market/scan.mjs','experts/analysis.mjs','memory/journal.mjs','search.mjs'])
    if arm in ('joint','discovery'):expected.update(['discovery-stage.mjs','research.mjs','search.mjs','report.mjs'])
    hashes={**m['code'],**m['changes'],**{s:m['transport'][s] for s in ('driver.mjs','clock.mjs','transport.mjs')}}
    delta={p for p in hashes.keys()|m['variant'].keys() if hashes.get(p)!=m['variant'].get(p)}
    assert delta=={'discovery/hybrid/'+p for p in expected},delta
    for name,h in m['variant'].items():
        assert digest(path/'runtime'/name)==h,name
    for name,h in hashes.items():assert digest(first/'runtime'/name)==h,name
    return sorted(delta)
def audit(arm):
    assert arm in ARMS
    if arm in ('source','joint'):
        import enriched
        enriched.install()
    for k in 'AB':
        path=V/arm/k
        assert (path/'done').exists()
        print(k,verify(arm,k),flush=True)
        check(k,workspace=path.parent)
        s=measure(k,True,workspace=path.parent)
        print(k,s['states'],s['calls'],s['audit'],flush=True)
    subprocess.run(['node','--no-warnings','--experimental-strip-types','compare.mjs',arm],cwd=HERE,check=True)
    (V/arm/'validated').touch()
if __name__=='__main__':
    if '--files' in sys.argv:
        for k in 'AB':print(k,verify(sys.argv[1],k))
    else:audit(sys.argv[1])
