import './clock.mjs';
import {createInterface} from 'node:readline';
import {selection} from './discovery/hybrid/runtime/config.mjs';
import {wake} from './discovery/hybrid/trial.mjs';
if(selection().provider!=='codex') throw Error('no historical transport');
const lane=process.argv[2];
process.env.TRADING_PILOT_JOB='local.tradingagents.pilot.'+lane;
console.log=(...x)=>Sim.log('operations.jsonl',x);
console.error=(...x)=>Sim.log('issues.jsonl',x);
for await (const line of createInterface({input:process.stdin})){
  Sim.set(Number(line));
  await wake(lane);
  process.stdout.write(String(Sim.now())+'\n');
}
process.exitCode=0;
