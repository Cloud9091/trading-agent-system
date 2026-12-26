"""Use the same prefix search, order and queries; replace the source partitions only."""
import sys,datetime as dt
from pathlib import Path
from supplement import V,ROOT,additions
import history,player,mcp_server
from stage import midnight,ordering,rows
from sample import schedule
def supplemented(day,feeds,level):
    base=rows(day,feeds=feeds,level=level)
    batch=base+[r for r in additions(day) if r[1]<=level]
    return sorted(batch,key=ordering)
def install():
    history.rows=player.rows=supplemented
def seed():
    install()
    for k in 'AB':
        with history.Prefix(V/(k+'-enriched.db')) as p:
            p.advance(midnight(schedule(k)['sessions'][0])-1)
            print(k,p.count,flush=True)
if __name__=='__main__':
    if sys.argv[1]=='prepare':seed()
    else:
        install()
        folder=Path(sys.argv[1])
        cut=int(dt.datetime.fromisoformat(sys.argv[2]).timestamp())
        mcp_server.DATA=folder
        with history.Prefix(folder/'prefix.db') as p:
            p.advance(cut)
            mcp_server.serve(p,cut)
