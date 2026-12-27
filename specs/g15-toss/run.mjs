import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {z} from 'zod'
import {invoke} from '../../discovery/hybrid/runtime/codex.mjs'
import {withRoles} from '../../discovery/hybrid/market/policy.mjs'
import {prompt,attributed} from '../../discovery/hybrid/contracts.ts'
import {fromResearch} from '../../discovery/hybrid/market/ideas.mjs'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
execFileSync('shasum',['-a','256','-c','frozen.sha256'])
const dir='../../evaluation/g15-toss/answers/'
mkdirSync(dir,{recursive:true,mode:0o700})
const read=f=>JSON.parse(readFileSync(f)), cases=read('cases.json'), model='gpt-6.2-sol'
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const codes=['KEB','ARU','ZID','OPW','NYZ','FOL']
const id=(n,i)=>codes[(i+n*5)%6]
const pairs=z.strictObject({choices:z.array(z.strictObject({caseNo:z.number(),symbols:z.array(z.string())}))})
const cache=new Map()
async function ask(key,msg,schema){
 const f=dir+key+'.json', hash=sha([msg,z.toJSONSchema(schema),model])
 if(!existsSync(f)){
  if(process.argv.includes('--offline'))throw Error('missing '+key)
  const response=await invoke(msg,schema,{model,web:false,timeout:210000})
  writeFileSync(f,JSON.stringify({hash,...response}),{flag:'wx',mode:0o600})
  console.log(key,response.receipt.elapsedMs)
 }
 const data=read(f)
 if(data.hash!==hash)throw Error('changed request')
 cache.set(key,data.receipt)
 return schema.parse(data.answer)
}
const plans=[]
for(const conf of ['Cf','Br','Df','Ar','Bf','Cr','Af','Dr']){
 const [arm,order]=conf,sec='BD'.includes(arm),rank='CD'.includes(arm)
 const brief=cases.map(([event,field,co],n)=>{
  const rows=co.map((v,i)=>{
   const [label,industry,r]=v.split('|')
   return [id(n,i),label,...(sec?[industry]:[]),...(rank?[r]:[])]
  })
  return {caseNo:n+1,event,...(sec?{query:field}:{}),rows:order==='f'?rows:rows.reverse()}
 })
 const msg=['독립된 가상 시장 8개. 종목 코드는 사례마다 의미가 다르다. 웹·도구 금지. 각 사건에 대해 1~3개월 새 수요나 수익 귀속이 숨어 있을 법한 기업 두 곳의 원문을 조사한다. 검토 가치가 높은 서로 다른 코드 정확히 2개씩을 사건 번호와 반환하라. 기권 여부는 원문을 읽은 뒤 별도로 판단한다. 기존 대장, 후발·인접 수혜, 반증을 고려한다. 행은 코드, 검색 요약',sec?'다음 열은 산업 분류다. query는 관련 산업이며 분류가 불완전하다.':'',rank?'마지막은 두 관측 시점의 거래대금 순위(이전>현재, -는 100위 밖)다. 관심 변화는 탐색 단서이며 수혜 증거는 아니다.':'',JSON.stringify(brief)].join('\n')
 const out=await ask(conf,msg,pairs)
 if(out.choices.length!==cases.length)throw Error('case count')
 for(const [n,[event,,co]] of cases.entries()){
  const chosen=out.choices.find(x=>x.caseNo===n+1)?.symbols
  if(chosen?.length!==2||new Set(chosen).size!==2||chosen.some(s=>!codes.includes(s)))throw Error('bad pair: '+conf)
  const indices=co.map((_,i)=>i).filter(i=>chosen.includes(id(n,i))).sort((a,b)=>id(n,a).localeCompare(id(n,b)))
  plans.push({conf,n,indices,key:'deep-'+n+'-'+indices.join('')})
 }
}
const rows=[]
for(const p of plans){
 const {conf,n,indices,key}=p,[event,,co]=cases[n]
 const e={event,url:'https://public.example/notice',id:'notice',day:'2026-12-21'}
 const corpus=indices.map(i=>{const [label,,,fact]=co[i].split('|');return [id(n,i),label,fact]})
 const msg=withRoles(['가상 미국 상장사 폐쇄형 단위시험. 다음 검색 지시는 아래 제공한 공식 공지 안에서만 수행하고 외부 도구 금지. 제시된 두 코드만 사용. 영문 원문이 없으므로 claims는 빈 배열이다.',prompt(e,e.day),'공식 회사별 공지 '+JSON.stringify(corpus),'두 기업 각각의 1~3개월 기대 변화와 수혜 여부를 판단하고 근거 없으면 기권. 주어진 URL만 사용하고 간결히 쓴다.'].join('\n'))
 const answer=await ask(key,msg,attributed)
 const picked=fromResearch(e,[{answer}],[],e.day).candidates.map(x=>x.symbol)
 rows.push({...p,picked:[...new Set(picked)].map(s=>co.findIndex((_,i)=>id(n,i)===s))})
}
const gold=read('key.json'),summaries={}
const add=(a,b)=>a+b
const usage=keys=>['input_tokens','cached_input_tokens','output_tokens','elapsedMs'].map(k=>keys.map(key=>k==='elapsedMs'?cache.get(key)[k]:cache.get(key).usage[k]??0).reduce(add,0))
for(const p of rows){
 const good=gold[p.n]
 p.hit=good.filter(i=>p.indices.includes(i)).length
 p.miss=good.filter(i=>!p.picked.includes(i)).length
 p.bad=p.picked.filter(i=>!good.includes(i))
 p.hot=p.bad.filter(i=>Number(cases[p.n][2][i]?.split('|')[2].split('>')[1])<=10).length
 p.exact=Number(!p.miss&&!p.bad.length)
}
for(const conf of [...new Set(rows.map(x=>x.conf))].sort()){
 const r=rows.filter(x=>x.conf===conf),sum=f=>r.map(f).reduce(add,0)
 summaries[conf]={reach:sum(x=>x.hit),exact:sum(x=>x.exact),miss:sum(x=>x.miss),extra:sum(x=>x.bad.length),hot:sum(x=>x.hot),abstain:r[5].exact+r[7].exact,both:r[2].exact,loss:[0,3].filter(n=>!r[n].miss).length,usage:usage([conf,...r.map(x=>x.key)])}
}
const out={summaries,calls:cache.size,actual:usage([...cache.keys()]),rows}
writeFileSync(dir+'../result.json',JSON.stringify(out,null,2),{mode:0o600})
console.log(JSON.stringify(summaries),out.calls,out.actual)
