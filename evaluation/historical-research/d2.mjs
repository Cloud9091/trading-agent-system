// No provider or live market calls. Native research packets and the discovery screen are distinct paths.
import { profile, discoveryPlan } from '../../discovery/hybrid/strategies/index.mjs';
import { screening } from '../../discovery/hybrid/market/discovery.mjs';
import { orderQuestions, questions } from '../../discovery/hybrid/market/questions.mjs';
import { collectLeads, selectHints } from '../../discovery/hybrid/market/leads.mjs';
import { industryGroups } from '../../discovery/hybrid/market/universe.mjs';

export function decidePacket(name, packet, previous = []) {
  if(!['swing','swingNext'].includes(name))throw Error('strategy');
  const {cut,cases,next}=packet;
  if(!Number.isFinite(Date.parse(cut)) || !Array.isArray(cases))throw Error('expected research packet');
  if(name==='swingNext'&&!next)throw Error('missing ecosystem packet');
  return profile({profile:name}).decide({...next,cut,cases,previous});
}

// Deliberately conservative name matching. A headline opens a question, never a confirmed contract.
const words=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
function index(symbols){
  const names=new Map();
  for(const [symbol,x] of Object.entries(symbols)){
    const alias=words(x.name).replace(/ (inc|corp|corporation|company|limited|ltd|plc|incorporated|group|holdings)$/,'');
    if(alias.length<5 || symbol==='SPY')continue;
    names.set(alias,names.has(alias)?null:symbol);
  }
  return title=>{
    const tokens=words(title).split(' ');
    const found=new Set();
    for(let i=0;i<tokens.length;i++){
      for(let j=1;j<=5&&i+j<=tokens.length;j++){
        const s=names.get(tokens.slice(i,i+j).join(' '));
        if(s)found.add(s);
      }
    }
    for(const m of title.matchAll(/(?:\$|\b(?:NASDAQ|NYSE):\s*)([A-Z]{1,5})\b/g)){
      if(Object.hasOwn(symbols,m[1])&&m[1]!=='SPY')found.add(m[1]);
    }
    return [...found];
  };
}
export async function screen(step,ask,memory){
  const {cut,options}=step;
  const next=options.mode==='expanded';
  if(!next&&options.mode!=='screen')throw Error('unknown D2 screen');
  const {days,symbols}=await ask({op:'market'});
  const {rows}=await ask({op:'titles',hours:options.hours??48});
  const match=index(symbols);
  const prices={},groups=industryGroups(Object.entries(symbols).map(([symbol,r])=>({symbol,industry:r.industry})));
  for(const [symbol,rec] of Object.entries(symbols)){
    prices[symbol]=Object.fromEntries(days.map((day,i)=>[day,rec.levels[i]]).filter(([,v])=>v!=null));
  }
  const articles=[],ids=new Map();
  for(const [id,t,title,url] of rows){
    if(!url.startsWith('https://')||!/\b(award\w*|launch\w*|orders?|approv\w+|rollout|contract\w*|capacity|agreement|expand\w*|deliver\w*|adopt\w*|clearance|breakthrough|turnaround|commercial\w+)\b/i.test(title)) continue;
    const syms=match(title);
    const at=new Date(t*1000).toISOString();
    articles.push({title,url,time:at,observed:at,available:at,symbols:syms});
    ids.set(url,id);
  }
  const input={prices,groups,articles,routes:[],panel:true};
  const base=orderQuestions(questions(screening(articles,cut),input,cut).queue);
  const plan=discoveryPlan(options.discoveryPlan);
  const leads=next?selectHints(collectLeads(input,{},plan,cut),plan):{themes:[],news:[]};
  const picks=[],fields=[];
  function add(symbol,row,kind){
    if(picks.length>=10||picks.some(p=>p.symbol===symbol))return;
    const field=symbols[symbol]?.industry;
    const evidence=[ids.get(row.url)];
    const prior=memory.get(symbol);
    picks.push({symbol,evidence,reason:row.title,kind,first:prior??cut});
    memory.set(symbol,prior??cut);
    if(field&&fields.length<2&&!fields.some(x=>x.field===field))fields.push({field,evidence});
  }
  for(const item of base){
    for(const s of item.symbols){
      add(s,item,'issuer');
      // Test harness heuristic. It does not establish a supplier relationship.
      const peer=leads.themes.find(x=>x.theme===symbols[s]?.industry&&x.follower!==s);
      if(peer)add(peer.follower,item,'peer-hint');
    }
  }
  if(next)for(const n of leads.news)for(const s of n.symbols)add(s,n,'event-hint');
  return {picks,fields,screened:base.length,stage:'candidate-screen',usage:{tokens:0}};
}

// A researcher sees only the replay step, its own memory and the local ask function.
// packet.cases are native D2 cases. Only the profile's final selection is graded.
export function withResearch(name, research) {
  return async (step, ask, memory) => {
    const {packet, evidence = {}, usage} = await research(step, ask, memory);
    if (Date.parse(packet.cut) !== Date.parse(step.cut)) throw Error('research clock mismatch');
    const result = decidePacket(name, packet, memory.get('d2.previous') ?? []);
    if (result.failures?.length) throw Error('D2 decision failed');
    memory.set('d2.previous', result.top.map(x => x.link));
    const picks = result.top.slice(0, 10).map(({symbol, reason, state}) =>
      ({symbol, reason, state, evidence: evidence[symbol] ?? []}));
    return {picks, stage: 'd2-final', usage};
  };
}
