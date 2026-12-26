"""One process per lane. Minutes accelerate only when both previous tasks have finished."""
import sys,os,time,subprocess,shutil,json,select,datetime as dt
from sample import HERE
from stage import ET
def run(k, *, workspace=None, server=None, checkpoint=None, first=None):
    if k not in tuple('ABCDEFGHIJKL') or (workspace is None and k not in ('A','B')):raise ValueError('unknown window')
    folder=(workspace or (HERE/'data'))/k
    schedule=json.loads((folder/'schedule.json').read_text())
    clock=first or min(schedule['mid'].values())
    env=dict(HOME=str(HERE.home()),PATH='/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin',
             LANG='en_US.UTF-8',REPLAY_HOME=str(folder),REPLAY_PYTHON=sys.executable,
             REPLAY_SERVER=str(server or (HERE/'history.py')),REPLAY_AT=str(clock))
    if 'TMPDIR' in os.environ:env['TMPDIR']=os.environ['TMPDIR']
    ticks=(folder/'ticks.csv').open('a' if first else 'x')
    err=(folder/'worker.log').open('a')
    workers={}
    pending={}
    try:
        for lane in ['pulse','research']:
            workers[lane]=subprocess.Popen([shutil.which('node'),'--no-warnings','--experimental-strip-types','driver.mjs',lane],cwd=folder/'runtime',env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=err,text=True)
            if lane=='pulse' and not first:
                workers[lane].stdin.write(str(clock)+'\n')
                workers[lane].stdin.flush()
                t=int(workers[lane].stdout.readline())
                print(lane,clock,t,sep=',',file=ticks)
        while clock<schedule['end']:
            if checkpoint and not pending:
                ticks.flush() if clock%3600000==0 else None
                checkpoint(clock)
            if clock%3600000==0:
                print(k,dt.datetime.fromtimestamp(clock/1000,ET).isoformat(),flush=True)
                ticks.flush()
            for lane,p in workers.items():
                if clock==min(schedule['mid'].values()) and lane=='pulse' and not first:continue
                if lane in pending:
                    print(lane,clock,'busy',sep=',',file=ticks)
                    continue
                p.stdin.write(str(clock)+'\n')
                p.stdin.flush()
                pending[lane]=(clock,time.monotonic())
            clock+=60000
            while pending:
                timeout=max(0,max(start+(clock-at)/1000-time.monotonic() for at,start in pending.values()))
                ready,_,_=select.select([workers[l].stdout for l in pending],[],[],timeout)
                if not ready:break
                for l in list(pending):
                    if workers[l].stdout in ready:
                        value=int(workers[l].stdout.readline())
                        print(l,pending.pop(l)[0],value,sep=',',file=ticks)
        for l,(at,_) in pending.items():print(l,at,int(workers[l].stdout.readline()),sep=',',file=ticks)
        ticks.flush()
        if checkpoint:checkpoint(clock)
    finally:
        for p in workers.values():p.stdin.close()
        for p in workers.values():
            if p.wait()!=0:print('worker exited',p.returncode)
        ticks.close()
        err.close()
if __name__=='__main__':
    for k in sys.argv[1:]:run(k)
