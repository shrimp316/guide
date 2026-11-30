import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildDirectTracks, cosmicLabValue, cosmicLabCost, cosmicLibraryGain } from '../../calc/growth/direct-upgrades.js';
import { quoteForge } from '../../calc/growth/forge-model.js';

const data = JSON.parse(await readFile(new URL('../../calc/growth/direct-data.json', import.meta.url)));
const forge = JSON.parse(await readFile(new URL('../../calc/growth/forge-data.json', import.meta.url)));
const row = id => data.cosmicLab.find(row => row.Id === id);
const library = id => data.libraries.find(row => row.Id === id);
const profile = () => ({v:1,x:['time_bureau'],r:{rank_max:{n:79}},g:{
  cosmic_lab_levels:{102:{n:1,c:100},107:{n:2,c:100},109:{n:3,c:100},113:{n:4,c:100},302:{c:20},307:{c:20},309:{c:20},313:{c:20}},
  book_levels:{25002:{n:100},25007:{n:200},25009:{n:100},25013:{n:100}},eternity_list:{},
}});
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-11, `${actual} != ${expected}`);

test('current master fixtures retain clock costs and cumulative value curve', () => {
  assert.equal(data.cosmicLab.length, 36);
  assert.equal(row(107).Target, 25007);
  assert.equal(row(107).ExtraCostType, 20);
  assert.equal(row(307).ExtraCostId, 1);
  assert.equal(cosmicLabValue(row(107), 0), 0);
  assert.equal(cosmicLabValue(row(107), 2), 6);
  assert.equal(cosmicLabValue(row(107), 3), 12);
  assert.equal(cosmicLabValue(row(307), 3), 15);
});

test('costs include both leaf currency and forged clocks with native sub-1000 truncation', () => {
  assert.deepEqual(cosmicLabCost(row(107), 0, 3), {'130:0':41,'20:0':3});
  assert.deepEqual(cosmicLabCost(row(307), 0, 3), {'131:0':7,'20:1':3});
  const cost = cosmicLabCost(row(107), 16, 17);
  close(cost['130:0'], 10 * 1.35 ** 16); // >=1000 keeps its BigNumber fraction.
  const quote = quoteForge(cosmicLabCost(row(307),0,1), {...forge,materials:{...forge.materials,...data.materials}}, {forgeLevel:25});
  assert.equal(quote.ok, true);
  assert.ok(quote.seconds > 0);
  assert.equal(quote.leaves['131:0'], 1);
});

test('ordinary and advanced studies use independent telescoping bonus ratios', () => {
  close(cosmicLibraryGain(row(107),library(25007),2,3,200), Math.log10(1.12/1.06));
  close(cosmicLibraryGain(row(307),library(25007),0,1,200), 200*Math.log10(1.021/1.02));
  close(cosmicLibraryGain(row(303),library(25003),0,1,200), -200*Math.log10(0.9475/0.95));
  const gain = (a,b) => cosmicLibraryGain(row(307),library(25007),a,b,200);
  close(gain(0,1)+gain(1,3),gain(0,3));
  assert.equal(cosmicLibraryGain(row(307),library(25007),0,1,0),0);
});

test('default composite power includes four verified library factors; old weapon alias remains narrow', () => {
  const snapshot=profile();
  const result=buildDirectTracks(snapshot,data);
  assert.equal(result.tracks.length,8);
  assert.equal(buildDirectTracks(snapshot,data,'weapon').tracks.length,2);
  const advanced=result.tracks.find(row=>row.id==='cosmic-library:307');
  close(advanced.gain(0,1,{'library-fill:25007':400}),advanced.gain(0,1)*2);
});

test('present zero Level record is distinct from missing/malformed group, and unknown gates block', () => {
  const snapshot=profile();
  assert.ok(buildDirectTracks(snapshot,data,'weapon').tracks.some(row=>row.current===0));
  delete snapshot.g.cosmic_lab_levels[307];
  assert.equal(buildDirectTracks(snapshot,data,'weapon').tracks.length,1);
  snapshot.g.cosmic_lab_levels[307]={n:null,c:20};
  assert.equal(buildDirectTracks(snapshot,data,'weapon').tracks.length,1);
  snapshot.g.cosmic_lab_levels[307]={c:20};snapshot.x=[];
  assert.equal(buildDirectTracks(snapshot,data,'weapon').tracks.length,1);
  snapshot.g.book_levels={};
  assert.equal(buildDirectTracks(snapshot,data,'weapon').tracks.length,0);
  assert.equal(buildDirectTracks({},data).tracks.length,0);
});

test('unpriced graded artifact paths remain blocked instead of zero-time recommendations', () => {
  const result=buildDirectTracks(profile(),data);
  assert.ok(result.blockedTargets.some(row=>row.id.startsWith('eternity:')));
  assert.ok(result.tracks.every(row=>!row.id.startsWith('eternity:')));
});
