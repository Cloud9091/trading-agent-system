// One-shot read-only US snapshot. Only the developer's local, ignored directory gets rows.
import {universe} from '../../radar/prices.mjs'
import {mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
const dir=new URL('../../evaluation/g15-toss/',import.meta.url)
mkdirSync(dir,{recursive:true,mode:0o700})
const file=new URL('market.json',dir)
// Probes chosen before this query, not definitions of industry membership or winners.
const panels=[
 ['169','반도체','NVDA AMD ALAB CRDO'],
 ['173','반도체장비','AMAT LRCX KLAC FORM'],
 ['85','우주항공','RKLB LUNR RDW ASTS'],
 ['109','태양광에너지','FSLR ENPH NXT ARRY'],
 ['91','전력에너지','CEG VST TLN VRT'],
 ['31','의료','ISRG TEM GH RXRX']
]
const base=[...new Set(universe.flatMap(x=>x.members))]
if(process.argv.includes('--fetch')&&!existsSync(file)){
 const {vault}=await import('../../../scripts/toss/vault.mjs')
 const t=vault('token')
 if(!(t?.expires>Date.now()+120000))throw Error('No valid cache. Never refresh.')
 const snap={base,panels,sets:{},ranks:{},meta:[],times:[]}
 async function get(path){
  await new Promise(r=>setTimeout(r,800))
  const r=await fetch('https://openapi.tossinvest.com/api/v1/'+path,{redirect:'error',headers:{Authorization:'Bearer '+t.access},signal:AbortSignal.timeout(14000)})
  if(!r.ok) throw Error('Toss '+r.status)
  const {result}=await r.json()
  snap.times.push(new Date().toISOString())
  return result
 }
 for(const [id] of panels) snap.sets[id]=(await get('sectors/'+id+'/stocks?marketCountry=US')).stocks.map(x=>x.symbol)
 for(const duration of ['1d','1w'])for(const type of ['MARKET_TRADING_AMOUNT','TOSS_SECURITIES_TRADING_AMOUNT']){
  const {rankedAt,rankings}=await get('rankings?marketCountry=US&count=100&duration='+duration+'&type='+type)
  snap.ranks[duration+type]={rankedAt,ids:rankings.map(x=>x.symbol)}
 }
 const all=[...new Set([...Object.values(snap.sets).flat(),...Object.values(snap.ranks).flatMap(x=>x.ids)])].filter(x=>/^[A-Z0-9.-]+$/.test(x))
 for(let i=0;i<all.length;i+=150){
  const part=await get('stocks?symbols='+all.slice(i,i+150).join(','))
  snap.meta.push(...part.map(({symbol,securityType,status})=>({symbol,securityType,status})))
 }
 writeFileSync(file,JSON.stringify(snap),{mode:0o600,flag:'wx'})
}
const raw=readFileSync(file)
const s=JSON.parse(raw), valid=new Set(s.meta.filter(x=>x.status==='ACTIVE'&&x.securityType==='STOCK').map(x=>x.symbol))
const daily=Object.values(s.ranks).slice(0,2).flatMap(x=>x.ids).filter(x=>valid.has(x))
console.log(createHash('sha256').update(raw).digest('hex'),s.times[0],s.times.at(-1),s.base.length,s.meta.length,valid.size)
console.log(Object.values(s.ranks).map(x=>[x.rankedAt,x.ids.length]))
for(const [id,label,targets] of s.panels){
 const members=s.sets[id].filter(x=>valid.has(x))
 console.log(label,s.sets[id].length,members.length,members.filter(x=>!s.base.includes(x)).length, members.filter(x=>daily.includes(x)).length,targets.split(' ').map(x=>x+':'+(s.base.includes(x)?'A':'')+(members.includes(x)?'B':'')+(daily.includes(x)?'C':'')).join(' '))
}
for(const arm of ['A','B','C','D']){
 const counts=[], hits=[], pool=new Set(s.base)
 for(const [id,,targets] of s.panels){
  const eligible=new Set([...s.base,...('BD'.includes(arm)?s.sets[id].filter(x=>valid.has(x)):[]),...('CD'.includes(arm)?daily:[])])
  for(const x of eligible)pool.add(x)
  counts.push(eligible.size)
  hits.push(targets.split(' ').filter(x=>eligible.has(x)).length)
 }
 console.log(arm,'union',pool.size,'panel sizes',counts,'hits',hits,hits.reduce((a,b)=>a+b))
}
