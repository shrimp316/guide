import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { POWER_TYPES, getObjectiveTypes, GROWTH_OBJECTIVES } from '../../calc/growth/objectives.js';
import { beastBonusLog, buildGrowthTracks } from '../../calc/growth/growth-upgrades.js';
import { buildAdditionalTracks } from '../../calc/growth/additional-upgrades.js';

const data = JSON.parse(await readFile(new URL('../../calc/growth/upgrade-data.json',import.meta.url),'utf8'));

test('combined power uses the five verified damage types, excluding crit chance and rank reduction', () => {
  assert.deepEqual(getObjectiveTypes('power'),[2,30,70,51,53]);
  assert.equal(GROWTH_OBJECTIVES[0].id,'power');
  assert.ok(!GROWTH_OBJECTIVES.some(row=>row.id==='weapon'));
  for (const [id,type] of [[4022,70],[4030,51],[4049,53]]) assert.deepEqual(data.commonUpgrades.find(row=>row.Id===id).TypeList,[type]);
  assert.deepEqual(getObjectiveTypes('weapon'),[30]);
  assert.throws(()=>getObjectiveTypes('invalid'));
});

test('one investment multiplies all five power ratios once and charges its cost once', () => {
  const beast = { ...data.beasts[0], Id:1, TypeList:[...POWER_TYPES,50,52,202],
    ValueList:[100,100,100,100,100,100,100,100], ValueUpList:Array(8).fill(0),
    ValueTypeList:Array(8).fill(2), ExBonus:[2,4,8,16,32], SurgeBonus:[1,1,1,1,1],
    Ex3Type:0,Ex5Type:0,Surge3Type:0,Surge4Type:0,Surge5Type:0,
  };
  const before = beastBonusLog(beast,1,0,0,POWER_TYPES);
  const after = beastBonusLog(beast,1,1,0,POWER_TYPES);
  assert.ok(Math.abs(10**(after-before)-1.5**5)<1e-10);
  const tracks = buildGrowthTracks({g:{beast_list:{1:{n:1}}}},{...data,beasts:[beast]},'power').tracks;
  const awakening = tracks.find(row=>row.id.endsWith(':awakening'));
  assert.deepEqual(awakening.cost(0,1),{'16:0':20,'17:0':2});
  assert.ok(Math.abs(awakening.gain(0,1,{})-5*Math.log10(1.5))<1e-12);
});

test('a single book combines matching power rewards and ignores non-power bonuses', () => {
  const source = {libraries:[],forbiddenBooks:[{Id:1,BonusType:[2,30,70,51,53,202],ValueTypeList:[3,3,3,3,3,4],Value:[2,3,4,5,6,100],requiredLibraryIds:[10],NeedLibrary:1,requiredRank:1,CostBook:1,CostScroll:1}]};
  const snapshot = {v:1,r:{rank_max:{n:1}},g:{forbidden_books:{},book_levels:{10:{n:1}}}};
  const result=buildAdditionalTracks(snapshot,source,'power');
  assert.equal(result.tracks.length,1);
  assert.ok(Math.abs(10**result.tracks[0].gain(0,1)-720)<1e-9);
  assert.deepEqual(result.tracks[0].cost(0,1),{'32:0':1,'31:1':1});
});
