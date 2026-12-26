"""One-shot queue for the preselected windows. Restart this entry point after interruption."""
from night import N,HERE,digest,save,read
from pathlib import Path
import os,sys,time,subprocess,datetime as dt,shutil,fcntl,traceback
def now():return dt.datetime.now().astimezone().isoformat(timespec='seconds')
def state(status,**details):
    entry=dict(time=now(),pid=os.getpid(),status=status,**details)
    save(N/'status.json',entry)
    print(entry,flush=True)
def space():
    free=shutil.disk_usage(N).free//2**20
    try:level=int(subprocess.check_output(['/usr/sbin/sysctl','-n','kern.memorystatus_vm_pressure_level']))
    except (ValueError,subprocess.SubprocessError):level=1
    return free,level
def room():
    while True:
        free,level=space()
        if free>=7500 and level==1:return
        state('waiting for memory or disk',MiB=free,pressure=level)
        time.sleep(120)
def start(k):
    folder=N/k
    if folder.exists() and not (folder/'ready').exists():
        folder.rename(N/f'incomplete-{k}-{time.time_ns()}')
    with (N/(k+'.log')).open('a') as log:
        print(now(),'start',file=log,flush=True)
        return subprocess.Popen([sys.executable,'-B','-u','night.py','play',k],cwd=HERE,stdout=log,stderr=subprocess.STDOUT)
def pair(keys):
    while True:
        pending=[k for k in keys if not (N/k/'done').exists()]
        if not pending:break
        room()
        state('running',windows=pending)
        workers={k:start(k) for k in pending}
        try:rc={k:p.wait() for k,p in workers.items()}
        finally:
            for p in workers.values():p.wait()
        for k,n in rc.items():
            if n not in (0,75):raise RuntimeError('runner failed '+k)
        if 75 in rc.values():
            delayed=[k for k,n in rc.items() if n==75]
            refusals=sum(1 for k in delayed for _ in (N/k/'interruptions').glob('*/limits.jsonl'))
            if any('authentication' in (N/k/'limits.jsonl').read_text() for k in delayed):raise RuntimeError('account authentication required')
            if refusals>=8:raise RuntimeError('provider quota persists')
            wait=3600 if refusals<2 else 7200
            state('provider quota wait',windows=delayed,retry_after_seconds=wait)
            time.sleep(wait)
    for k in keys:
        if (N/k/'score.json').is_file():continue
        room()
        state('auditing',window=k)
        with (N/(k+'.audit.log')).open('a') as log:
            subprocess.run([sys.executable,'-B','-u','night_score.py',k],cwd=HERE,stdout=log,stderr=subprocess.STDOUT,check=True)
def run():
    if (N/'complete').exists():return
    lock=(N/'lock').open('a')
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    files=[HERE/name for name in ('night.py','night_score.py','night_queue.py','sample.py','measure.py','run.py','inputs.py','audit_search.py','compare.mjs','history.py')]+[N/'protocol.json']
    seal={p.name:digest(p) for p in files}
    if not (N/'seal.json').exists():save(N/'seal.json',seal)
    assert read(N/'seal.json')==seal
    try:
        for keys in ('AB','CD','EF','GH','IJ','KL'):
            assert all(digest(p)==seal[p.name] for p in files)
            if keys=='IJ':
                assert all((N/k/'score.json').exists() for k in 'ABCDEFGH')
                subprocess.run([sys.executable,'-B','night_score.py'],cwd=HERE,check=True)
                assert (N/'phase2.json').exists()
            pair(keys)
        subprocess.run([sys.executable,'-B','night_score.py'],cwd=HERE,check=True)
        for phase,expected in [(2,8),(3,4)]:
            s=read(N/f'phase{phase}.json')['totals']
            assert s['windows']==expected and s['absent']==s['different']==0
        (N/'complete').touch()
        state('complete')
    except BaseException as e:
        state('stopped',reason=str(e)[:260])
        raise
if __name__=='__main__':run()
