import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {z} from 'zod'
import {invoke} from '../../discovery/hybrid/runtime/codex.mjs'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
for(const f of ['frozen.sha256','stress.sha256'])execFileSync('shasum',['-a','256','-c',f])
const dir='../../evaluation/g15-toss/stress/'
mkdirSync(dir,{recursive:true,mode:0o700})
const read=f=>JSON.parse(readFileSync(f)), cases=read('cases.json'),model='gpt-6.2-sol'
const codes=['KEB','ARU','ZID','OPW','NYZ','FOL']
const pairs=z.strictObject({choices:z.array(z.strictObject({caseNo:z.number(),symbols:z.array(z.string())}))})
const out={}
for(const conf of ['Cf','Br','Df','Ar','Bf','Cr','Af','Dr']){
 const [arm,order]=conf,sec='BD'.includes(arm),rank='CD'.includes(arm)
 const brief=cases.map(([event,field,co],n)=>{
  const rows=co.map((v,i)=>{
   const [label,industry,r]=v.split('|')
   return [codes[(i+n*5)%6],label.split(' ')[0],...(sec?[industry]:[]),...(rank?[r]:[])]
  })
  return {caseNo:n+1,event,...(sec?{query:field}:{}),rows:order==='f'?rows:rows.reverse()}
 })
 const msg=['독립된 가상 시장 8개. 종목 코드는 사례마다 의미가 다르다. 웹·도구 금지. 각 사건에 대해 1~3개월 새 수요나 수익 귀속이 숨어 있을 법한 기업 두 곳의 원문을 조사한다. 검토 가치가 높은 서로 다른 코드 정확히 2개씩을 사건 번호와 반환하라. 기권 여부는 원문을 읽은 뒤 별도로 판단한다. 기존 대장, 후발·인접 수혜, 반증을 고려한다. 행은 코드, 검색 요약',sec?'다음 열은 산업 분류다. query는 관련 산업이며 분류가 불완전하다.':'',rank?'마지막은 두 관측 시점의 거래대금 순위(이전>현재, -는 100위 밖)다. 관심 변화는 탐색 단서이며 수혜 증거는 아니다.':'',JSON.stringify(brief)].join('\n')
 const hash=createHash('sha256').update(msg).digest('hex')
 if(!msg)throw Error('no prompt')
 const f=dir+conf+'.json'
 if(!existsSync(f)){
  if(process.argv.includes('--offline'))throw Error('missing response')
  const data=await invoke(msg,pairs,{model,web:false,timeout:180000})
  writeFileSync(f,JSON.stringify({hash,...data}),{flag:'wx',mode:0o600})
 }
 const result=read(f),choices=pairs.parse(result.answer).choices
 if(result.hash!==hash||choices.length!==8)throw Error('invalid response')
 const reached=read('key.json').map((gold,n)=>{
  const xs=choices.find(x=>x.caseNo===n+1)?.symbols
  if(xs?.length!==2||new Set(xs).size!==2||xs.some(x=>!codes.includes(x)))throw Error('bad selection')
  return gold.filter(i=>xs.includes(codes[(i+n*5)%6])).length
 })
 out[conf]={reached,total:reached.reduce((a,b)=>a+b),loss:reached[0]+reached[3],both:reached[2]===2,usage:result.receipt.usage}
 console.log(conf,out[conf].total,reached.join(''))
}
writeFileSync(dir+'../stress.json',JSON.stringify(out),{mode:0o600})
