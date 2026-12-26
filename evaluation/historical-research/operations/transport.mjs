import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

const folder=process.env.REPLAY_HOME;
const db=new DatabaseSync(join(folder,'inputs.db'),{readOnly:true});
const seconds=(t)=>Math.floor(t/1000);
const iso=t=>new Date(t*1000).toISOString();
const cut=()=>seconds(Sim.now());
function note(service,count,last=null){
  const now=cut();
  if(last!=null && last>now) throw Error('future input');
  appendFileSync(join(folder,'reads.jsonl'),JSON.stringify({now,service,count,last})+'\n');
}
function gap(service){note(service,null);throw Error('no historical '+service)}
function bars(symbol,limit,until,basis='relative'){
  const rows=db.prepare('SELECT day date,close,t FROM bars WHERE symbol=? AND basis=? AND t<=? AND day<=? ORDER BY t DESC LIMIT ?')
      .all(symbol,basis,cut(),until,limit).reverse();
  note('price.'+basis,rows.length,rows.at(-1)?.t);
  return rows;
}
export class TauricClient {
  async news({start,end,limit,impact,after}){
    if(impact) return gap('news.impact');
    const top=Math.min(cut(),seconds(Date.parse(end)));
    const found=db.prepare(`SELECT id,t,url,h,source FROM news
      WHERE t>=? AND t<=? AND source IN ('techmeme','memeorandum','warc','wire','nasa','fed','bea','bls')
      AND url!='' AND h!='' ORDER BY t DESC,id DESC LIMIT ? OFFSET ?`)
      .all(seconds(Date.parse(start)),top,limit+1,Number(after||0));
    note('news',Math.min(found.length,limit),found[0]?.t);
    return {data:found.slice(0,limit).map(r=>({id:'archive-'+r.id,title:r.h,url:r.url,publisher:r.source,
      article_time:iso(r.t),article_time_kind:'archive',available_at:iso(r.t)})),
      next_cursor:found.length>limit?String(Number(after||0)+limit):undefined};
  }
  async marketView(path){
    if(path!='/v1/markets/equity/summary')return gap('macro');
    const data=[];
    for(const symbol of ['SPY','QQQ','DIA','IWM','XLY','XLU','XLP','XLE','XLF','XLV','XLI','XLB','XLK','XLRE','XLC']){
      let series=bars(symbol,2,'9999','radar');
      if(series.length<2)series=bars(symbol,2,'9999');
      if(series.length<2)continue;
      const [a,b]=series;
      data.push({instrument:{name:symbol,key:symbol},group:symbol.startsWith('XL')?'sector':'index',
        session_date:b.date,price_time:iso(b.t),change:{to_period:{end:b.date},percent:100*(b.close/a.close-1)}});
    }
    const day=data.map(x=>x.session_date).sort().at(-1);
    if(!day)return gap('equity');
    return {data,breadth:{session_date:day},freshness:{stale:!data.some(x=>x.session_date===day && cut()-seconds(Date.parse(x.price_time))<3600)}};
  }
  async history(symbol,q){
    const data=bars(symbol,q.limit,q.end);
    if(!data.length)return gap('history');
    return {data:data.map(x=>({...x,session_complete:true,status:'final'})),price_basis:'relative'};
  }
  async securityCalendar(){return gap('securityCalendar')}
}
export function radar(){
  const out={};
  for(const x of db.prepare("SELECT * FROM bars WHERE t<=? AND basis='radar' ORDER BY t").iterate(cut()))
    (out[x.symbol]??={})[x.day]=x.close;
  return out;
}
export async function yahoo(symbol,{from,to}){
  const list=bars(symbol,500,to,'radar').filter(x=>x.date>=from);
  if(!list.length)return gap('yahoo');
  return {price_basis:'split_dividend_adjusted',bars:list.map(x=>({...x,revision:'final'}))};
}
export async function document(url,allowed){
  if(!allowed.some(d=>url.hostname===d||url.hostname.endsWith('.'+d)))throw Error('domain');
  const key=url.origin+url.pathname;
  let r=db.prepare("SELECT t,body FROM news WHERE url=? AND t<=? AND length(body)>0 ORDER BY t DESC LIMIT 1").get(key,cut());
  if(!r){
    const prefix=new DatabaseSync(join(folder,'prefix.db'),{readOnly:true});
    try{ r=prefix.prepare("SELECT t,b body FROM doc WHERE u=? AND t<=? AND length(b)>0 ORDER BY t DESC LIMIT 1").get(key,cut());}
    finally{prefix.close()}
  }
  if(!r)return gap('document');
  note('document',1,r.t);
  return {url:key,pages:[r.body],kind:'archive-extract',digest:createHash('sha256').update(r.body).digest('hex')};
}
