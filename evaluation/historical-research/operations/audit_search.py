"""Recompute every MCP reply on a clean Player prefix, from source partitions alone."""
from sample import HERE
import os,sys,datetime as dt,hashlib,json,time
os.chdir(HERE.parent)
from player import Player
from stage import START
class Check(Player):
    def lookup(self,key,long=False):
        r=super().lookup(key,True)
        if r:
            assert dt.datetime.fromisoformat(r['visible']).timestamp()<=self.now
            if not long:
                del r['provenance'],r['text']
        return r

def check(key,watch=False,*,workspace=None):
    folder=(workspace or (HERE/'data'))/key
    with Check('dated',START) as p,(folder/'calls.jsonl').open() as f,(folder/'audit.jsonl').open('w') as output:
        while True:
            pos=f.tell()
            line=f.readline()
            if not line.endswith('\n'):
                if not watch or (folder/'done').exists():break
                f.seek(pos)
                time.sleep(4)
                continue
            clock,scope,name,args,digest=json.loads(line)
            assert scope==p.scope
            cut=int(dt.datetime.fromisoformat(clock).timestamp())
            if p.now!=cut:p.advance(cut)
            result=p.ask(dict(op=name[8:],**args))
            raw=json.dumps(result,ensure_ascii=False)
            equal=hashlib.sha256(raw.encode()).hexdigest()==digest
            hits=result.get('hits',result.get('same_path',result.get('tentative',[])))
            if name=='archive_read':hits=[result['document']] if result['document'] else []
            print(json.dumps([clock,name,equal,len(hits),sum(bool(h.get('text')) for h in hits)]),file=output,flush=True)
if __name__=='__main__':check(sys.argv[1],'--watch' in sys.argv)
