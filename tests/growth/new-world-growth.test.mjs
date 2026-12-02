import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buildNewWorldGrowth} from '../../calc/growth/new-world-growth.js';
import {applyGrowthTransition} from '../../calc/growth/unified-growth.js';
const data=JSON.parse(fs.readFileSync(new URL('../../calc/new-world/data.json',import.meta.url)));
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} != ${b}`);
const inputs=()=>({__shared:{'nw:researchLevels':'3023:1','nw:researchTier':2,'nw:specialResearchTier':0,'currentStat:201':'1','nw:researchMultiplier:3023':'1'}});
const state=i=>({snapshot:{v:1,g:{},r:{},b:{}},inputs:i,resources:{},levels:{},completed:[]});
test('new-world research is absent from main context and never borrows main profile research',()=>{
 assert.equal(buildNewWorldGrowth({v:1},data).candidates.length,0);
 const r=buildNewWorldGrowth({v:1,g:{research_levels:{3023:{n:5,c:5}}},b:{ResearchCostDown:{c:1,m:0}}},data,{context:'new-world'});
 const b=r.blocked.find(r=>r.id==='nw:research:3023');assert.deepEqual(b.needs,['nw:researchLevels']);
});
test('native research quote and next marginal effect rebuild from shared new-world state',()=>{
 const s=state(inputs()),options={context:'new-world',inputs:s.inputs};
 const c=buildNewWorldGrowth(s.snapshot,data,options).candidates.find(r=>r.id==='nw:research:3023');assert.ok(c);close(Number(c.costs[0].amount),1600);close(c.gainLog10,Math.log10(1.2/1.1));
 applyGrowthTransition(s,c.transition);
 const next=buildNewWorldGrowth(s.snapshot,data,{...options,inputs:s.inputs}).candidates.find(r=>r.id===c.id);assert.equal(next.from,2);close(Number(next.costs[0].amount),6400);close(next.gainLog10,Math.log10(1.3/1.2));
});
test('native tier advancement adds automatic basic research cost and effect to the same purchase',()=>{
 const d={...data,sheets:{...data.sheets,Tier:[{Tier:1},{Tier:2}],Upgrade:[
  {Id:3011,Tier:1,MaxLevel:2,TypeList:[30],ValueType:2,ValueList:[0],ValueUpList:[10],ValueUpType:1,Cost:'10',CostUp:2,CostUpType:3},
  {Id:3020,Tier:2,IsTierBasic:1,MaxLevel:1,TypeList:[30],ValueType:2,ValueList:[0],ValueUpList:[50],ValueUpType:1,Cost:'1',CostUp:1,CostUpType:3}
 ]}};
 const i={__shared:{'nw:researchLevels':'3011:1','nw:researchTier':1,'nw:specialResearchTier':0,'currentStat:201':'1','nw:researchMultiplier:3011':'1','nw:researchMultiplier:3020':'1'}};
 const r=buildNewWorldGrowth({v:1},d,{context:'new-world',inputs:i}),c=r.candidates[0];assert.ok(c,JSON.stringify(r.blocked));
 close(Number(c.costs[0].amount),21);close(c.gainLog10,Math.log10(1.2/1.1*1.5));assert.equal(c.actions.length,2);assert.equal(c.transition.inputs.__shared['nw:researchTier'],2);assert.match(c.transition.inputs.__shared['nw:researchLevels'],/3020:1/);
 const explicitZero={__shared:{...i.__shared,'nw:researchLevels':'3011:1,3020:0'}};
 const zero=buildNewWorldGrowth({v:1},d,{context:'new-world',inputs:explicitZero}).candidates[0];
 close(Number(zero.costs[0].amount),21);close(zero.gainLog10,c.gainLog10);assert.equal(zero.actions.length,2);
 explicitZero.__shared['nw:researchLevels']='3011:1,3020:0,3020:0';
 assert.match(buildNewWorldGrowth({v:1},d,{context:'new-world',inputs:explicitZero}).blocked[0].reason,/중복/);
 const nonPower={...d,sheets:{...d.sheets,Upgrade:[{...d.sheets.Upgrade[0],TypeList:[20]},d.sheets.Upgrade[1]]}};
 const indirect=buildNewWorldGrowth({v:1},nonPower,{context:'new-world',inputs:i}).candidates[0];assert.ok(indirect);close(indirect.gainLog10,Math.log10(1.5));
 const priceCut={...d,sheets:{...d.sheets,Upgrade:[{...d.sheets.Upgrade[0],TypeList:[201],ValueType:4,ValueList:[1],ValueUpList:[1]},d.sheets.Upgrade[1]]}};
 const bundled=buildNewWorldGrowth({v:1},priceCut,{context:'new-world',inputs:i}).candidates[0];assert.ok(bundled);close(bundled.gainLog10,Math.log10(1.5));close(Number(bundled.transition.inputs.__shared['currentStat:201']),2/3);
});
test('unknown target enhancement does not silently become one and a finished research stays finished',()=>{
 const i=inputs();delete i.__shared['nw:researchMultiplier:3023'];
 const r=buildNewWorldGrowth({v:1},data,{context:'new-world',inputs:i});assert.match(r.blocked.find(r=>r.id==='nw:research:3023').reason,/총 효과 배율/);
 i.__shared['nw:researchLevels']='3023:5';assert.ok(buildNewWorldGrowth({v:1},data,{context:'new-world',inputs:i}).completed.some(r=>r.id==='nw:research:3023'));
});

test('power-scored research still advances its simultaneous gold production bonus',()=>{
 const i={__shared:{'nw:researchLevels':'0','nw:researchTier':6,'nw:specialResearchTier':0,'currentStat:201':'1','nw:researchMultiplier:3066':'1','currentStat:1':'10'}};
 const c=buildNewWorldGrowth({v:1},data,{context:'new-world',objective:'power',inputs:i}).candidates.find(c=>c.id==='nw:research:3066');
 assert.ok(c);close(10**c.gainLog10,2);close(c.transition.incomeMultipliers['100:0'],2);close(Number(c.transition.inputs.__shared['currentStat:1']),20);
});
test('new-world additive current totals and downstream multipliers support values beyond double range',()=>{
 const d={...data,sheets:{...data.sheets,Tier:[{Tier:1}],Upgrade:[{Id:3011,Tier:1,MaxLevel:5,TypeList:[30],ValueType:1,ValueList:[0],ValueUpList:[20],ValueUpType:1,Cost:'10',CostUp:2,CostUpType:3}]}};
 const i={__shared:{'nw:researchLevels':'3011:1','nw:researchTier':1,'nw:specialResearchTier':0,'currentStat:201':'1','nw:researchMultiplier:3011':'1','currentStat:30':'1e400','incrementMultiplier:30':'1e399'}};
 const r=buildNewWorldGrowth({v:1,b:{AllWeaponDmg:{c:2,m:0}}},d,{context:'new-world',inputs:i}),c=r.candidates[0];assert.ok(c,JSON.stringify(r.blocked));close(c.gainLog10,Math.log10(3));
 const value=c.transition.inputs.__shared['currentStat:30'];assert.equal(Number(value.split('e')[1]),399);close(Number(value.split('e')[0]),30);
});
