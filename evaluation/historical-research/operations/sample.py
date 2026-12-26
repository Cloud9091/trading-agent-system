"""Selection runs outside the model. No outcomes, keywords or portfolio paths."""
import csv, random, hashlib, json, datetime as dt
from pathlib import Path
import sys
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from player import FOMC_DAYS, EARLY, et
from stage import DAYS
SEED='g13-rolling-01'
def draw():
    with (HERE.parent/'data/benchmark/calendar.csv').open() as f:
        days=[x['day'] for x in csv.DictReader(f)]
    speeches=set(FOMC_DAYS)|{x[:10] for x in (HERE.parent/'bls.txt').read_text().splitlines()}
    rng=random.Random(SEED)
    taken=set()
    results={}
    def add(key,i):
        span=days[i:i+10]
        assert len(span)==10 and not taken.intersection(span)
        taken.update(span)
        results[key]=span
    for k,anchor in [('A','2025-01-27'),('C','2025-08-07'),('D','2026-04-01'),
                     ('E','2025-05-15'),('F','2026-06-25'),('G','2025-03-14')]:
        add(k,days.index(anchor)-rng.randrange(2,7))
    for k in ['B','H','I','J','K','L']:
        eligible=[i for i in range(len(days)-9) if not taken.intersection(days[i:i+10])
                  and (k!='B' or '2026-05-17'<=days[i]<='2026-11-30')
                  and (k not in 'BH' or not speeches.intersection(days[i:i+10]))]
        add(k,rng.choice(eligible))
    return results
def schedule(k):
    s=draw()[k]
    return dict(sessions=s,mid={d:et(d,0)*1000 for d in DAYS if s[0]<=d<=s[-1]},
                early=sorted(set(s)&EARLY),end=et(str(dt.date.fromisoformat(s[-1])+dt.timedelta(days=1)),0)*1000)
if __name__=='__main__':
    for k,s in sorted(draw().items()):
        print(k,s[0]+' '+s[-1] if k<'I' else hashlib.sha256(json.dumps(s).encode()).hexdigest())
