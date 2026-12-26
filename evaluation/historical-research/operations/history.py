import os,sys,json,sqlite3,datetime as dt,shutil,bisect
from pathlib import Path
from sample import HERE,schedule
os.chdir(HERE.parent)
from stage import START,rows,day_at,midnight
from player import Player
import mcp_server

class Prefix(Player):
    def __init__(self,path):
        super().__init__('dated', START)
        self.db.close()
        if not path.exists():
            shutil.copy(Path(self.tmp.name)/'prefix.db',path)
        self.db=sqlite3.connect(path,timeout=30)
        self.db.executescript('PRAGMA cache_size=-30000;PRAGMA synchronous=NORMAL;CREATE TABLE IF NOT EXISTS mark(t INTEGER);CREATE INDEX IF NOT EXISTS urls ON doc(u);')
        self.count=self.db.execute('select coalesce(max(id),0) from doc').fetchone()[0]
        self.now=self.db.execute('select max(t) from mark').fetchone()[0] or self.now
        if self.count:
            if self.db.execute('select max(t) from doc').fetchone()[0]>self.now:
                raise RuntimeError('incomplete snapshot')
            self.active_day=day_at(self.now)
            self.pending=rows(self.active_day, feeds=self.feeds,level=self.level)
            self.pos=bisect.bisect_right([x[0] for x in self.pending],self.now)
    def advance(self,cut):
        if cut==self.now:return
        super().advance(cut)
        self.db.execute('insert into mark values(?)',(cut,))
        self.db.commit()
    def lookup(self,ident,long=False):
        hit=super().lookup(ident,True)
        if hit and not long:
            for k in ('provenance','text'):hit.pop(k)
        return hit
if __name__=='__main__':
    if sys.argv[1]=='prepare':
        for k in sys.argv[2:]:
            folder=HERE/'data'/k
            folder.mkdir(parents=True,exist_ok=True)
            with Prefix(folder/'prefix.db') as p:
                p.advance(midnight(schedule(k)['sessions'][0])-1)
                print(k,p.count,flush=True)
    else:
        folder=Path(sys.argv[1])
        cut=int(dt.datetime.fromisoformat(sys.argv[2]).timestamp())
        mcp_server.DATA=folder
        with Prefix(folder/'prefix.db') as p:
            p.advance(cut)
            mcp_server.serve(p,cut)
