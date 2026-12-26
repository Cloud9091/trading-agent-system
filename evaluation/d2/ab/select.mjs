import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
process.env.TRADINGAGENTS_HOME=process.env.HOME=resolve('private');
delete process.env.DISCOVERY_LAB;
globalThis.fetch=async()=>{throw Error('offline')};
const old='../../../../baseline/discovery/hybrid',dev='../../../discovery/hybrid';
const {priceState}=await import(dev+'/strategies/swing.mjs');
const {selectCompanies}=await import(dev+'/market/discovery.mjs');
const {commit}=await import(dev+'/memory/delivery.mjs');
const {profile}=await import(dev+'/strategies/index.mjs');
const {init}=await import(old+'/experts/db.mjs');
const {analyze}=await import(old+'/experts/analysis.mjs');
const read=f=>JSON.parse(readFileSync(f));
const first=(l,n=3)=>[...new Set(l)].slice(0,n);
const all=readFileSync('weekly.jsonl','utf8').trim().split('\n').map(z=>{
 const {day,market,picks,px}=JSON.parse(z);
 const a=picks.previous,labels=Object.fromEntries(a.map(x=>[x,priceState({route:'event',price:px[x]})]));
 const sort=l=>[...l].sort((x,y)=>Number(labels[y]==='비교 대상 대비 소외')-Number(labels[x]==='비교 대상 대비 소외'));
 const kept=a.filter(x=>labels[x]!=='기존 강세');
 const arms={previous7:first(a,7),random7:first(picks.random,7),previous:first(a),skip:first(kept),lag:first(sort(a)),D2price:first(sort(kept)),random:first(picks.random),momentum:first(picks.momentum),rotate:first(picks.rotate)};
 return {day,market,arms,labels};
});
writeFileSync('full.json',JSON.stringify(all));
const cut='2000-06-01T23:30:00.000Z',recorded='2000-06-01T23:30:02.000Z';
const pairs=[];
for(const [i,s] of read('sample.json').entries()){
 if(!['G13','D2'].every(k=>existsSync('pred/'+i+'-'+k+'.json')))continue;
 const arm={},details=[],day=s.day,market=all.find(z=>z.day===day).market;
 const id=x=>{assert(s.aliases[x],x);return s.aliases[x]};
 for(const k of ['G13','D2']){
  const r=read('pred/'+i+'-'+k+'.json'),dir=k==='G13'?old:dev;
  assert.equal(r.input,createHash('sha256').update(s.feed).digest('hex'));
  assert.equal(r.receipt.searches,0); assert.equal(r.receipt.tools.length,0);
  const {journal}=await import(dir+'/memory/journal.mjs'),db=journal(':memory:');
  const {hash}=await import(dir+'/store.mjs'),{collect}=await import(dir+'/market/view.mjs');
  const body=await collect({...r,cut,prompt:'',prior:null},null,false);
  Object.assign(body,{recorded,promptHash:r.promptHash});
  const view={...body,id:hash(body)};
  db.run('INSERT INTO market_views VALUES(?,?,?,?,?,?)',view.id,cut.slice(0,10),cut,recorded,null,JSON.stringify(body));
  if(k==='G13'){
   init(db);
   await analyze(db,{cut:'2000-06-01T23:30:04.000Z',config:{sources:[]},run:()=>{throw Error('new invocation')}});
   const result=JSON.parse(db.get("SELECT body FROM expert_rounds WHERE kind='independent'").body).answer;
   const lead=first(result.ideas[0]?.symbols??[],2);
   arm.G13=lead.map(id);arm.G13news=first(view.news.flatMap(n=>n.symbols)).map(id);
  }else{
   const {accepted,excluded}=selectCompanies(r.answer.companies,view);
   arm.D2raw=first(r.answer.companies.map(x=>x.symbol)).map(id);
   const cases=accepted.map(x=>{
    const source=view.news.findLast(y=>y.url===x.sourceUrl),price=structuredClone(s.px[x.symbol]);
    if(x.leader&&s.px[x.leader]&&x.leader!==x.symbol)for(const n of [5,21])price[n].leader=price[n].spy-s.px[x.leader][n].spy;
    return {...x,source,origin:source.eventKey||source.url,event:source.headline,eventDate:source.date,price};
   });
   const out=commit(db,view,{view:view.id,cut,received:recorded,cases,excluded,findings:r.answer.findings,gaps:['replay'],questions:[]},profile(),recorded);
   arm.D2=out.top.map(x=>id(x.symbol));
   arm.D2news=first(view.news.flatMap(n=>n.symbols)).map(id);
   for(const x of [...out.ranked,...excluded])details.push({id:x.symbol?id(x.symbol):null,reason:x.reason,state:x.state,route:x.route});
  }
  db.close();
 }
 for(const k of ['G13','D2','D2raw'])arm[k+'1']=arm[k].slice(0,1);
 pairs.push({day,market,arms:arm,details});
 console.log(day,arm.G13.length,arm.D2raw.length,arm.D2.length,details.map(x=>x.reason));
}
writeFileSync('pairs.json',JSON.stringify(pairs));
