import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildSupplementaryGrowth } from '../../calc/growth/supplementary-growth.js';
import { recommendUnifiedGrowth } from '../../calc/growth/unified-growth.js';
const data=JSON.parse(readFileSync(new URL('../../calc/growth/supplementary-growth-data.json',import.meta.url)));
const empty=()=>({v:1,g:{},r:{},c:{},b:{}});

test('profile rune totals replace stale manual additive baselines and update the next tech step',()=>{
  const tech={metadata:{maxPoints:100,expansionThreshold:24},nodes:[
    {id:1,name:'rune one',circle:1,number:1,x:0,y:0,right:true,effects:[{typeCode:113,value:10,valueTypeCode:1}]},
    {id:2,name:'rune two',circle:2,number:2,x:1,y:0,left:true,effects:[{typeCode:113,value:10,valueTypeCode:1}]},
  ],milestones:[]};
  const snapshot=empty();snapshot.b.Rune={c:100};
  const inputs={__shared:{techNodes:'0'},'supp:tech:1':{'currentStat:113':'999','incrementMultiplier:113':2},'supp:tech:2':{'incrementMultiplier:113':2}};
  const subset={...data,dimensionTech:tech};
  const result=recommendUnifiedGrowth({snapshot,objective:'stat:113',steps:2,inputs,resources:{'dimension-tech-point':{balance:'2',incomePerHour:'1'}},buildCandidates:state=>buildSupplementaryGrowth(state.snapshot,subset,{objective:'stat:113',inputs:state.inputs})});
  assert.equal(result.route.length,2);
  assert.ok(Math.abs(10**result.totalGainLog10-1.4)<1e-10);
  const field=buildSupplementaryGrowth(snapshot,subset,{objective:'stat:113',inputs}).inputDefinitions.find(row=>row.id==='supp:tech:1').fields.find(field=>field.key==='currentStat:113');
  assert.equal(field.source,'공개통계');assert.equal(Number(field.value),100);
  delete snapshot.b.Rune;
  const missing=buildSupplementaryGrowth(snapshot,subset,{objective:'stat:113',inputs:{__shared:{techNodes:'0'}}});
  assert.ok(missing.blocked.find(row=>row.id==='supp:tech:1').needs.includes('currentStat:113'));
});

test('common weapon weights override stale per-action shares and declare affected targets',()=>{
  const snapshot=empty();snapshot.g.soul_upgrade_levels={5002:{n:2,a:2,c:9999}};snapshot.g.soul_enhance_levels={5002:{n:1,a:1,c:5}};
  const id='supp:soul:5002:upgrade:damage';
  const built=buildSupplementaryGrowth(snapshot,data,{objective:'power',inputs:{__shared:{'contributionWeights:30':'5002:0.25,5003:0.75'},[id]:{affectedShare:0.9}}});
  const row=built.candidates.find(r=>r.id===id);assert.ok(row);
  assert.deepEqual(row.targetBinding,{type:30,targetIds:[5002],key:'affectedShare'});
  const local=row.transition.localTargetEffects[0];
  assert.ok(Math.abs(10**row.gainLog10-(1+.25*(local.localRatio-1)))<1e-12);
  assert.equal(built.inputDefinitions.find(r=>r.id===id).fields.find(f=>f.key==='affectedShare').value,.25);
});

test('dimension tech uses active node IDs, exact point costs, connections and sequential shared state',()=>{
  const snapshot=empty();snapshot.r.tech_nodes={n:99};
  const built=buildSupplementaryGrowth(snapshot,data,{objective:'power',inputs:{__shared:{techNodes:'0'}}});
  const row=built.candidates.find(r=>r.id==='supp:tech:16103');assert.ok(row);
  assert.ok(Math.abs(10**row.gainLog10-11)<1e-12);
  assert.equal(row.costs[0].resource,'dimension-tech-point');assert.equal(Number(row.costs[0].amount),1);
  assert.equal(row.transition.inputs.__shared.techNodes,'16103');
  const dual=built.candidates.find(r=>r.id==='supp:tech:16101');assert.ok(dual);
  assert.ok(Math.abs(10**dual.gainLog10-6)<1e-12);assert.ok(Math.abs(dual.transition.incomeMultipliers['100:0']-6)<1e-12);
  const result=recommendUnifiedGrowth({snapshot,objective:'power',steps:2,inputs:{__shared:{techNodes:'0'}},resources:{'dimension-tech-point':{balance:'2',incomePerHour:'1'}},buildCandidates:state=>{
    const out=buildSupplementaryGrowth(state.snapshot,data,{objective:'power',inputs:state.inputs});out.candidates=out.candidates.filter(r=>['supp:tech:16103','supp:tech:16101'].includes(r.id));return out;
  }});
  assert.equal(result.route.length,2);assert.ok(Math.abs(10**result.totalGainLog10-66)<1e-10);
});

test('dimension expansion direct bonuses stay in dive context while milestones apply in main',()=>{
  const tech={metadata:{maxPoints:100,expansionThreshold:1},nodes:[{id:1,name:'root',circle:1,number:1,x:0,y:0,right:true,effects:[]},{id:2,name:'expansion',circle:2,number:2,x:1,y:0,expansion:true,effects:[{typeCode:2,value:5,valueTypeCode:3}]}],milestones:[{level:1,typeCode:2,value:3,valueTypeCode:3}]};
  const subset={...data,dimensionTech:tech},inputs={__shared:{techNodes:'1'}};
  const main=buildSupplementaryGrowth(empty(),subset,{objective:'power',inputs}).candidates.find(r=>r.id==='supp:tech:2');
  const dive=buildSupplementaryGrowth(empty(),subset,{objective:'power',inputs,context:'dimension-dive'}).candidates;
  assert.ok(Math.abs(10**main.gainLog10-3)<1e-12);
  assert.equal(dive.length,1);assert.ok(Math.abs(10**dive[0].gainLog10-15)<1e-12);
});

test('weapon enhancement effect applies its multiplicative-layer share to the public total',()=>{
  const tech={metadata:{maxPoints:100,expansionThreshold:24},nodes:[{id:1,name:'enhance',circle:1,number:1,x:0,y:0,effects:[{typeCode:70,value:100,valueTypeCode:2}]}],milestones:[]};
  const snapshot=empty();snapshot.b.WeaponEnhanceBonus={c:100,m:0};
  const built=buildSupplementaryGrowth(snapshot,{...data,dimensionTech:tech},{objective:'power',inputs:{__shared:{techNodes:'0'},'supp:tech:1':{'affectedShare:70':.25}}});
  const row=built.candidates.find(r=>r.id==='supp:tech:1');assert.ok(row);
  assert.ok(Math.abs(10**row.gainLog10-1.25)<1e-12);
  assert.ok(Math.abs(row.transition.inputs[row.id]['affectedShare:70']-.4)<1e-12);
  assert.ok(Math.abs(row.transition.snapshot.find(p=>p.path[1]==='WeaponEnhanceBonus').value.c-125)<1e-10);
});

test('altar ignores achieved record and includes both known war AI and absent target enhancement',()=>{
  const snapshot=empty();snapshot.r.soul_altar_level={n:50};snapshot.g.war_altar_levels={1001:{n:2,c:8}};
  const id='supp:soul-altar';
  const missing=buildSupplementaryGrowth(snapshot,data,{objective:'gold',inputs:{[id]:{level:0}}});
  assert.ok(missing.blocked.find(r=>r.id===id).needs.includes('altarEnhancement'));
  const built=buildSupplementaryGrowth(snapshot,data,{objective:'gold',inputs:{[id]:{level:0,warLevel:99,altarEnhancement:2}}});
  const row=built.candidates.find(r=>r.id===id);assert.ok(row);assert.equal(row.from,0);
  assert.ok(Math.abs(10**row.gainLog10-15)<1e-10);
  assert.equal(built.inputDefinitions.find(r=>r.id===id).fields.find(f=>f.key==='warLevel').source,'공개통계');
});

test('science production reads profile before overrides, charges distinct currencies and scales superexponentially',()=>{
  const snapshot=empty();snapshot.g.science_production={innovation:{n:2,c:5000},devil:{n:3,c:500},war:{n:4,c:500},cube:{n:5,c:500}};
  const out=buildSupplementaryGrowth(snapshot,data,{objective:'science',inputs:{'supp:science:innovation':{level:99}}});
  const rows=out.candidates.filter(x=>x.contentId==='science');assert.equal(rows.length,4);
  assert.equal(rows[0].from,2);assert.equal(rows[0].costs[0].resource,'105:0');
  assert.deepEqual(rows.map(x=>x.costs[0].resource),['105:0','102:0','101:0','100:0']);
  assert.ok(Math.abs(rows[1].costs[0].amountLog10-(22+3*Math.log10(2.5)*1.01**3))<1e-12);
  assert.equal(rows[0].transition.incomeMultipliers['105:0'],1.05);
});

test('cap-only science and quantum production rows establish zero and purchase availability',()=>{
  const snapshot=empty();snapshot.g.science_production=Object.fromEntries(['innovation','devil','war','cube'].map(id=>[id,{c:500}]));snapshot.g.quantum_production={quantum:{c:500},science:{c:500}};
  for(const [objective,prefix,ids] of [['science','science',['innovation','devil','war','cube']],['stat:530','quantum',['quantum','science']]]){
    const inputs=Object.fromEntries(ids.map(id=>[`supp:${prefix}:${id}`,{level:99,available:false}]));
    const out=buildSupplementaryGrowth(snapshot,data,{objective,inputs});
    for(const id of ids){
      const actionId=`supp:${prefix}:${id}`,candidate=out.candidates.find(row=>row.id===actionId);assert.ok(candidate);assert.equal(candidate.from,0);
      const availability=out.inputDefinitions.find(row=>row.id===actionId).fields.find(field=>field.key==='available');assert.equal(availability.source,'공개통계');assert.equal(availability.value,true);
    }
    const missing=buildSupplementaryGrowth(empty(),data,{objective,inputs:Object.fromEntries(ids.map(id=>[`supp:${prefix}:${id}`,{level:0}]))});
    assert.ok(missing.blocked.find(row=>row.id===`supp:${prefix}:${ids[0]}`).needs.includes('available'));
  }
});

test('unified route recalculates supplementary prices and profile levels without editing source',()=>{
  const snapshot=empty();snapshot.g.science_production={innovation:{n:2,c:5000}};
  const result=recommendUnifiedGrowth({snapshot,objective:'science',steps:2,resources:{'105:0':{incomePerHour:'100',balance:'10000'}},buildCandidates:state=>buildSupplementaryGrowth(state.snapshot,data,{objective:'science',inputs:state.inputs})});
  assert.equal(result.route.length,2);assert.equal(snapshot.g.science_production.innovation.n,2);
  assert.equal(result.route[0].from,2);assert.equal(result.route[1].from,3);
  assert.ok(Math.abs(result.route[1].costs[0].amountLog10-result.route[0].costs[0].amountLog10-Math.log10(1.25))<1e-12);
});

test('ordinary card quote consumes exact copies and spellbooks independently of displayed level',()=>{
  const snapshot=empty();snapshot.g.card_levels={6001:{n:2,c:10}};
  const result=buildSupplementaryGrowth(snapshot,data,{objective:'gold',inputs:{'supp:card:6001':{targetMultiplier:1,level:8}}});
  const row=result.candidates.find(x=>x.id==='supp:card:6001');assert.ok(row);assert.equal(row.from,2);
  const quote=data.sheets.CardLevel.find(x=>x.Level===3);
  assert.equal(Number(row.costs.find(c=>c.resource==='card:6001').amount),quote.CountNormal);
  assert.equal(Number(row.costs.find(c=>c.resource==='103:0').amount),quote.SpellBookNormal);
  assert.equal(result.resources['card:6001'].snapshotKey,null);
  assert.equal(result.inputDefinitions.find(x=>x.id===row.id).fields.find(f=>f.key==='level').source,'공개통계');
});

test('a cap-only card profile proves it is unowned and cannot be overridden as available',()=>{
  const snapshot=empty();snapshot.g.card_levels={6001:{c:10}};
  const id='supp:card:6001',out=buildSupplementaryGrowth(snapshot,data,{objective:'gold',inputs:{[id]:{available:true,level:2}}});
  assert.ok(!out.candidates.some(row=>row.id===id));
  const availability=out.inputDefinitions.find(row=>row.id===id).fields.find(field=>field.key==='available');
  assert.equal(availability.source,'공개통계');assert.equal(availability.value,false);
});

test('owned New World multiplicative cards do not require a cancelling target multiplier',()=>{
  const id='supp:card:6506',options={context:'new-world',objective:'gold',inputs:{[id]:{level:2}}};
  const out=buildSupplementaryGrowth(empty(),data,options),candidate=out.candidates.find(row=>row.id===id);assert.ok(candidate);
  assert.ok(!out.inputDefinitions.find(row=>row.id===id).fields.some(field=>field.key==='targetMultiplier'));
  const supplied=buildSupplementaryGrowth(empty(),data,{...options,inputs:{[id]:{level:2,targetMultiplier:99}}}).candidates.find(row=>row.id===id);
  assert.equal(candidate.gainLog10,supplied.gainLog10);
});

test('mythic card consumes its own molds, tokens and prism cards, not another card inventory',()=>{
  const snapshot=empty();snapshot.g.mythic_levels={6202:{n:1,c:10}};
  const result=buildSupplementaryGrowth(snapshot,data,{objective:'gold',inputs:{'supp:card:6202':{targetMultiplier:1}}});
  const row=result.candidates.find(x=>x.id==='supp:card:6202');assert.ok(row);
  const quote=data.sheets.CardLevel.find(x=>x.Level===2);
  assert.deepEqual(row.costs.map(c=>c.resource),['card:6202','116:0','25:0']);
  assert.deepEqual(row.costs.map(c=>Math.round(Number(c.amount))),[quote.MysticMold,quote.MysticToken,quote.MysticPrismCard]);
});

test('new-world investments cannot leak into main-world power ranking',()=>{
  const snapshot=empty(),inputs={'supp:world-stone:91001':{level:5,available:true}};
  const main=buildSupplementaryGrowth(snapshot,data,{objective:'gold',inputs});
  assert.equal(main.candidates.some(c=>c.contentId==='world_stone'),false);
  const nw=buildSupplementaryGrowth(snapshot,data,{objective:'gold',inputs,context:'new-world'});
  const row=nw.candidates.find(c=>c.id==='supp:world-stone:91001');assert.ok(row);
  assert.equal(Number(row.costs[0].amount),37);assert.equal(row.from,5);
  assert.equal(nw.candidates.some(c=>c.contentId==='science'),false);
});

test('missing profile item is never treated as known zero',()=>{
  const out=buildSupplementaryGrowth(empty(),data,{objective:'science'});
  const row=out.inputDefinitions.find(x=>x.id==='supp:science:innovation');
  assert.equal(row.fields[0].source,'미제공');assert.equal(out.candidates.some(x=>x.id===row.id),false);
});

test('artifact and dimensional slot opening both charge prism crystals by unlocked count',()=>{
  const snapshot=empty();snapshot.g.mystic_items={15001:{g:[1,-1,-1,-1,-1,-1,-1,-1,-1]}};
  snapshot.g.system_items={21001:{g:[3,-1,-1,-1,-1,-1,-1,-1,-1]}};
  for(const [id,objective,grade,price] of [[15001,'gold',1,100],[21001,'quantum',3,250]]){
    const key=`supp:equip:${id}`;
    const out=buildSupplementaryGrowth(snapshot,data,{objective,inputs:{[key]:{slot:2,grade,targetMultiplier:1}}});
    const row=out.candidates.find(x=>x.id===key);assert.ok(row);
    assert.equal(Number(row.costs.find(x=>x.resource==='109:0').amount),price);
    assert.deepEqual(row.transition.snapshot[0].value.slice(0,3),[grade,grade,-1]);
    assert.equal(row.transition.completed[0],key);
    assert.equal(out.inputDefinitions.find(x=>x.id===key).fields.find(x=>x.key==='slots').source,'공개통계');
  }
});

test('equipment replacement returns old item and does not charge a slot fee twice',()=>{
  const snapshot=empty();snapshot.g.mystic_items={15001:{g:[1,0,-1,-1,-1,-1,-1,-1,-1]}};
  const out=buildSupplementaryGrowth(snapshot,data,{objective:'gold',inputs:{'supp:equip:15001':{slot:1,grade:2,targetMultiplier:1}}});
  const row=out.candidates.find(x=>x.id==='supp:equip:15001');assert.ok(row);
  assert.deepEqual(row.costs.map(x=>x.resource),['artifact:15001:2']);
  assert.deepEqual(row.transition.resourceCredits,{'artifact:15001:1':'1'});
});

test('tachyon upgrades use cumulative phases and rune cost at a phase boundary',()=>{
  const snapshot=empty();snapshot.g.tachyon_production={1:{n:100,c:100},2:{c:90},3:{c:90},4:{c:90}};
  const out=buildSupplementaryGrowth(snapshot,data,{objective:'stat:343'});
  const row=out.candidates.find(x=>x.id==='supp:tachyon');assert.ok(row);
  assert.equal(row.from,100);assert.equal(row.to,101);assert.equal(Number(row.costs[0].amount),10000);assert.equal(row.costs[0].resource,'14:0');
  assert.ok(Math.abs(10**row.gainLog10-1.05)<1e-12);
});

test('ultimate cost table boundary does not incorrectly cap unlimited card levels',()=>{
  const snapshot=empty();snapshot.g.card_levels={6090:{n:70}};
  const row=buildSupplementaryGrowth(snapshot,data,{objective:'gold'}).candidates.find(x=>x.id==='supp:card:6090');
  // Ultimate normal card's source effect may not be Gold; check every goal.
  const found=row||['power','science','soul','stat:30','stat:70'].flatMap(objective=>buildSupplementaryGrowth(snapshot,data,{objective}).candidates).find(x=>x.id==='supp:card:6090');
  assert.ok(found);assert.equal(found.to,71);
});

test('soul contribution and paired levels are updated for a repeated investment',()=>{
  const snapshot=empty();snapshot.g.soul_upgrade_levels={5002:{n:2,a:2,c:9999}};snapshot.g.soul_enhance_levels={5002:{n:1,a:1,c:5}};
  const id='supp:soul:5002:upgrade:damage';
  const result=recommendUnifiedGrowth({snapshot,steps:2,objective:'power',inputs:{[id]:{affectedShare:0.5}},resources:{'102:0':{incomePerHour:'1e300',balance:'1e300'}},buildCandidates:state=>{
    const built=buildSupplementaryGrowth(state.snapshot,data,{objective:'power',inputs:state.inputs});built.candidates=built.candidates.filter(x=>x.id===id);return built;
  }});
  assert.equal(result.route.length,2);assert.ok(Math.abs(10**result.totalGainLog10-1.1428571428571428)<1e-12);
  assert.equal(result.state.inputs['supp:soul:5002:enhance:damage'].otherLevel,4);
});

test('Ark unlock costs mana and applies source node bonus without using main-world state',()=>{
  const snapshot=empty();snapshot.b.Power={c:999,m:300};
  const id='supp:ark:97002';
  const inputs={[id]:{arkNodes:data.sheets.Ark.map(r=>`${r.Id}:0`).join(','),arkLinks:0,cap:10,arkLinkMultiplier:1,arkDeviceMultiplier:1,available:true}};
  const built=buildSupplementaryGrowth(snapshot,data,{context:'new-world',objective:'power',inputs});
  const row=built.candidates.find(x=>x.id===id);assert.ok(row);
  assert.equal(Number(row.costs[0].amount),10);assert.equal(row.costs[0].resource,'153:0');
  assert.ok(Math.abs(10**row.gainLog10-2)<1e-12);assert.equal(row.transition.snapshot.length,0);
  assert.equal(built.inputDefinitions.find(x=>x.id===id).fields.find(x=>x.key==='arkNodes').source,'사용자입력');
});
