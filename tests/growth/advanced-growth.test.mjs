import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buildAdvancedGrowth,destinyIntensity,blackHoleBonusLog} from '../../calc/growth/advanced-growth.js';
import {applyGrowthTransition} from '../../calc/growth/unified-growth.js';
const data=JSON.parse(fs.readFileSync(new URL('../../calc/growth/advanced-growth-data.json',import.meta.url)));
const only=(table,ids)=>({...data,sheets:{...Object.fromEntries(Object.keys(data.sheets).map(k=>[k,k.endsWith('Setting')?data.sheets[k]:[]])),[table]:data.sheets[table].filter(r=>ids.includes(r.Id))}});
const snapshot=(g={},b={},r={})=>({v:1,g,b,r});
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);
const advance=(s,inputs,c)=>{const state={snapshot:s,inputs,resources:{},levels:{},craftedStock:{},completed:[]};applyGrowthTransition(state,c.transition);return state;};

test('stellar energy uses a profile-first additive baseline and sequential updates',()=>{
 const d=only('Destiny',[2]);d.sheets.Destiny=[{...d.sheets.Destiny[0],Type:553,ValueType:1}];
 const id='advanced:Destiny:2',s=snapshot({destiny_vault:{2:{w:{c:100,m:0}}}},{StellarEnergy:{c:100,m:0}},{destiny_rank:{n:11}});
 const inputs={[id]:{'currentStat:553':'999','incrementMultiplier:553':2}};
 const out=buildAdvancedGrowth(s,d,{objective:'stat:553',inputs}),c=out.candidates[0];assert.ok(c);
 close(c.gainLog10,Math.log10(1.3));
 const baseline=out.inputDefinitions[0].fields.find(f=>f.key==='currentStat:553');assert.equal(baseline.source,'공개통계');assert.equal(Number(baseline.value),100);
 const a=advance(structuredClone(s),structuredClone(inputs),c),next=buildAdvancedGrowth(a.snapshot,d,{objective:'stat:553',inputs:a.inputs}).candidates[0];
 close(c.gainLog10+next.gainLog10,Math.log10(1.6));
 delete s.b.StellarEnergy;
 const missing=buildAdvancedGrowth(s,d,{objective:'stat:553'});
 assert.ok(missing.blocked[0].needs.includes('currentStat:553'));
});

test('singular subresearch uses both sublevels and tiny profile cost multiplier without underflow',()=>{
 const d=only('SingularityUpgrade',[30001]),s=snapshot({singular_research_levels:{'30001-m':{n:2,c:10},'30001-1':{n:4,c:10},'30001-2':{n:5,c:10}}},{RankPowerDown:{c:1,m:-400}});
 const r=buildAdvancedGrowth(s,d),c=r.candidates[0];assert.equal(c.id,'advanced:SingularityUpgrade:30001:2');close(c.costs[0].amountLog10,1746+2+20*9/10-1200);close(c.gainLog10,Math.log10(1.2));
 const after=advance(structuredClone(s),{},c);const next=buildAdvancedGrowth(after.snapshot,d,{inputs:after.inputs}).candidates[0];close(next.costs[0].amountLog10-c.costs[0].amountLog10,2);
});
test('profile subresearch levels win over stale manual overrides',()=>{
 const d=only('SingularityUpgrade',[30001]),s=snapshot({singular_research_levels:{'30001-m':{n:2,c:10},'30001-1':{n:4,c:10},'30001-2':{n:5,c:10}}},{RankPowerDown:{c:1,m:0}});
 assert.equal(buildAdvancedGrowth(s,d,{inputs:{'advanced:SingularityUpgrade:30001:2':{level:0,mainLevel:0}}}).candidates[0].from,5);
});
test('destiny remainder intensity and repeated vault investment use updated raw effect',()=>{
 assert.equal(destinyIntensity(1),1);assert.equal(destinyIntensity(10),10);assert.equal(destinyIntensity(11),15);assert.equal(destinyIntensity(12),20);
 const d=only('Destiny',[2]),s=snapshot({destiny_vault:{2:{w:{c:100,m:0}}}},{Power:{c:2,m:0}},{destiny_rank:{n:11}});
 const c=buildAdvancedGrowth(s,d).candidates[0];assert.equal(c.name,'파워 획득량 축복');assert.deepEqual(c.iconStatTypes,[2]);close(c.gainLog10,Math.log10(2.15/2));assert.equal(c.costs[0].resource,'16:0');
 const a=advance(structuredClone(s),{},c),c2=buildAdvancedGrowth(a.snapshot,d,{inputs:a.inputs}).candidates[0];close(c2.from,115);close(c.gainLog10+c2.gainLog10,Math.log10(2.3/2));
});
test('revelation profile cap and native circle/level cost are respected',()=>{
 const row=data.sheets.Revelation.find(r=>r.Type===30&&r.ValueType===2&&r.Level>0);assert.ok(row);
 const d=only('Revelation',[row.Id]),s=snapshot({revelation_levels:{[row.Id]:{n:1,c:2}}});
 const c=buildAdvancedGrowth(s,d).candidates[0],set=data.sheets.OracleSetting[0],p=row.IsMiracleCrystalCost?'RevelationMiracleCrystal':'Revelation';
 close(c.costs[0].amountLog10,Math.log10(set[p+'Cost'])+Math.log10(set[p+'CostUp'])+Math.max(0,row.Circle-1)*Math.log10(set[p+'CostUpCircle'])+Math.log10(row.CostMultiplier));
 const a=advance(structuredClone(s),{},c);assert.equal(buildAdvancedGrowth(a.snapshot,d,{inputs:a.inputs}).completed.length,1);
});

test('an unlocked zero-level revelation needs no redundant availability confirmation',()=>{
 const row=data.sheets.Revelation.find(r=>r.Type===30&&r.ValueType===2&&r.Level>0),d=only('Revelation',[row.Id]),id=`advanced:Revelation:${row.Id}`;
 const s=snapshot({revelation_levels:{[row.Id]:{c:2}}});
 const out=buildAdvancedGrowth(s,d,{inputs:{[id]:{available:false,level:1}}});
 assert.equal(out.candidates[0].from,0);
 assert.equal(out.inputDefinitions[0].fields.find(f=>f.key==='available').source,'공개통계');
 const absent=buildAdvancedGrowth(snapshot(),d,{inputs:{[id]:{level:0,cap:2}}});
 assert.ok(absent.blocked[0].needs.includes('available'));
});
test('simulation uses region final effect and common normal maps, not independent global multiplier',()=>{
 const row=data.sheets.Exploration.find(r=>r.Type===2),d=only('Exploration',[row.Id]),id=`advanced:Exploration:${row.Id}`;
 const s=snapshot({simulation_levels:{[row.Id]:{n:10,c:100}}},{},{simulation_core:{n:1}}),inputs={[id]:{regionBonus:100}};
 const c=buildAdvancedGrowth(s,d,{inputs}).candidates[0];assert.equal(c.costs[0].resource,'21:0');close(c.gainLog10,Math.log10((1+100*(1.22/1.2)/100)/2));
 const a=advance(structuredClone(s),structuredClone(inputs),c);close(a.inputs[id].regionBonus,100*1.22/1.2);
});
test('normal drive storage upgrades are not misrepresented as activation bonus',()=>{
 const d=only('CollapseDrive',[1]);const s=snapshot({drive_levels:{1:{n:5,c:10}}});assert.equal(buildAdvancedGrowth(s,d,{objective:'stat:353'}).candidates.length,0);
});
test('simulation core charges Map subtype 1 once and shares region changes with its next simulation',()=>{
 const d=only('Exploration',data.sheets.Exploration.map(r=>r.Id)),row=d.sheets.Exploration.find(r=>r.Type===2),id=`advanced:Exploration:${row.Id}`;
 const s=snapshot({simulation_levels:{...Object.fromEntries(d.sheets.Exploration.map(r=>[r.Id,{n:0,c:100}])),[row.Id]:{n:10,c:100}}},{},{simulation_core:{n:1}}),inputs={[id]:{regionBonus:100},'advanced:SimulationCore':{available:true}};
 const c=buildAdvancedGrowth(s,d,{inputs}).candidates.find(c=>c.id==='advanced:SimulationCore');assert.ok(c);assert.equal(c.costs[0].resource,'21:1');
 close(c.gainLog10,Math.log10((1+100*(1.4/1.2)/100)/2));
 const a=advance(structuredClone(s),structuredClone(inputs),c);assert.equal(a.snapshot.r.simulation_core.n,2);close(a.inputs[id].regionBonus,100*1.4/1.2);
 const next=buildAdvancedGrowth(a.snapshot,d,{inputs:a.inputs}).candidates.find(c=>c.id===id);close(next.gainLog10,Math.log10((1+100*(1.44/1.2)/100)/(1+100*(1.4/1.2)/100)));
});
test('common drive handles zero master max as uncapped, constant collapse stone price',()=>{
 const d=only('CollapseDrive',[102]),s=snapshot({drive_levels:{102:{n:3,c:999}}});
 const c=buildAdvancedGrowth(s,d,{objective:'stat:393'}).candidates[0];assert.equal(c.to,4);assert.equal(c.costs[0].resource,'133:0');close(c.gainLog10,Math.log10(8));
});
test('black hole uses cumulative invested amount and diminishing next investment',()=>{
 const d=only('DimensionBlackHole',[29002]),row=d.sheets.DimensionBlackHole[0],s=snapshot({blackhole_list:{29002:{d:true,w2:{c:1,m:20}}}}),inputs={'advanced:DimensionBlackHole:29002':{investment:'1e60'}};
 const c=buildAdvancedGrowth(s,d,{inputs}).candidates[0];close(blackHoleBonusLog(60,row),60**row.PowValue-Math.log10(row.DivideValue));assert.equal(c.costs[0].resource,'135:0');
 const a=advance(structuredClone(s),structuredClone(inputs),c),c2=buildAdvancedGrowth(a.snapshot,d,{inputs:a.inputs}).candidates[0];assert.ok(c2.gainLog10<c.gainLog10);
});
test('singular axis horizon one-time purchase uses both currencies and marks complete',()=>{
 const d=only('SingularSpace',[32011]),s=snapshot({axis_horizon_list:{32011:{d:false}}}),inputs={'advanced:SingularSpace:32011':{available:true}};
 const c=buildAdvancedGrowth(s,d,{inputs}).candidates[0];assert.equal(c.costs.length,2);close(c.gainLog10,6);
 const a=advance(structuredClone(s),inputs,c);assert.equal(buildAdvancedGrowth(a.snapshot,d,{inputs:a.inputs}).completed.length,1);
});
test('advanced main world bonuses never enter the New World objective',()=>{
 assert.equal(buildAdvancedGrowth(snapshot(),data,{context:'new-world'}).inputDefinitions.length,0);
});
