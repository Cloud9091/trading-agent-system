"""Run production fixtures on isolated files. Never start timers, model sessions or network."""
from sample import HERE,draw,schedule
from snapshot import digest
from snapshot import bind_calendar
from pathlib import Path
import json,shutil,sys,datetime as dt,subprocess,os,tempfile
def tests(arm=None):
    series=draw()
    assert len(series)==12 and len(set(sum(series.values(),[])))==120
    assert not set(series['A'])&set(series['B'])
    for key in 'AB':
        spec=schedule(key)
        assert len(spec['mid'])==14
        assert spec['end']-min(spec['mid'].values())==14*86400000
    base=HERE/'data'
    reference=base/'reference'
    for k in 'AB':
        manifest=json.loads((base/k/'manifest.json').read_text())
        for name,h in manifest['code'].items():assert digest(reference/name)==h,name
    if arm=="overnight":
        base=base/arm
    elif arm:
        assert arm in ('discovery','source','budget','replicate','joint')
        base=base/'v2'/arm
    fixtures=['trial','market','pulse','memory','experts','hybrid']
    def exercise(path,env,flag,name):
        command=['node','--no-warnings','--experimental-strip-types',*flag,'--test',*['discovery/hybrid/'+x+'.test.mjs' for x in fixtures]]
        with (base/(name+'.log')).open('w') as f:
            subprocess.run(command,env=env,cwd=path,stdout=f,check=True)
        print(name,(base/(name+'.log')).read_text().split('# pass ')[-1].splitlines()[0])
    with tempfile.TemporaryDirectory(dir=base) as tmp:
        tmp=Path(tmp)
        source=tmp/'reference'
        dest=tmp/'sim'
        for part in ['discovery','specs','dist','radar']:
            shutil.copytree(reference/part,source/part,ignore=shutil.ignore_patterns('state','*.sqlite*','*.db*','__pycache__','.env*'))
            shutil.copytree(base/'A/runtime'/part,dest/part)
        exercise(source,os.environ,[],'reference')
        for name in ('clock.mjs','transport.mjs'):shutil.copy(base/'A/runtime'/name,dest/name)
        # Static UTC fixture uses the original Dec dates, not January 2025.
        now=int(dt.datetime.fromisoformat('2026-12-24T15:10:01Z').timestamp()*1000)
        shutil.copy(base/'A/schedule.json',tmp)
        (tmp/'inputs.db').symlink_to((base/'A/inputs.db').resolve())
        env=dict(os.environ,REPLAY_HOME=str(tmp),REPLAY_AT=str(now))
        if arm=="overnight":
            # Both exhaustion tests must exceed the new cap. Leave assertions intact.
            limit=json.loads((dest/'discovery/hybrid/memory/research.json').read_text())['tokenCap']
            for module,n in [('trial',165000),('pulse',180000)]:
                test=dest/'discovery/hybrid'/(module+'.test.mjs')
                assert test.read_text().count('input: '+str(n))==1
                test.write_text(test.read_text().replace('input: '+str(n),'input: '+str(limit+n-160000)))
        fixture=dest/'discovery/hybrid/hybrid.test.mjs'
        # Only the transport event changes. Keep the failure checks and test explicit web rejection.
        s=fixture.read_text().replace('send("web_search");','''assert.throws(()=>send("web_search"),/disabled/);
  assert.throws(()=>s.push(JSON.stringify({type:"item.completed",item:{type:"mcp_tool_call",server:"unexpected",tool:"archive_read",status:"completed"}})),/forbidden/);
  s.push(JSON.stringify({type:"item.completed",item:{type:"mcp_tool_call",server:"history",tool:"archive_read",status:"failed"}}));
  assert.throws(()=>s.finish(schema,true,0),/no live/);
  s.push(JSON.stringify({type:"item.completed",item:{type:"mcp_tool_call",server:"history",tool:"archive_read",status:"completed"}}));''')
        fixture.write_text(s)
        # Original 7 pilot-only fixtures rely on the live opening boundary. Rebind the
        # fixture calendar but keep the copied claim, decide, worker and all host code.
        plan=dest/'discovery/hybrid/ops/plan.mjs'
        original=(source/'discovery/hybrid/ops/plan.mjs').read_text()
        plan.write_text(original.split('export function claim')[0]+'export function claim'+plan.read_text().split('export function claim')[1])
        exercise(dest,env,['--import','./clock.mjs'],'fixture-replay')
        shutil.copy(source/'discovery/hybrid/ops/plan.mjs',plan)
        bind_calendar(plan)
        subprocess.run(['node','--no-warnings','--experimental-strip-types','parity.mjs',str(plan)],cwd=HERE,check=True)
if __name__=='__main__':tests(*sys.argv[1:])
