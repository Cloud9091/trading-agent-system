"""Create independent prefix seeds for the same two pre-registered windows."""
from history import Prefix,HERE,schedule,midnight
from pathlib import Path
def prepare():
    base=HERE/'data/v2'
    base.mkdir(exist_ok=True)
    for k in 'AB':
        path=base/(k+'.db')
        with Prefix(path) as p:
            p.advance(midnight(schedule(k)['sessions'][0])-1)
            print(k,p.count,flush=True)
if __name__=='__main__':prepare()
