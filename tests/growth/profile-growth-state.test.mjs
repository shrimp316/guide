import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {profileCurrentLevel,profileRecordNumber,profileGroupSum,profileUpgradeReference,profileHubReference} from '../../calc/growth/profile-growth-state.js';
import {buildFullGrowthEfficiency} from '../../calc/growth/full-growth-adapters.js';
import {applyGrowthTransition} from '../../calc/growth/unified-growth.js';
const data=JSON.parse(fs.readFileSync(new URL('../../calc/growth/full-growth-data.json',import.meta.url)));
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} != ${b}`);
const innovationGroups=()=>Object.fromEntries(['innovation_levels','innovation_weapon_levels','innovation_brick_levels'].map(group=>[group,Object.fromEntries(data.actions.filter(a=>a.group===group).map(a=>[a.row.Id,{n:0,c:a.row.MaxLevel}]))]));

test('supplied levels do not require an independently optional cap and missing rows stay unknown',()=>{
 const s={v:1,g:{levels:{1:{n:3},2:{c:10},3:{n:11,c:10},4:{d:true},6:{},7:{w:{c:1,m:0}}}}};
 assert.equal(profileCurrentLevel(s,'levels',1),3);assert.equal(profileCurrentLevel(s,'levels',2),0);
 for(const id of [3,4,5,6,7])assert.equal(profileCurrentLevel(s,'levels',id),null);
 assert.equal(profileCurrentLevel(s,'levels',1,{historical:true}),null);
 assert.equal(profileCurrentLevel(s,'levels',2,{historical:true}),0);
});

test('aggregate references require complete catalogs and use all numeric axes',()=>{
 const s={v:1,g:innovationGroups()};s.g.innovation_levels[11001].n=10;s.g.innovation_weapon_levels[5011].n=4;s.g.innovation_brick_levels[2016].n=3;
 assert.equal(profileUpgradeReference(s,24,data),17);
 delete s.g.innovation_weapon_levels[5011];assert.equal(profileUpgradeReference(s,24,data),null);
 assert.equal(profileGroupSum({v:1,g:{x:{1:{n:2,a:3},2:{a:4}}}},'x',['n','a'],[1,2]),9);
 assert.equal(profileGroupSum({v:1,g:{x:{1:{n:2}}}},'x',['n'],[1,2]),null);
 const cards={v:1,g:{card_levels:Object.fromEntries(data.targets.Card.filter(r=>r.Mode!==10&&r.Grade!==7).map(r=>[r.Id,{n:2}]))}};
 assert.equal(profileUpgradeReference(cards,6,data),120);delete cards.g.card_levels[6001];assert.equal(profileUpgradeReference(cards,6,data),null);
});

test('reference ranks preserve native offsets and do not substitute historical current rank',()=>{
 const s={v:1,r:{science_rank:{n:2053},quantum_rank:{n:1578},destiny_rank:{n:260},doom_rank:{n:68},wall_distance:{n:1234},licence_rank:{n:190},ascension_step:{n:7},rank_max:{n:79},research_tier:{n:32}}};
 assert.equal(profileUpgradeReference(s,20,data),2053);assert.equal(profileUpgradeReference(s,38,data),1053);
 assert.equal(profileUpgradeReference(s,31,data),1578);assert.equal(profileUpgradeReference(s,32,data),259);
 assert.equal(profileUpgradeReference(s,34,data),67);assert.equal(profileUpgradeReference(s,37,data),7);
 assert.equal(profileUpgradeReference(s,10,data),1234);assert.equal(profileUpgradeReference(s,11,data),190);
 for(const t of [1,2,4,5,22,30,33])assert.equal(profileUpgradeReference(s,t,data),null);
 assert.equal(profileRecordNumber({v:1,r:{dimension_rank:{n:5}}},'dimension_rank','x'),0);
 assert.equal(profileRecordNumber({v:1,r:{science_rank:[]}},'science_rank'),null);
});

test('book sentence and hub totals require their own complete current catalogs',()=>{
 const s={v:1,g:{book_levels:Object.fromEntries(data.targets.Library.filter(r=>Math.floor(r.Id/1000)===25).map(r=>[r.Id,{n:2,c:10}])),sentence_levels:Object.fromEntries(data.targets.Exploration.map(r=>[r.Id,{n:3}]))}};
 assert.equal(profileUpgradeReference(s,40,data),36);assert.equal(profileUpgradeReference(s,41,data),24);
 s.g.hub_levels=Object.fromEntries(data.actions.filter(a=>a.group==='hub_levels').map(a=>[a.row.Id,{n:1}]));
 assert.equal(profileHubReference(s,12,data),16);assert.equal(profileHubReference(s,20,data),null);
 delete s.g.hub_levels[23];assert.equal(profileHubReference(s,12,data),null);
 delete s.g.sentence_levels[1];assert.equal(profileUpgradeReference(s,41,data),null);
});

test('hub investments update their own sum reference and other active sum-dependent hubs',()=>{
 const g={hub_levels:Object.fromEntries(data.actions.filter(a=>a.group==='hub_levels').map(a=>[a.row.Id,{n:1}]))};
 const s={v:1,g,b:{QuantumPoint:1}};
 const rows=buildFullGrowthEfficiency(s,data,{objective:'stat:530',inputs:{'full:NetworkHub:11':{reference:3}}}).candidates;
 const own=rows.find(c=>c.id==='full:NetworkHub:23');assert.ok(own);
 const other=rows.find(c=>c.id==='full:NetworkHub:11');assert.ok(other);
 assert.ok(other.effects.some(e=>e.referenceTarget===23));
 const state={snapshot:structuredClone(s),inputs:{'full:NetworkHub:11':{reference:3}},resources:{},levels:{},completed:[]};
 applyGrowthTransition(state,other.transition);
 const global=state.snapshot.b.QuantumPoint;close(global.c*1000**global.m,10**other.gainLog10);
 close(other.transition.incomeMultipliers['125:0'],10**other.gainLog10);
 const next=buildFullGrowthEfficiency(state.snapshot,data,{objective:'stat:530',inputs:state.inputs}).candidates.find(c=>c.id==='full:NetworkHub:11');assert.equal(next.from,2);
 applyGrowthTransition(state,next.transition);close(state.snapshot.b.QuantumPoint.c*1000**state.snapshot.b.QuantumPoint.m,10**(other.gainLog10+next.gainLog10));
 const manual=buildFullGrowthEfficiency({v:1,g},data,{objective:'stat:530',inputs:{'full:NetworkHub:11':{reference:3},__shared:{'currentStat:530':100}}}).candidates.find(c=>c.id==='full:NetworkHub:11');
 close(manual.transition.inputs.__shared['currentStat:530'],100*10**manual.gainLog10);
 const row=data.actions.find(a=>a.id==='full:NetworkHub:23').row;
 close(own.gainLog10,Math.log10((1+(row.Value+row.ValueUp*2)*17/100)/(1+(row.Value+row.ValueUp)*16/100)));
});

test('known historical zero starts automatically and simulated research does not buy level zero twice',()=>{
 const a=data.actions.find(a=>a.formula==='research'&&a.row.Id===3066);
 const state={snapshot:{v:1,g:{research_levels:{3066:{c:10}}},b:{ResearchCostDown:1}},inputs:{[a.id]:{available:true,researchEnhancement:1,level:9}},resources:{},levels:{},completed:[]};
 const c=buildFullGrowthEfficiency(state.snapshot,{...data,actions:[a]},{inputs:state.inputs}).candidates[0];assert.equal(c.from,0);
 applyGrowthTransition(state,c.transition);
 const next=buildFullGrowthEfficiency(state.snapshot,{...data,actions:[a]},{inputs:state.inputs}).candidates[0];assert.equal(next.from,1);assert.equal(next.to,2);
});

test('active innovation cube multiplier cancels unknown raw references and follows simulated levels',()=>{
 const a=data.actions.find(a=>a.formula==='cube'&&a.row.Id===11001);
 const state={snapshot:{v:1,g:{golden_cube_innovation_levels:{11001:{n:1}},innovation_levels:{11001:{n:5}}}},inputs:{[a.id]:{level:8}},resources:{},levels:{},completed:[]};
 const result=buildFullGrowthEfficiency(state.snapshot,{...data,actions:[a]},{objective:'gold',inputs:state.inputs}),c=result.candidates[0];assert.ok(c);
 assert.ok(result.inputDefinitions[0].fields.every(f=>f.source==='공개통계'));
 close(c.gainLog10,Math.log10(a.row.Bonus));applyGrowthTransition(state,c.transition);
 assert.equal(buildFullGrowthEfficiency(state.snapshot,{...data,actions:[a]},{objective:'gold',inputs:state.inputs}).candidates[0].from,2);
 state.snapshot.g.innovation_levels[11001].n=0;
 const blocked=buildFullGrowthEfficiency(state.snapshot,{...data,actions:[a]},{objective:'gold',inputs:state.inputs});assert.equal(blocked.candidates.length,0);assert.deepEqual(blocked.blocked[0].needs,[]);
});

test('research multiplier targets reuse current levels already supplied without claiming profile provenance',()=>{
 const a=data.actions.find(a=>a.formula==='war'&&(data.targets.Upgrade.find(r=>r.Id===a.row.TargetId)?.ValueType===3));assert.ok(a);
 const result=buildFullGrowthEfficiency({v:1,g:{war_research_levels:{[a.row.Id]:{n:1}}}},{...data,actions:[a]},{objective:`stat:${data.targets.Upgrade.find(r=>r.Id===a.row.TargetId).TypeList[0]}`,inputs:{[`full:Upgrade:${a.row.TargetId}`]:{level:1}}});
 assert.ok(result.candidates[0]);assert.ok(result.candidates[0].stateProvenance.some(f=>f.field.startsWith('targetLevel:')&&f.source==='사용자입력'));
 assert.ok(!result.inputDefinitions[0].fields.some(f=>f.key.startsWith('target:')));
});

test('innovation totals advance the active research-cost reference even for a power investment',()=>{
 const groups=innovationGroups();groups.innovation_levels[11001].n=1000;groups.innovation_levels[11002].n=1000;groups.innovation_levels[11016].n=1;groups.innovation_levels[11039].n=1;
 const s={v:1,g:groups,b:{ResearchCostDown:{c:1,m:0}}};
 const c=buildFullGrowthEfficiency(s,data).candidates.find(c=>c.id==='full:Innovation:11039');assert.ok(c);
 const cost=c.transition.snapshot.find(p=>p.path[1]==='ResearchCostDown');assert.ok(cost);close(cost.value.c*1000**cost.value.m,2002/2003);
});
