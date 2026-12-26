// Optional integration check on local, previously researched cases. No historical scores.
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {decidePacket, withResearch} from './d2.mjs';

globalThis.fetch = () => { throw Error('offline'); };
for (const [folder, profile] of [['next','swingNext'],['replica','swing']]) {
  const base = new URL('../d2/' + folder + '/records/market/', import.meta.url);
  const filename = readdirSync(base).find(n => n.startsWith('evidence-') && n.endsWith('.json'));
  const {value: packet} = JSON.parse(readFileSync(new URL(filename, base), 'utf8'));
  const decision = decidePacket(profile, structuredClone(packet));
  assert.ok(decision.ranked.length);
  const adapter = withResearch(profile, async () => ({packet: structuredClone(packet)}));
  const result = await adapter({cut:packet.cut}, null, new Map());
  assert.deepEqual(result.picks.map(x=>x.symbol), decision.top.map(x=>x.symbol));
  await assert.rejects(adapter({cut:'2000-01-01T00:00:00Z'}, null, new Map()), /clock/);
  console.log(profile, packet.cut, decision.ranked.length, result.picks.length);
}
