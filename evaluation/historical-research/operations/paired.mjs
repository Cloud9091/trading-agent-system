// Hold the AI's URLs and quotations fixed, change only the archived documents.
// Use the same verifier, clock, domain policy and document lookup, in a disposable copy.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync,mkdtempSync,cpSync,symlinkSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const base=fileURLToPath(new URL('./data/',import.meta.url));
const source=join(base,'v2/source');
const results={};
for (const k of ['A','B']) {
  const arms=[join(base,k),join(source,k)];
  const tallies=results[k]={};
  for (const [i,path] of arms.entries()) {
    const db=new DatabaseSync(join(path,'runtime/evaluation/g13/watch.sqlite'),{readOnly:true});
    const views=db.prepare('SELECT body FROM market_views ORDER BY cutoff').all().map(x=>JSON.parse(x.body));
    db.close();
    const scored=[];
    for(const other of arms){
      const tmp=mkdtempSync(join(source,'check-'));
      try{
        for (const name of ['inputs.db','prefix.db'])symlinkSync(join(other,name),join(tmp,name));
        const runtime=join(tmp,'runtime');
        for(const part of ['discovery','dist','specs','radar','transport.mjs']){
          cpSync(join(path,'runtime',part),join(runtime,part),{recursive:true});
        }
        const view=join(runtime,'discovery/hybrid/market/view.mjs');
        writeFileSync(view,readFileSync(view,'utf8')+'\nexport {trusted};\n');
        process.env.REPLAY_HOME=tmp;
        const {trusted}=await import(view);
        const {verify}=await import(join(runtime,'discovery/hybrid/documents.mjs'));
        const scores=[];
        for(const v of views){
          globalThis.Sim={now:()=>Date.parse(v.cut)};
          const checked=new Map();
          for(const x of v.news){
            const prior=checked.get(x.url);
            const p=prior?.status==='unavailable'?prior:await verify(x,true,trusted,v.cut.slice(0,10));
            checked.set(x.url,p);
            scores.push(p.status);
          }
        }
        scored.push(scores);
      } finally {rmSync(tmp,{recursive:true,force:true})}
    }
    const stored=views.flatMap(v=>v.news.map(x=>x.proof.status));
    const x=tallies[i?'new':'baseline']={total:stored.length,sameInputMismatch:0,original:0,added:0,gained:0,lost:0};
    for(const [idx,status] of stored.entries()){
      const a=scored[0][idx]==='match',b=scored[1][idx]==='match';
      x.sameInputMismatch+=Number(scored[i][idx]!==status);
      x.original+=Number(a);x.added+=Number(b);x.gained+=Number(!a&&b);x.lost+=Number(a&&!b);
    }
  }
}
console.log(results);
writeFileSync(join(source,'paired.json'),JSON.stringify(results));
