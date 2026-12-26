import {createInterface} from 'node:readline';
import {writeFileSync} from 'node:fs';
import {universe} from '../../../radar/prices.mjs';
import {followers} from '../../../discovery/hybrid/market/followers.mjs';
import {scanContext} from '../../../discovery/hybrid/market/discovery.mjs';
import {journal} from '../../../discovery/hybrid/memory/journal.mjs';
const db=journal(':memory:'),results=[],rss=[];
globalThis.fetch=()=>{throw Error('offline')};
for await(const line of createInterface({input:process.stdin})){
 const {day,market,cut,prices,articles,codes,industries}=JSON.parse(line);
 const ids=(v,n)=>[...new Set(v.map(x=>codes[x]).filter(Boolean))].slice(0,n);
 const arms={};
 const groups=universe.map(g=>({...g,members:g.members.filter(s=>codes[s])}));
 for(const [name,list] of Object.entries({theme:groups,industry:industries.map((members,i)=>({members,group:'theme',name:String(i)}))})){
  const routes=followers(prices,cut,list);
  const input={groups:list,prices,articles,routes,meta:{received:cut}};
  const {themes,news}=scanContext(db,input,cut,{enabled:['event','follower','revival']});
  for(const key of ['leader','follower'])for(const n of [3,7])arms[name+'-'+key+n]=ids(themes.map(z=>z[key]),n);
  if(name==='theme'&&day>='2026-05-28'){
   const syms=news.flatMap(q=>q.clues.map(m=>m.symbol));
   rss.push({day,market,articles:articles.length,questions:news.length,audit:news.map(z=>[z.url,z.clues.map(x=>x.symbol)]),arms:{rss3:ids(syms,3),rss12:ids(syms,12)}});
  }
 }
 results.push({day,market,arms});
}
if(results.length!==101)throw Error('incomplete');
db.close();
writeFileSync('routes.json',JSON.stringify(results));
writeFileSync('rss.json',JSON.stringify(rss));
console.log(results.length,rss.length);
