// Pure numerical replay. A shared constituent is a search hint, never a business relationship.
import {createInterface} from 'node:readline'
import {writeFileSync,readFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {universe} from '../../../radar/prices.mjs'
import {followers,relative} from '../../../discovery/hybrid/market/followers.mjs'
import {observeAll,panelFor} from '../../../discovery/hybrid/market/attention.mjs'
import {selectHints} from '../../../discovery/hybrid/market/leads.mjs'
import {peerCandidates} from '../../../discovery/hybrid/market/universe.mjs'
import {discoveryPlan} from '../../../discovery/hybrid/strategies/index.mjs'
import {priceState} from '../../../discovery/hybrid/strategies/swing.mjs'
globalThis.fetch=()=>{throw Error("offline")}
process.umask(0o077)
const plan=discoveryPlan(),results=[],original=JSON.parse(readFileSync("../ab/routes.json"))
for await(const line of createInterface({input:process.stdin})){
 const {day,market,cut,prices,amounts,codes,industries}=JSON.parse(line)
 const theme=universe.map(g=>({...g,members:g.members.filter(s=>codes[s])})).filter(g=>g.group==="theme")
 const groups=[...theme,...Object.entries(industries).map(([name,members])=>({id:"industry:"+name,name,members,group:"industry"}))]
 const input={prices,groups,amounts,articles:[]}
 const a=followers(prices,cut,theme)
 const b=peerCandidates(input,cut)
 const choose=industry=>selectHints({industry,theme:a,recheck:[],publicEvent:[]},plan).themes
 const mix=choose(b)
 const obs=observeAll(panelFor(input,cut,{edges:[]}))
 const byName=new Map(obs.map(x=>[x.name,x]))
 const linked=new Set(a.slice(0,7).flatMap(x=>[x.leader,x.follower]))
 const degree=x=>byName.get(x.theme).members.filter(s=>linked.has(s)).length
 const cross=[...b].sort((x,y)=>degree(y)-degree(x))
 const priority=x=>{
 const o=byName.get(x.theme)
 return Number(o.flow===true&&!o.concentrated&&!o.lead)
 }
 const order=rows=>[...rows].sort((x,y)=>priority(y)-priority(x))
 const c=choose(cross),d=order(c)
 const feature=x=>{
 const p=relative(prices,cut,x.follower,x.leader,byName.get(x.theme).members)
 const state=priceState({price:p,route:"follower"})
 return [Number(state!=="기존 강세"),priority(x),Number(state==="비교 대상 대비 소외"),Number(p[5].spy>0)]
 }
 const e=d.map(x=>({...x,w:feature(x)})).sort((x,y)=>y.w.join("").localeCompare(x.w.join("")))
 const arms={}
 for(const [key,rows] of Object.entries({A:a,B:mix,C:c,D:d,E:e,industry:b})){
 for(const n of [3,7])arms[key+n]=[...new Set(rows.slice(0,n).map(x=>codes[x.follower]).filter(Boolean))]
 }
 const ref=original.find(x=>x.day===day)
 assert.deepEqual(arms.A7,ref.arms['theme-follower7'])
 assert.deepEqual(arms.industry7,ref.arms['industry-follower7'])
 const peers=obs.filter(x=>x.group==="industry"&&x.lead!==null)
 const eligible=peers.filter(x=>!x.lead).sort((x,y)=>y.rel[20]-x.rel[20]||x.fieldId.localeCompare(y.fieldId))
 const attention=[...eligible].sort((x,y)=>Number(y.flow&&!y.concentrated)-Number(x.flow&&!x.concentrated))
 const names=rows=>rows.slice(0,2).map(x=>x.name)
 results.push({day,market,arms,fields:{strength:names(eligible),flow:names(attention)},eligible:peers.map(x=>x.name)})
}
assert.equal(results.length,101)
writeFileSync("predictions.json",JSON.stringify(results))
console.log('weekly',results.length,'two original candidate lists match')
