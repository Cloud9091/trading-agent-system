import {readFileSync,existsSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {selectCompanies} from '../../../discovery/hybrid/market/discovery.mjs'
import {prepareDecision} from '../../../discovery/hybrid/market/decision.mjs'
import {journal} from '../../../discovery/hybrid/memory/journal.mjs'
import {commit} from '../../../discovery/hybrid/memory/delivery.mjs'
import {profile} from '../../../discovery/hybrid/strategies/index.mjs'
import {hash} from '../../../discovery/hybrid/store.mjs'
import {collect} from '../../../discovery/hybrid/market/view.mjs'
process.umask(0o077)
globalThis.fetch=()=>{throw Error('offline')}
const read=f=>JSON.parse(readFileSync(f))
const cut='2000-06-01T23:30:00.000Z',received='2000-06-01T23:30:02.000Z',pairs=[]
for(const prefix of existsSync('headlines.json')?['','news-']:['']){
for(const [i,s] of read(prefix?'headlines.json':'../ab/sample.json').entries()){
 if(!existsSync("pred/"+prefix+i+"-next.json")||!existsSync("pred/"+prefix+i+"-D2.json"))continue
 const arms={},detail={}
 for(const arm of ["D2","next"]){
 const r=read("pred/"+prefix+i+"-"+arm+".json"),answer=r.answer
 assert.equal(r.input,s.hash)
 assert.equal(r.receipt.searches,0)
 assert.equal(r.receipt.tools.length,0)
 const body=await collect({...r,cut,prompt:"",prior:null},null,false)
 const view={...body,recorded:received,id:hash(body)}
 const {accepted,excluded}=selectCompanies(answer.companies,view)
 const cases=accepted.filter(x=>s.aliases[x.symbol]).map(x=>{
 if(prefix){
 const titles=JSON.parse(s.feed).headlines[x.symbol]??[]
 for(const e of x.evidence){
 const match=e.quote.length>=18&&e.url==="https://replay.invalid/"+x.symbol&&titles.some(v=>v.includes(e.quote))
 e.proof={status:match?"headline":"unavailable"}
 }
 }
 const source=view.news.findLast(n=>n.url===x.sourceUrl)
 const price=structuredClone(s.px[x.symbol])
 if(x.leader&&x.leader!==x.symbol&&s.px[x.leader])for(const n of [5,21])price[n].leader=price[n].spy-s.px[x.leader][n].spy
 return {...x,source,origin:source.eventKey||source.url,event:source.headline,eventDate:source.date,price}
 })
 const packet={view:view.id,cut,received,cases,excluded,findings:answer.findings,gaps:["replay"],questions:[]}
 const map=rows=>[...new Set(rows.map(x=>s.aliases[x.symbol]).filter(Boolean))].slice(0,3)
 arms[arm+'Raw']=map(answer.companies)
 for(const strategy of arm==='next'?['swing','swingNext']:['swing']){
 const db=journal(':memory:')
 db.run('INSERT INTO market_views VALUES(?,?,?,?,?,?)',view.id,cut.slice(0,10),cut,received,null,JSON.stringify(view))
 const engine=profile({strategies:[strategy]})
 const input=strategy==='swing'?packet:prepareDecision(db,view,answer,{prices:{},groups:[],articles:[]},packet,engine.plan.discoveryPlan)
 const out=commit(db,view,input,engine,received)
 const key=arm==='next'&&strategy==='swing'?'nextOldRank':arm
 arms[key]=map(out.top)
 detail[key]={fields:out.fieldCalls?.length,paths:input.next?.graph.paths.length,excluded:excluded.length,reasons:out.ranked.map(x=>x.reason)}
 db.close()
 }
 }
 if(prefix){
 const match=pairs.find(row=>row.day===s.day)
 for(const [name,v] of Object.entries(arms))match.arms[prefix+name]=v
 for(const [name,v] of Object.entries(detail))match.detail[prefix+name]=v
 }else pairs.push({day:s.day,arms,detail})
}
}
writeFileSync('pairs.json',JSON.stringify(pairs))
console.log('paired',pairs.length)
