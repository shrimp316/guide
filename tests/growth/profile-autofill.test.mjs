import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { profileBonusDecimal } from '../../calc/growth/profile-bonuses.js';
import { buildSpecEfficiency } from '../../calc/growth/spec-efficiency.js';
import { withSpecTransitions, applyGrowthTransition } from '../../calc/growth/unified-growth.js';
import { unifiedResourceValues } from '../../calc/growth/unified-candidates.js';

const data=JSON.parse(fs.readFileSync(new URL('../../calc/growth/spec-efficiency-data.json',import.meta.url)));
test('known incomplete epic prerequisite cannot be overridden by stale confirmation',()=>{
  const source=data.actions.find(a=>a.id==='epic:4004');
  const previous={...source,id:'epic:90001',row:{...source.row,Id:90001,MaxLevel:10}};
  const action={...source,row:{...source.row,Unlock:90001,UnlockRank:0}};
  const snapshot={v:1,g:{epic_levels:{4004:{n:0,c:action.row.MaxLevel},90001:{n:2,c:10}}},b:{}};
  const built=buildSpecEfficiency(snapshot,{...data,actions:[previous,action]},{objective:'power',inputs:{'epic:4004':{prerequisiteComplete:true},'epic:90001':{level:10}}});
  assert.equal(built.candidates.some(row=>row.id==='epic:4004'),false);
  const field=built.inputDefinitions.find(row=>row.id==='epic:4004').fields.find(row=>row.key==='prerequisiteComplete');
  assert.equal(field.source,'공개통계');assert.equal(field.value,false);
});
test('an imported speed bonus supplies an additive baseline and advances for the next purchase',()=>{
  const source=data.actions.find(a=>a.id==='epic:4004');
  const action={...source,row:{...source.row,TypeList:[31],ValueType:1,ValueList:[0],ValueUpList:[5],ValueUpType:1}};
  const narrow={...data,actions:[action]},snapshot={v:1,g:{epic_levels:{4004:{n:2}}},b:{AllWeaponSpd:{c:10,m:0}}};
  const inputs={'epic:4004':{level:0,'currentStat:31':'999','incrementMultiplier:31':'1'}};
  const built=buildSpecEfficiency(snapshot,narrow,{objective:'stat:31',inputs});
  const candidate=built.candidates[0];assert.ok(candidate,JSON.stringify(built.blocked));
  assert.equal(candidate.from,2);assert.ok(Math.abs(10**candidate.gainLog10-1.5)<1e-12);
  assert.equal(built.inputDefinitions[0].fields.find(f=>f.key==='currentStat:31').source,'공개통계');
  const state={snapshot:structuredClone(snapshot),inputs:structuredClone(inputs),resources:{},levels:{},completed:[]};
  applyGrowthTransition(state,withSpecTransitions([candidate],narrow,state)[0].transition);
  const next=buildSpecEfficiency(state.snapshot,narrow,{objective:'stat:31',inputs:state.inputs}).candidates[0];
  assert.equal(next.from,3);assert.ok(Math.abs(10**next.gainLog10-20/15)<1e-12);
  assert.equal(snapshot.g.epic_levels[4004].n,2);
});

test('profile stock wins even when old resource metadata has no snapshot mapping',()=>{
  const profile={snapshot:{v:1,c:{TruthCrystal:{c:2,m:4},Ash:0},b:{SciencePoint:{c:999,m:0}}}};
  const defs={'115:0':{snapshotKey:null},'127:0':{},'105:0':{},'card:6001':{}};
  const values=unifiedResourceValues(profile,defs,{inputs:{'115:0':{balance:'1',incomePerHour:'3'}}});
  assert.equal(values['115:0'].balance,'2e12');assert.equal(values['115:0'].incomePerHour,'3');
  assert.equal(values['127:0'].balance,'0');
  assert.equal(values['105:0'].incomePerHour,'');assert.equal(values['card:6001'].balance,'');
  assert.equal(unifiedResourceValues(profile,defs,{context:'new-world'})['115:0'].balance,'');
});

test('large public bonus packets remain exact inputs and absent or malformed values stay unknown',()=>{
  const snapshot={v:1,b:{DivineBeastHpDown:{c:5,m:-400},SEnergy:{c:2,m:500},Qubit:{c:-1,m:2}}};
  assert.equal(profileBonusDecimal(snapshot,204),'5e-1200');
  assert.equal(profileBonusDecimal(snapshot,800),'2e1500');
  assert.equal(profileBonusDecimal(snapshot,576),null);
  assert.equal(profileBonusDecimal(snapshot,527),null);
  assert.equal(profileBonusDecimal(snapshot,800,'new-world'),null);
});
