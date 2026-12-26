// Recheck real, recorded inputs with the original pure functions. Never spawn a child or make a model call.
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const base=fileURLToPath(new URL('.',import.meta.url));
async function load(root){
  const path=join(root,'discovery/hybrid');
  const view=await import(join(path,'market/view.mjs'));
  const signals=await import(join(path,'market/signals.mjs'));
  const risk=await import(join(path,'experts/paper.mjs'));
  return {view,signals,risk};
}
const original=await load(join(base,'data/reference'));
for(const k of (process.argv[3]?[process.argv[3]]:['A','B'])){
  const folder=join(base,'data',...(process.argv[2]==='overnight'?['overnight']:process.argv[2]?['v2',process.argv[2]]:[]),k);
  const root=join(folder,'runtime');
  process.env.REPLAY_HOME=folder;
  globalThis.Sim={schedule:JSON.parse(readFileSync(join(folder,'schedule.json')))};
  const replay=await load(root);
  const db=new DatabaseSync(join(root,'evaluation/g13/watch.sqlite'),{readOnly:true});
  db.exec('BEGIN');
  let views=0,signals=0,pulses=0;
  for(const {body} of db.prepare('SELECT body FROM market_views ORDER BY cutoff').iterate()){
    const x=JSON.parse(body);
    assert.deepEqual(original.view.actions(x),replay.view.actions(x));
    assert.deepEqual(original.signals.fromDaily(x),replay.signals.fromDaily(x));
    views++;
  }
  for(const {body} of db.prepare('SELECT body FROM signals').iterate()){
    const x=JSON.parse(body);
    if(x.source!=='feed')continue;
    assert.deepEqual(original.signals.assess(x),replay.signals.assess(x));
    signals++;
  }
  let a={},b={};
  for(const {body} of db.prepare('SELECT body FROM pulses ORDER BY cut').iterate()){
    const x=JSON.parse(body);
    a=original.risk.riskState(a,x);
    b=replay.risk.riskState(b,x);
    assert.deepEqual(a,b);
    pulses++;
  }
  db.close();
  console.log({k,views,signals,pulses});
}
