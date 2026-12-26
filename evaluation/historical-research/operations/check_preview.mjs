// Local read-only reconstruction, never print raw HTML or secret values.
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
const base=fileURLToPath(new URL('.',import.meta.url));
const folder=process.argv[2]?join(base,'data/v2',process.argv[2],process.argv[3]):join(base,'data/B');
const root=join(folder,'runtime');
process.env.REPLAY_HOME=folder;
globalThis.Sim={schedule:JSON.parse(readFileSync(join(folder,'schedule.json')))};
const {operations}=await import(join(root,'discovery/hybrid/ops/brief.mjs'));
const {dashboard}=await import(join(root,'discovery/hybrid/dashboard/view.mjs'));
const {privateNames,settings}=await import(join(root,'discovery/hybrid/experts/db.mjs'));
const {checkBriefing,sensitive}=await import(join(root,'radar/pages.mjs'));
const db=new DatabaseSync(join(root,'evaluation/g13/watch.sqlite'),{readOnly:true});
db.exec('BEGIN');
const reader={get:(q,...a)=>db.prepare(q).get(...a),all:(q,...a)=>db.prepare(q).all(...a)};
const runs=join(root,'evaluation/g13/runs');
const saved=existsSync(runs)?readdirSync(runs).filter(f=>f.endsWith('.json')).map(f=>JSON.parse(readFileSync(join(runs,f))).value).sort((a,b)=>b.created.localeCompare(a.created)):[];
const failed=readFileSync(join(folder,'issues.jsonl'),'utf8').trim().split('\n').map(x=>JSON.parse(x)[1][1]);
const count={};
for(const stamp of failed){
  Sim.now=()=>Date.parse(stamp);
  const model=operations(reader,stamp);
  model.m=JSON.parse(reader.get("select body from market_views where recorded<=? order by recorded desc limit 1",stamp)?.body??'null');
  model.p=JSON.parse(reader.get('select body from pulses where cut<=? order by cut desc limit 1',stamp)?.body??'null');
  model.rows=model.rows.filter(x=>x.started<=stamp);
  model.active=new Map(Array.from(model.active).filter(([,v])=>v.observed<=stamp));
  const run=saved.find(x=>x.created<=stamp)??null;
  const html=dashboard(reader,stamp,{model,publicPage:true,run});
  let reason='not reproduced';
  try{
    if(privateNames(settings()).some(x=>html.toLowerCase().includes(x.toLowerCase())))reason='private identifier';
    else checkBriefing(html);
  }catch(e){
    reason=e.message;
    if(sensitive(html)){
      for(const term of ['secretary','secretaries','사용량','토큰','장부','로그인','비공개','일일 예산','password','authorization','secret','credentials','api key','access token','private key','/home/','/var/','/opt/']){
        if(html.toLowerCase().includes(term)&&!sensitive(html.replaceAll(new RegExp(term,'gi'),'[term]'))){reason='blocked word '+term;break}
      }
    }
  }
  count[reason]=(count[reason]??0)+1;
}
console.log(count);
db.close();
