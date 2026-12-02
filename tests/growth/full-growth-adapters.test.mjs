import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildFullGrowthEfficiency, fullGrowthCost, fullGrowthValue, innovationTargetRatios, devilTargetRatios } from '../../calc/growth/full-growth-adapters.js';
import { applyGrowthTransition } from '../../calc/growth/unified-growth.js';
const data=JSON.parse(await readFile(new URL('../../calc/growth/full-growth-data.json',import.meta.url),'utf8'));
const direct=JSON.parse(await readFile(new URL('../../calc/growth/direct-data.json',import.meta.url),'utf8'));
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} != ${b}`);

test('one research updates simultaneous production and cost reductions outside the scoring objective',()=>{
  const contract=data.actions.find(a=>a.formula==='research'&&a.row.Id===3066);
  const first=buildFullGrowthEfficiency({v:1,g:{},b:{ResearchCostDown:{c:1,m:0},Gold:{c:10,m:0}}},{...data,actions:[contract]},{objective:'power',inputs:{[contract.id]:{level:0,available:true,researchEnhancement:1}}}).candidates[0];
  assert.ok(first);close(10**first.gainLog10,2);close(first.transition.incomeMultipliers['100:0'],2);
  close(first.transition.snapshot.find(p=>p.path[1]==='Gold').value.c,20);
  const mirror=data.actions.find(a=>a.formula==='research'&&a.row.Id===3283);
  const state={snapshot:{v:1,g:{},b:{ResearchCostDown:{c:1,m:0},BlockHpDown:{c:1,m:0}}},inputs:{[mirror.id]:{level:1}},resources:{},levels:{},completed:[]};
  const before=buildFullGrowthEfficiency(state.snapshot,{...data,actions:[mirror]},{objective:'brick',inputs:state.inputs}).candidates[0];
  close(10**before.gainLog10,1.5);applyGrowthTransition(state,before.transition);
  const next=buildFullGrowthEfficiency(state.snapshot,{...data,actions:[mirror]},{objective:'brick',inputs:state.inputs}).candidates[0];
  close(next.costs[0].amountLog10,650+Math.log10(25*2/3));
});

test('targeted cosmic star upgrades use multiplier and exponent branches with profile current distance',()=>{
  const rows=data.actions.filter(a=>a.table==='CosmicLab'&&[201,401].includes(a.row.Id));
  const snapshot={v:1,g:{cosmic_lab_levels:{201:{n:2,c:100},401:{n:2,c:100}},star_sign_distances:{27001:{w:{c:1,m:2},w2:{c:1,m:8}}}}};
  const result=buildFullGrowthEfficiency(snapshot,{...data,actions:rows},{objective:'stat:30',inputs:{__shared:{'starDistance:27001':'1e100'}}});
  assert.equal(result.candidates.length,2);
  close(result.candidates.find(a=>a.id.endsWith(':201')).gainLog10,Math.log10(1.12/1.06));
  close(result.candidates.find(a=>a.id.endsWith(':401')).gainLog10,3*.4*.05);
  const distance=result.inputDefinitions.find(a=>a.id.endsWith(':401')).fields.find(f=>f.key==='starDistance:27001');
  assert.equal(distance.source,'공개통계');
  assert.equal(distance.value,'1e6');
  snapshot.g.star_sign_distances[27001].w={c:0,m:0};
  const zero=buildFullGrowthEfficiency(snapshot,{...data,actions:[rows.find(a=>a.row.Id===401)]},{objective:'stat:30'});
  assert.equal(zero.candidates.length,0);
  assert.deepEqual(zero.blocked[0].needs,[]);
});

test('extraction preserves all 86 families and excludes already-connected costs',()=>{
  assert.equal(data.families.length,86);
  assert.equal(new Set(data.actions.map(a=>a.id)).size,data.actions.length);
  assert.ok(data.actions.length>900);
  const cosmic=data.actions.filter(a=>a.table==='CosmicLab');
  assert.ok(cosmic.every(a=>!direct.cosmicLab.some(old=>old.Id===a.row.Id)));
  assert.ok(data.actions.every(a=>a.row.recordKey&&!a.row.unknownFields));
});

test('first additive research adds its full first-level value, not only the step',()=>{
  const original=data.actions.find(a=>a.formula==='research');
  const action={...original,row:{...original.row,Id:99001,TypeList:[30],ValueType:1,ValueList:[50],ValueUpList:[10],ValueUpType:1}};
  const result=buildFullGrowthEfficiency({v:1,g:{},b:{ResearchCostDown:1}},{...data,actions:[action]},{objective:'power',inputs:{[action.id]:{level:0,available:true,researchEnhancement:1,'currentStat:30':100,'incrementMultiplier:30':1}}});
  assert.equal(result.candidates.length,1);
  close(result.candidates[0].gainLog10,Math.log10(1.6));
});
test('truth cost is linear; quantum cost and effect are exponential',()=>{
  const truth=data.actions.find(a=>a.table==='TruthUpgrade'&&a.row.Id===23002);
  close(fullGrowthCost(truth,4)[0].amountLog10,Math.log10(250));
  const quantum=data.actions.find(a=>a.table==='QuantumUpgrade'&&a.row.Id===20001);
  close(fullGrowthCost(quantum,3)[0].amountLog10,Math.log10(33)); // small-cost truncation
  close(fullGrowthValue(quantum,{base:1,up:1.05,valueType:3},3),1.05**3);
});
test('cosmic arithmetic-series effects differ from ordinary linear upgrades',()=>{
  const action={formula:'cosmic',row:{ValueUpType:1}};
  close(fullGrowthValue(action,{base:10,up:3,valueType:2},4),58);
  const box={formula:'cosmicBox',row:{ValueUpType:3}};
  close(fullGrowthValue(box,{base:10,up:3,valueType:3},0),0);
  close(fullGrowthValue(box,{base:10,up:3,valueType:3},4),270);
});
test('profile wins over manual input and candidate advances the profile copy',()=>{
  const action=data.actions.find(a=>a.table==='QuantumUpgrade'&&a.row.Id===20001);
  const subset={...data,actions:[action]};
  const snapshot={v:1,g:{quantum_upgrades:{20001:{n:3,c:500}}},b:{}};
  const result=buildFullGrowthEfficiency(snapshot,subset,{objective:'science',inputs:{[action.id]:{level:100}}});
  assert.equal(result.candidates.length,1);
  assert.equal(result.candidates[0].from,3);
  assert.equal(result.inputDefinitions[0].fields.find(f=>f.key==='level').source,'공개통계');
  assert.deepEqual(result.candidates[0].transition.snapshot,[{path:['g','quantum_upgrades','20001','n'],value:4}]);
  close(result.candidates[0].transition.incomeMultipliers['105:0'],1.05);
  assert.equal(snapshot.g.quantum_upgrades[20001].n,3);
});
test('research historical maximum does not silently become current level',()=>{
  const action=data.actions.find(a=>a.table==='Upgrade'&&a.row.Id===3011);
  const snapshot={v:1,g:{research_levels:{3011:{n:10,c:10}}},b:{ResearchCostDown:0.5}};
  const result=buildFullGrowthEfficiency(snapshot,{...data,actions:[action]},{objective:'stat:20'});
  assert.equal(result.candidates.length,0);
  assert.ok(result.blocked[0].needs.includes('level'));
  const resolved=buildFullGrowthEfficiency(snapshot,{...data,actions:[action]},{objective:'stat:20',inputs:{[action.id]:{level:1,researchEnhancement:1}}});
  assert.equal(resolved.candidates[0].from,1);
  close(resolved.candidates[0].costs[0].amountLog10,Math.log10(15));
});
test('missing state remains unknown, completed levels remain complete',()=>{
  const action=data.actions.find(a=>a.table==='QuantumUpgrade'&&a.row.Id===20001), subset={...data,actions:[action]};
  assert.equal(buildFullGrowthEfficiency({v:1,g:{}},subset,{objective:'science'}).candidates.length,0);
  const complete=buildFullGrowthEfficiency({v:1,g:{quantum_upgrades:{20001:{n:500,c:500}}}},subset,{objective:'science'});
  assert.equal(complete.completed.length,1);
  assert.equal(complete.candidates.length,0);
});
test('hyper reference changes percent effect and is not assumed to be one',()=>{
  const action=data.actions.find(a=>a.table==='OvermindHyper'&&a.row.Id===41001), subset={...data,actions:[action]};
  const snapshot={v:1,g:{hyper_levels:{41001:{n:1,c:10}}}};
  assert.ok(buildFullGrowthEfficiency(snapshot,subset,{objective:'quantum'}).blocked[0].needs.includes('reference'));
  const result=buildFullGrowthEfficiency(snapshot,subset,{objective:'quantum',inputs:{[action.id]:{reference:5}}});
  close(result.candidates[0].gainLog10,Math.log10(2/1.5));
});
test('additive transitions update all existing shared total inputs',()=>{
  const action={id:'full:test:1',contentId:'truth_research',family:'test',formula:'truth',group:'truth_research_levels',row:{Id:1,label:'test',recordKey:'test',MaxLevel:10,TypeList:[320],ValueTypeList:[1],Value:[0],ValueUp:[10],Cost:'10',CostUp:5}};
  const snapshot={v:1,g:{truth_research_levels:{1:{n:1,c:10}}}};
  const result=buildFullGrowthEfficiency(snapshot,{...data,actions:[action]},{objective:'science',inputs:{[action.id]:{'currentStat:320':100,'incrementMultiplier:320':2},other:{'currentStat:320':100}}});
  close(result.candidates[0].transition.inputs.other['currentStat:320'],120);
  close(result.candidates[0].transition.incomeMultipliers['105:0'],1.2);
});

test('large public additive totals are automatic and advance global profile bonuses',()=>{
  const action={id:'full:test:1',contentId:'truth_research',family:'test',formula:'truth',group:'truth_research_levels',row:{Id:1,label:'test',recordKey:'test',MaxLevel:10,TypeList:[320],ValueTypeList:[1],Value:[0],ValueUp:[5e307],Cost:'10',CostUp:5}};
  const snapshot={v:1,g:{truth_research_levels:{1:{n:1,c:10}}},b:{SciencePoint:{c:10,m:103}}};
  const built=buildFullGrowthEfficiency(snapshot,{...data,actions:[action]},{objective:'science',inputs:{[action.id]:{'currentStat:320':100,'incrementMultiplier:320':1}}});
  const row=built.candidates[0];assert.ok(row);close(row.gainLog10,Math.log10(1.005));
  assert.equal(built.inputDefinitions[0].fields.find(f=>f.key==='currentStat:320').source,'공개통계');
  const bonus=row.transition.snapshot.find(p=>p.path[0]==='b').value;
  close(Math.log10(bonus.c)+3*bonus.m,310+Math.log10(1.005));
  assert.equal(snapshot.b.SciencePoint.c,10);
});

test('global multiplier updates public bonus and shared total before other adapter rebuilds',()=>{
  const action=data.actions.find(a=>a.table==='QuantumUpgrade'&&a.row.Id===20001);
  const snapshot={v:1,g:{quantum_upgrades:{20001:{n:3,c:500}}},b:{SciencePoint:{c:200,m:0}}};
  const built=buildFullGrowthEfficiency(snapshot,{...data,actions:[action]},{objective:'science',inputs:{other:{'currentStat:320':999}}});
  const row=built.candidates[0],bonus=row.transition.snapshot.find(p=>p.path[0]==='b').value;
  close(bonus.c,210);close(row.transition.inputs.__shared['currentStat:320'],210);
  close(row.transition.inputs.other['currentStat:320'],210);
});

test('type 70 patches the weighted layer total while additive total changes need no layer share',()=>{
  const row={Id:1,label:'test',recordKey:'test',MaxLevel:10,TypeList:[70],ValueTypeList:[3],Value:[0],ValueUp:[2],Cost:'10',CostUp:2};
  const action={id:'full:test:70',contentId:'quantum',family:'test',formula:'quantum',group:'quantum_upgrades',row};
  const snapshot={v:1,g:{quantum_upgrades:{1:{n:1,c:10}}},b:{WeaponEnhanceBonus:{c:100,m:0}}};
  const built=buildFullGrowthEfficiency(snapshot,{...data,actions:[action]},{objective:'power',inputs:{[action.id]:{'affectedShare:70':.8}}});
  const candidate=built.candidates[0];close(10**candidate.gainLog10,1.8);
  close(candidate.transition.snapshot.find(p=>p.path[0]==='b').value.c,180);
  const additive={...action,formula:'truth',row:{...row,ValueTypeList:[1],ValueUp:[10]}};
  const added=buildFullGrowthEfficiency(snapshot,{...data,actions:[additive]},{objective:'power',inputs:{[action.id]:{'incrementMultiplier:70':1}}});
  close(10**added.candidates[0].gainLog10,1.1);
  assert.ok(!added.inputDefinitions[0].fields.some(f=>f.key==='affectedShare:70'));
});
test('war research consumes power and upgrades the current target contribution',()=>{
  const action=data.actions.find(a=>a.formula==='war'&&a.row.Id===3011);
  const snapshot={v:1,g:{war_research_levels:{3011:{n:1,c:25}}}};
  const key='target:Upgrade:3011:20';
  const result=buildFullGrowthEfficiency(snapshot,{...data,actions:[action]},{objective:'stat:20',inputs:{[action.id]:{[key]:116}}});
  assert.equal(result.candidates.length,1);
  assert.equal(result.candidates[0].costs[0].resource,'101:0');
  close(result.candidates[0].gainLog10,Math.log10(2.32/2.16));
  close(result.candidates[0].transition.inputs[action.id][key],132);
});
test('overmind quantum reuses known target levels and its cost is linear',()=>{
  const action=data.actions.find(a=>a.formula==='overmindQuantum'&&a.row.Id===37001);
  const snapshot={v:1,g:{quantum_enhance_levels:{37001:{n:1,c:5}},quantum_upgrades:{20001:{n:4,c:500}}}};
  const result=buildFullGrowthEfficiency(snapshot,{...data,actions:[action]},{objective:'science'});
  assert.equal(result.candidates.length,1);
  close(result.candidates[0].gainLog10,Math.log10(2));
  close(result.candidates[0].costs[0].amountLog10,Math.log10(75));
  assert.ok(!result.inputDefinitions[0].fields.some(f=>f.key.startsWith('target:')));
  assert.equal(result.candidates[0].stateProvenance.find(f=>f.field.startsWith('targetLevel:')).source,'공개통계');
});
test('weapon innovation recalculates every affected target when the global count increases',()=>{
  const a={id:'a',formula:'innovationTarget',row:{Id:5001,IncludeAllUpper:true}},b={id:'b',formula:'innovationTarget',row:{Id:5002,IncludeAllUpper:false}};
  const subset={actions:[a,b],settings:{InnovationSetting:{UpgradeBonus:10,WeaponUpgradeBonus:1}},targets:{Weapon:[{Id:5001},{Id:5002}]}};
  const ratios=innovationTargetRatios(a,subset,{5001:1,5002:2},new Map([[5001,0.5],[5002,0.5]]));
  close(ratios.get(5001),(1+0.1*2*1.04)/(1+0.1*1*1.03));
  close(ratios.get(5002),ratios.get(5001)*(1+0.1*2*1.04)/(1+0.1*2*1.03));
});
test('devil corruption includes cumulative level contributions to later active rows',()=>{
  const a={formula:'devil',row:{Id:16,IncludeAllUpper:true}},b={formula:'devil',row:{Id:17,IncludeAllUpper:false}};
  const subset={actions:[a,b],settings:{DevilOrderSetting:{RankUpgradeValue:1.01}},targets:{}};
  close(devilTargetRatios(a,subset,new Map([[17,1]])).get(17),1.01**2);
});
test('shared target weights and all profile levels yield a sequential innovation candidate',()=>{
  const action=data.actions.find(a=>a.formula==='innovationTarget'&&a.row.Id===5011);
  const rows=data.actions.filter(a=>a.formula==='innovationTarget'&&a.group===action.group);
  const group=Object.fromEntries(rows.map(a=>[a.row.Id,{n:a.row.Id===5011?1:0,c:a.row.MaxLevel}]));
  const result=buildFullGrowthEfficiency({v:1,g:{[action.group]:group}},data,{objective:'power',inputs:{__shared:{'contributionWeights:30':'5011:1'}}});
  const found=result.candidates.find(a=>a.id===action.id);
  assert.ok(found);
  close(found.gainLog10,Math.log10(1.204/1.101));
  assert.equal(found.transition.inputs.__shared['contributionWeights:30'],'5011:1');
});
test('research percent effects include war AI and target enhancements; BigNumber profile costs are automatic',()=>{
  const action=data.actions.find(a=>a.formula==='research'&&a.row.Id===3011);
  const war=data.actions.find(a=>a.formula==='war'&&a.row.TargetId===3011);
  const snapshot={v:1,g:{war_research_levels:{3011:{n:1,c:25}}},b:{ResearchCostDown:{c:500,m:-1}}};
  const result=buildFullGrowthEfficiency(snapshot,{...data,actions:[action,war]},{objective:'stat:20',inputs:{[action.id]:{level:1,researchEnhancement:2}}});
  const row=result.candidates.find(c=>c.id===action.id);
  close(row.gainLog10,Math.log10(3.32/2.16)); // raw 50*1.16*2 -> 100*1.16*2
  close(row.costs[0].amountLog10,Math.log10(15));
  assert.equal(result.inputDefinitions.find(c=>c.id===action.id).fields.find(f=>f.key==='researchMultiplier').source,'공개통계');
});
