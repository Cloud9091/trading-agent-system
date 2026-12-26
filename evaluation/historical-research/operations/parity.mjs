// Compare the original timer against the frozen deployment and the ET reference calendar.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const base=fileURLToPath(new URL('.',import.meta.url));
const live=resolve(base,'data/reference');
const pilot=await import(join(live,'discovery/hybrid/ops/plan.mjs'));
assert.equal(pilot.plan().length,435);
assert.equal(pilot.plan([{time:'2026-12-28T14:00:00-05:00'}]).length,438);
const reference=readFileSync(resolve(base,'../../../docs/investing/replay-data/operations-calendar.csv'),'utf8').trim().split(/\r?\n/).slice(1).map(x=>x.split(','));
const session=reference.filter(x=>+x[2]);
const getDay=stamp=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(new Date(stamp));
const midnight=Object.fromEntries(reference.map(([day])=>{
  let t=Date.parse(day+'T00:00:00-04:00');
  if(getDay(t)!==day)t+=3600000;
  return [day,t];
}));
const sha=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
for(const k of ['A','B']){
  const path=join(base,'data',k);
  const manifest=JSON.parse(readFileSync(join(path,'manifest.json')));
  const root=join(path,'runtime');
  for(const [name,hash] of Object.entries({...manifest.code,...manifest.changes}))assert.equal(sha(join(root,name)),hash,name);
  const timer=join(root,'discovery/hybrid/ops/plan.mjs');
  const policy=x=>readFileSync(x,'utf8').split('export function claim')[1].replaceAll('Sim.now()','Date.now()');
  assert.equal(policy(timer),policy(join(live,'discovery/hybrid/ops/plan.mjs')));
  process.env.REPLAY_HOME=path;
  globalThis.Sim={schedule:manifest.grid};
  const sim=await import(timer);
  assert.equal(sim.plan().length,444);
  assert.equal(sim.plan().filter(x=>x.lane==='research').length,20);
  const ev={time:manifest.grid.sessions[2]+'T18:00:00Z'};
  assert.equal(sim.plan([ev,ev]).length,447);
  console.log(k,'equivalent claim..decide, frozen files, 444 fixed slots + 3 dynamic');
  if(!process.argv[2])continue;
  const current=await import(process.argv[2]+'?sample='+k);
  assert.deepEqual(sim.plan([ev,ev]),current.plan([ev,ev]));
  if(k==='A'){
    Sim.schedule={sessions:session.map(x=>x[0]),mid:midnight,early:session.filter(x=>+x[3]).map(x=>x[0]),end:Date.parse('2026-12-25T05:00:00Z')};
    const plan=(await import(process.argv[2]+'?long')).plan();
    const dates={};
    for(const slot of plan)(dates[getDay(slot.due)]??=[]).push(slot);
    for(const [day,,,early,,,,pc,rc,,am,pm] of reference){
      const rows=dates[day];
      for(const h of [0,4,8,12,16,20]){
        const offset=h===0 ? midnight[day] : midnight[day]+(Number(reference.find(x=>x[0]===day)[1])-24)*3600000;
        assert(rows.some(x=>x.lane==='pulse'&&Date.parse(x.due)===offset+h*3600000),day);
      }
      assert.equal(rows.filter(x=>x.lane==='pulse').length,+pc,day);
      assert.equal(rows.filter(x=>x.lane==='research').length,+rc,day);
      for(const t of [am,pm].filter(Boolean))assert(rows.some(x=>x.lane==='research'&&Date.parse(x.due)===Date.parse(t)));
    }
    assert.equal(plan.length,21359+1002);
    console.log('pilot 435/438, long calendar 730 days, 21359 + 1002.');
  }
}
