import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {register,recordReview,propose} from './discovery-stage.mjs';
import {guide,envelope} from './allocate.mjs';

test('proposal survives an unavailable check and never becomes a verified path',()=>{
  const conn=new DatabaseSync(':memory:');
  const db={run:(sql,...args)=>conn.prepare(sql).run(...args)};
  const event={url:'https://example.org/1'},f={symbol:'ABC',role:'test',keyword:'power'};
  const answer={question:'orders?',invalid:'cancel',mechanism:'demand',growth:'q',rotation:'m'};
  for(let i=1;i<=2;i++)register(db,event,[f],answer,'2025-01-01',i);
  assert.equal(conn.prepare('select count(*) n from observations').get().n,1);
  const initial=conn.prepare('select * from observations').get();
  assert.equal(initial.pass,1);
  assert.equal(initial.checked,null);
  const result={event,rounds:[{answer}],firms:[{...f,status:'unavailable'}],claims:[],critic:null,gaps:['no review']};
  recordReview(db,result,'2025-01-02');
  const r=conn.prepare('select * from observations').get();
  assert.equal(initial.proposal,r.proposal);
  assert.equal(JSON.parse(r.result).review,'pending');
  assert.equal(JSON.parse(r.result).matched,0);
  assert.equal(conn.prepare("select count(*) n from sqlite_master where name='paths'").get().n,0);
  conn.close();
});
test('original citation limits remain and the next round sees earlier firms',()=>{
  const s='검색은 2~3회로 끝내고 확인하지 못하면 기권. claims는 원문';
  assert.match(propose(s),/claims는 원문/);
  assert.match(propose(s,{firms:[{symbol:'XYZ'}]}),/XYZ/);
});
test('soft shares account for actual prior costs and never admit or cancel a call',()=>{
  const taken=[];
  function get(kind){return envelope({all:(_,d)=>taken.filter(r=>r.day===d)},'d',kind,160000)}
  assert.equal(get('market').target,64000);
  const charge=(kind,tokens,day='d')=>taken.push({kind,status:'ok',day,usage:JSON.stringify({tokens})});
  charge('market',250000,'d-1');
  charge('market',64000);
  assert.equal(get('insight').target,20000);
  charge('insight',20000);
  assert.equal(get('search').target,48000);
  charge('search',48000);
  assert.equal(get('search').target,22400);
  charge('search',40000);
  assert.equal(get('search').target,0);
  assert.match(guide(get('search')),/기권 사유로 쓰지 않는다/);
});
