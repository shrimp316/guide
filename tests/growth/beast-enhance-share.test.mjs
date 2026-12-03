import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { beastEnhanceShare } from '../../calc/growth/beast-enhance-share.js';
import { resolveLegacyBonuses } from '../../calc/growth/legacy-bonus-model.js';
import { buildFullGrowthEfficiency } from '../../calc/growth/full-growth-adapters.js';
import { withExistingTransitions, applyGrowthTransition } from '../../calc/growth/unified-growth.js';
import { BigNumber } from '../../calc/new-world/engine/bignum.js';

const full=JSON.parse(await readFile(new URL('../../calc/growth/full-growth-data.json',import.meta.url),'utf8'));
const sources={full,upgrades:{beasts:full.targets.DivineBeast}};
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-11*Math.max(1,Math.abs(expected)),`${actual} != ${expected}`);
const strong=()=>({v:1,g:{
 beast_list:Object.fromEntries([9027,9045,9060,9072].map(id=>[id,{n:5,a:5,b:4}])),
 golden_cube_beast_levels:Object.fromEntries([9027,9045,9060,9072].map(id=>[id,{n:2,c:10}])),
 research_levels:{3093:{n:50,c:50}},war_research_levels:{3093:{n:25,c:25}},
},b:{WeaponEnhanceBonus:{c:1,m:12}}});
const candidate=(id=9027,from=4,to=5)=>({id:`existing:beast:${id}:surge:${to}`,name:'신수',contentId:'beast_stages',objective:'power',from,to,costs:[],actions:[{id:`beast:${id}:surge`,from,to}]});

test('conservative share bound agrees with native addition disappearing below binary64 precision',()=>{
 const result=beastEnhanceShare(strong(),full);
 assert.equal(result.value,1);assert.equal(result.readOnly,true);
 close(10**result.upperLog10,1250);
 const lower=BigNumber.of(10**result.lowerLog10),sum=lower.add(10**result.upperLog10);
 assert.equal(sum.m,lower.m);assert.equal(sum.e,lower.e);
 assert.match(result.sourceDetail,/하한.*상한/);
 const weak=strong();weak.g.beast_list={9027:{n:1}};weak.g.golden_cube_beast_levels={9027:{n:0,c:10}};
 assert.equal(beastEnhanceShare(weak,full),null);
 assert.notEqual(BigNumber.of(7.5).add(1250).m,BigNumber.of(7.5).m);
});

test('only the verified main-world model permits the bound and missing positive-tail state stays unknown',()=>{
 const state=strong();
 assert.equal(beastEnhanceShare(state,full,{}, {context:'new-world'}),null);
 assert.equal(beastEnhanceShare(state,{...full,dataVersion:'next'}),null);
 assert.equal(beastEnhanceShare(state,{...full,source:{sha256:'different'}}),null);
 delete state.g.war_research_levels[3093];assert.equal(beastEnhanceShare(state,full),null);
 state.g.research_levels[3093]={c:50};assert.equal(beastEnhanceShare(state,full).value,1);
 assert.equal(beastEnhanceShare(state,full,{'full:Upgrade:3093':{level:1}}),null);
 delete state.g.research_levels[3093];assert.equal(beastEnhanceShare(state,full),null);
});

test('actual expanded war levels and planned research levels increase the upper bound without master clamping',()=>{
 const state=strong(),first=beastEnhanceShare(state,full);
 state.g.war_research_levels[3093]={n:100,c:200};
 const expanded=beastEnhanceShare(state,full);close(10**expanded.upperLog10,250*17);
 const planned=beastEnhanceShare(state,full,{'full:Upgrade:3093':{level:100}});close(10**planned.upperLog10,500*17);
 assert.ok(planned.upperLog10>first.upperLog10);
 state.g.war_research_levels[3093]={n:1e15,c:1e15};assert.equal(beastEnhanceShare(state,full),null);
});

test('malformed beast levels do not manufacture a large lower bound',()=>{
 const state=strong();state.g.beast_list=Object.fromEntries([9027,9045,9060,9072].map(id=>[id,{n:9,c:10,a:5,b:5}]));
 assert.equal(beastEnhanceShare(state,full),null);
 const invalidCube=strong();invalidCube.g.beast_list={9027:{n:1}};
 invalidCube.g.golden_cube_beast_levels={9027:{n:100}}; // Missing c must use the audited master cap.
 assert.equal(beastEnhanceShare(invalidCube,full),null);
});

test('legacy automatic share wins over stale input and rebuilds after a type-70 transition',()=>{
 const state={snapshot:strong(),inputs:{'legacy:bonus:70':{'affectedShare:70':0}},resources:{},levels:{},completed:[]};
 const row=candidate(),resolved=resolveLegacyBonuses(row,state.snapshot,sources,state.inputs);
 assert.equal(resolved.error,undefined);assert.ok(resolved.gainLog10>1);
 const field=resolved.inputDefinitions.flatMap(row=>row.fields).find(field=>field.key==='affectedShare:70');
 assert.equal(field.value,1);assert.equal(field.readOnly,true);assert.equal(field.source,'공개통계');
 applyGrowthTransition(state,withExistingTransitions([{...row,...resolved}],sources,state)[0].transition);
 const next=resolveLegacyBonuses(candidate(9060),state.snapshot,sources,state.inputs);
 assert.equal(next.error,undefined);assert.ok(next.gainLog10>1);
 assert.equal(beastEnhanceShare(state.snapshot,full,state.inputs).value,1);
});

test('uncertain share retains manual fallback instead of silently using one',()=>{
 const state=strong();state.g.beast_list={9027:{n:1,a:0,b:0}};state.g.golden_cube_beast_levels={9027:{n:0,c:10}};
 const row=candidate(9027,0,1);row.actions[0].id='beast:9027:awakening';
 assert.match(resolveLegacyBonuses(row,state,sources).error,/비중.*확인 필요/);
 const result=resolveLegacyBonuses(row,state,sources,{'legacy:bonus:70':{'affectedShare:70':0.25}});
 close(10**result.gainLog10,1+0.25*(2/1.5-1));
});

test('beast threshold bonuses use the same share while later forbidden bonuses multiply the entire value',()=>{
 const row={...full.targets.DivineBeast.find(r=>r.Id===9009),TypeList:[],Ex3Type:70,Ex3ValueType:3,Ex3Value:2};
 const data={...sources,upgrades:{beasts:[row]},additional:{forbiddenBooks:[{Id:1,BonusType:[70],ValueTypeList:[3],Value:[3]}]}};
 const scenario={objective:'power',name:'선행 투자',actions:[{id:'beast:9009:awakening',from:2,to:3},{id:'forbidden:1',from:0,to:1}]};
 const automatic=resolveLegacyBonuses(scenario,strong(),data,{'legacy:bonus:70':{'affectedShare:70':0.2}});
 close(10**automatic.gainLog10,6);
 const manual=resolveLegacyBonuses(scenario,{v:1,g:{}},data,{'legacy:bonus:70':{'affectedShare:70':0.2}});
 close(10**manual.gainLog10,1.2*3);
 const forbidden=resolveLegacyBonuses({...scenario,actions:[scenario.actions[1]]},{v:1,g:{}},data);
 assert.equal(forbidden.error,undefined);close(10**forbidden.gainLog10,3);
 assert.ok(!forbidden.inputDefinitions.some(row=>row.fields.some(field=>field.key==='affectedShare:70')));
});

test('GoldenCube beast shares the automatic bound after a purchase',()=>{
 const state={snapshot:strong(),inputs:{'full:GoldenCube:9027':{'affectedShare:70':0}},resources:{},levels:{},completed:[]};
 const built=buildFullGrowthEfficiency(state.snapshot,full,{objective:'power',inputs:state.inputs});
 const cube=built.candidates.find(row=>row.id==='full:GoldenCube:9027');assert.ok(cube);assert.ok(cube.gainLog10>0.3);
 applyGrowthTransition(state,cube.transition);
 assert.equal(beastEnhanceShare(state.snapshot,full,state.inputs).value,1);
});

test('an actual research transition preserves historical data and its current level raises the later tail bound',()=>{
 const state={snapshot:strong(),inputs:{},resources:{},levels:{},completed:[]};
 state.snapshot.g.research_levels[3093]={n:1,c:50};
 // At a smaller total this additive purchase has a real observable gain;
 // at the native precision bound used above it would correctly round away.
 state.snapshot.g.beast_list={};state.snapshot.g.golden_cube_beast_levels={};
 state.snapshot.b.WeaponEnhanceBonus={c:1,m:1};
 state.inputs['full:Upgrade:3093']={level:1,researchMultiplier:1,researchEnhancement:1,'incrementMultiplier:70':1};
 const research=buildFullGrowthEfficiency(state.snapshot,full,{objective:'power',inputs:state.inputs}).candidates.find(row=>row.id==='full:Upgrade:3093');
 assert.ok(research);assert.ok(research.gainLog10>0);applyGrowthTransition(state,research.transition);
 assert.equal(state.snapshot.g.research_levels[3093].n,1);assert.equal(state.inputs['full:Upgrade:3093'].level,2);
 assert.equal(beastEnhanceShare(state.snapshot,full,state.inputs),null);
 // A later high-beast state must still include that simulated research step.
 const later=strong();later.g.research_levels=state.snapshot.g.research_levels;
 close(10**beastEnhanceShare(later,full).upperLog10,25);
 close(10**beastEnhanceShare(later,full,state.inputs).upperLog10,50);
});
