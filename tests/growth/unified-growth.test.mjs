import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { recommendUnifiedGrowth, applyGrowthTransition, withSpecTransitions, withExistingTransitions } from '../../calc/growth/unified-growth.js';
import { buildSpecEfficiency } from '../../calc/growth/spec-efficiency.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
const snapshot = () => ({ v: 1, g: {}, r: {}, c: {} });

test('target-local investment reweights other weapon and soul shares before the next choice',()=>{
  const inputs={a:{affectedShare:0.5},b:{affectedShare:0.5},soulA:{affectedShare:0.5}};
  const result=recommendUnifiedGrowth({snapshot:snapshot(),inputs,resources:{gems:{incomePerHour:1,balance:10}},steps:2,buildCandidates:s=>({
    inputDefinitions:Object.entries({a:[1],b:[2],soulA:[1]}).map(([id,targetIds])=>({id,targetBinding:{type:30,targetIds,key:'affectedShare'},fields:[]})),
    candidates:['a','b'].filter(id=>!s.completed.includes(id)).map((id,index)=>({...row(id,0,1,Math.log10(1+s.inputs[id].affectedShare)),
      transition:{completed:[id],localTargetEffects:[{type:30,targetIds:[id==='a'?1:2],localRatio:2,totalRatio:1+s.inputs[id].affectedShare}]}}))
  })});
  assert.deepEqual(result.route.map(c=>c.id),['a','b']);close(result.route[1].gainLog10,Math.log10(4/3));close(result.totalGainLog10,Math.log10(2));
  close(result.state.inputs.a.affectedShare,0.5);close(result.state.inputs.b.affectedShare,0.5);close(result.state.inputs.soulA.affectedShare,0.5);
  assert.equal(inputs.a.affectedShare,0.5);
});

test('partial target overlap invalidates an aggregate share instead of guessing its distribution',()=>{
  const state={snapshot:snapshot(),inputs:{wide:{affectedShare:0.8},other:{affectedShare:0.2}},resources:{},levels:{},completed:[],targetBindings:{wide:{type:30,targetIds:[1,2]},other:{type:30,targetIds:[3]}}};
  applyGrowthTransition(state,{localTargetEffects:[{type:30,targetIds:[1],localRatio:2,totalRatio:1.4}]});
  assert.equal(state.inputs.wide.affectedShare,null);close(state.inputs.other.affectedShare,0.2/1.4);
});

test('per-target weights resolve overlapping sets and normalize multi-target innovation only once',()=>{
  const state={snapshot:snapshot(),inputs:{__shared:{'contributionWeights:30':'1:0.2,2:0.3,3:0.5'},wide:{affectedShare:0.5},third:{affectedShare:0.5}},resources:{},levels:{},completed:[],targetBindings:{wide:{type:30,targetIds:[1,2]},third:{type:30,targetIds:[3]}}};
  applyGrowthTransition(state,{inputs:{wide:{affectedShare:999}},localTargetEffects:[{type:30,targetIds:[1],localRatio:2,totalRatio:1.8},{type:30,targetIds:[2],localRatio:3,totalRatio:1.8}]});
  close(state.inputs.wide.affectedShare,1.3/1.8);close(state.inputs.third.affectedShare,0.5/1.8);
  const weights=Object.fromEntries(state.inputs.__shared['contributionWeights:30'].split(',').map(s=>s.split(':')));close(Number(weights[1]),0.4/1.8);close(Number(weights[2]),0.9/1.8);
});

test('inconsistent local effect total cannot silently corrupt a complete target distribution',()=>{
  const state={snapshot:snapshot(),inputs:{__shared:{'contributionWeights:30':'1:0.5,2:0.5'}},resources:{},levels:{},completed:[]};
  assert.throws(()=>applyGrowthTransition(state,{localTargetEffects:[{type:30,targetIds:[1],localRatio:2,totalRatio:2}]}),/일치하지/);
});

test('Type70 addition already expressed against the complete stat is not weighted twice',async()=>{
  const source=JSON.parse(await readFile(new URL('../../calc/growth/spec-efficiency-data.json',import.meta.url),'utf8'));
  const original=source.actions.find(a=>a.id==='epic:4004');
  const action={...original,row:{...original.row,TypeList:[70],ValueType:1,ValueList:[0],ValueUpList:[20],ValueUpType:1}};
  const data={...source,actions:[action]},s={...snapshot(),b:{WeaponEnhanceBonus:{c:100,m:0}},g:{epic_levels:{4004:{n:1,c:100}}}};
  const state={snapshot:s,inputs:{[action.id]:{'currentStat:70':100,'incrementMultiplier:70':2,'affectedShare:70':0.2}},resources:{},levels:{},completed:[]};
  const built=buildSpecEfficiency(s,data,{inputs:state.inputs});assert.equal(built.candidates.length,1);
  close(built.candidates[0].gainLog10,Math.log10(1.4));assert.ok(!built.inputDefinitions[0].fields.some(f=>f.key==='affectedShare:70'));
  const [candidate]=withSpecTransitions(built.candidates,data,state);applyGrowthTransition(state,candidate.transition);
  close(Number(state.inputs[action.id]['currentStat:70']),140);close(state.snapshot.b.WeaponEnhanceBonus.c,140);
});

test('spec additive state takes authoritative profile values beyond Number range and advances in logs',async()=>{
 const source=JSON.parse(await readFile(new URL('../../calc/growth/spec-efficiency-data.json',import.meta.url),'utf8'));
 const original=source.actions.find(a=>a.id==='epic:4004'),action={...original,row:{...original.row,TypeList:[70],ValueType:1,ValueList:[0],ValueUpList:[20],ValueUpType:1}},data={...source,actions:[action]};
 const s={...snapshot(),b:{WeaponEnhanceBonus:{c:10,m:103}},g:{epic_levels:{4004:{n:1,c:100}}}},state={snapshot:s,inputs:{[action.id]:{level:50,'currentStat:70':'100','incrementMultiplier:70':'2e309'}},resources:{},levels:{},completed:[]};
 const built=buildSpecEfficiency(s,data,{inputs:state.inputs}),c=built.candidates[0];assert.ok(c);assert.equal(c.from,1);close(c.gainLog10,Math.log10(5));assert.equal(built.inputDefinitions[0].fields.find(f=>f.key==='currentStat:70').source,'공개통계');
 applyGrowthTransition(state,withSpecTransitions([c],data,state)[0].transition);
 close(Math.log10(state.snapshot.b.WeaponEnhanceBonus.c)+3*state.snapshot.b.WeaponEnhanceBonus.m,Math.log10(5)+310);
 close(Number(state.inputs[action.id]['currentStat:70'].split('e')[0]),5);
});

test('a layer change preserves its newly calculated share and invalidates unknown other layers',()=>{
 const state={snapshot:snapshot(),inputs:{chosen:{'affectedShare:70':0.5},other:{'affectedShare:70':0.8},unrelated:{'affectedShare':0.5}},resources:{},levels:{},completed:[]};
 applyGrowthTransition(state,{inputs:{chosen:{'affectedShare:70':2/3}},invalidateInputKeys:['affectedShare:70']});
 close(state.inputs.chosen['affectedShare:70'],2/3);assert.equal(state.inputs.other['affectedShare:70'],null);assert.equal(state.inputs.unrelated.affectedShare,0.5);
});

test('legacy per-stat signed effects update global totals and production exactly once',()=>{
 const state={snapshot:{...snapshot(),b:{Power:{c:10,m:0},AllWeaponDmg:{c:20,m:0},Gold:{c:4,m:0},RankPowerDown:{c:0.5,m:0}}},inputs:{manual:{'currentStat:2':10,'currentStat:202':0.5}},resources:{'100:0':{incomePerHour:'100'}},levels:{},completed:[]};
 const candidate={...row('old',0,1,Math.log10(6)),transition:undefined,actions:[{id:'forbidden:1',from:0,to:1}],bonusEffects:[{type:2,gainLog10:Math.log10(2)},{type:30,gainLog10:Math.log10(3)},{type:1,gainLog10:Math.log10(1.5)},{type:202,gainLog10:Math.log10(0.5)}]};
 const [bridged]=withExistingTransitions([candidate],{},state);applyGrowthTransition(state,bridged.transition);
 close(state.snapshot.b.Power.c,20);close(state.snapshot.b.AllWeaponDmg.c,60);close(state.snapshot.b.Gold.c,6);close(state.snapshot.b.RankPowerDown.c*10**(3*state.snapshot.b.RankPowerDown.m),0.25);
 close(Number(state.inputs.manual['currentStat:2']),20);close(Number(state.inputs.manual['currentStat:202']),0.25);close(Number(state.resources['100:0'].incomePerHour),150);
});

test('actual eternity 16 and 33 score only power while advancing simultaneous gold and science',async()=>{
 const source=JSON.parse(await readFile(new URL('../../calc/growth/spec-efficiency-data.json',import.meta.url),'utf8'));
 const data={...source,actions:source.actions.filter(a=>['eternity:16','eternity:33'].includes(a.id))};
 const s={...snapshot(),b:{Gold:{c:10,m:0},Power:{c:20,m:0},SciencePoint:{c:30,m:0},AllWeaponDmg:{c:40,m:0}}};
 const state={snapshot:s,inputs:{'eternity:16':{completed:false,available:true,targetMultiplier:1},'eternity:33':{completed:false,available:true,targetMultiplier:1},__shared:{'currentStat:1':'10','currentStat:320':'30'}},resources:{'100:0':{incomePerHour:'100'},'105:0':{incomePerHour:'50'}},levels:{},completed:[]};
 for(const [id,score]of [['eternity:16',4.33],['eternity:33',7]]){
  const built=buildSpecEfficiency(state.snapshot,data,{objective:'power',inputs:state.inputs}),c=built.candidates.find(c=>c.id===id);assert.ok(c);close(10**c.gainLog10,score);
  applyGrowthTransition(state,withSpecTransitions([c],data,state)[0].transition);
 }
 close(state.snapshot.b.Gold.c,10*4.33*16);close(state.snapshot.b.Power.c,20*4.33);close(state.snapshot.b.SciencePoint.c,30*2.11);close(state.snapshot.b.AllWeaponDmg.c,40*7);
 close(Number(state.resources['100:0'].incomePerHour),100*4.33*16);close(Number(state.resources['105:0'].incomePerHour),50*2.11);
 close(Number(state.inputs.__shared['currentStat:1']),10*4.33*16);close(Number(state.inputs.__shared['currentStat:320']),30*2.11);
});

test('non-objective additive production uses the whole-stat change for income and requires its missing baseline',async()=>{
 const source=JSON.parse(await readFile(new URL('../../calc/growth/spec-efficiency-data.json',import.meta.url),'utf8')),original=source.actions.find(a=>a.id==='epic:4004');
 const action={...original,row:{...original.row,TypeList:[2,1],ValueType:1,ValueList:[0,0],ValueUpList:[20,20],ValueUpType:1}},data={...source,actions:[action]};
 const state={snapshot:{...snapshot(),g:{epic_levels:{4004:{n:1,c:100}}},b:{Power:{c:100,m:0},Gold:{c:200,m:0}}},inputs:{__shared:{'incrementMultiplier:2':'1','incrementMultiplier:1':'1'}},resources:{'100:0':{incomePerHour:'100'}},levels:{},completed:[]};
 const built=buildSpecEfficiency(state.snapshot,data,{inputs:state.inputs}),c=built.candidates[0];assert.ok(c);close(10**c.gainLog10,1.2);
 applyGrowthTransition(state,withSpecTransitions([c],data,state)[0].transition);close(state.snapshot.b.Gold.c,220);close(Number(state.resources['100:0'].incomePerHour),110);
 delete state.snapshot.b.Gold;const missing=buildSpecEfficiency(state.snapshot,data,{inputs:state.inputs});assert.equal(missing.candidates.length,0);assert.ok(missing.blocked[0].needs.includes('currentStat:1'));
});

test('non-objective research cost reduction survives a simultaneous power investment',async()=>{
 const source=JSON.parse(await readFile(new URL('../../calc/growth/spec-efficiency-data.json',import.meta.url),'utf8')),original=source.actions.find(a=>a.id==='eternity:16');
 const action={...original,row:{...original.row,TypeList:[2,201],ValueTypeList:[3,4],ValueList:[2,4]}},data={...source,actions:[action]};
 const state={snapshot:{...snapshot(),b:{Power:{c:100,m:0},ResearchCostDown:{c:1,m:0}}},inputs:{[action.id]:{completed:false,available:true,targetMultiplier:1},__shared:{'currentStat:201':'1'}},resources:{},levels:{},completed:[]};
 const c=buildSpecEfficiency(state.snapshot,data,{inputs:state.inputs}).candidates[0];close(10**c.gainLog10,2);applyGrowthTransition(state,withSpecTransitions([c],data,state)[0].transition);
 const b=state.snapshot.b.ResearchCostDown;close(b.c*10**(3*b.m),0.25);close(Number(state.inputs.__shared['currentStat:201']),0.25);
});
function row(id, from, cost, gain = 1, resource = 'gems') {
  return { id, name: id, from, to: from + 1, objective: 'power', gainLog10: gain,
    costs: [{ resource, amount: String(cost) }], transition: { levels: { [id]: from + 1 } } };
}

test('rebuilds marginal costs and gains after each purchase, without mutating inputs', () => {
  const input = { snapshot: snapshot(), inputs: { original: { value: 4 } }, resources: { gems: { balance: '100', incomePerHour: '10' } } };
  const before = structuredClone(input);
  let calls = 0;
  const result = recommendUnifiedGrowth({ ...input, steps: 3, buildCandidates: state => {
    calls++;
    const a = state.levels.a || 0, b = state.levels.b || 0;
    return { candidates: [row('a', a, 10 * 10 ** a), row('b', b, 20 * 10 ** b)] };
  } });
  assert.deepEqual(result.route.map(r => r.id), ['a', 'b', 'a']);
  assert.equal(calls, 3);
  assert.deepEqual(input, before);
  close(result.totalEffortHours, 13);
  close(result.state.levels.a, 2);
});

test('different currencies require every income; unknown inventory stays unknown', () => {
  const result = recommendUnifiedGrowth({ snapshot: snapshot(), resources: { gems: { incomePerHour: '10' } },
    steps: 1, buildCandidates: () => ({ candidates: [row('a', 0, 10), row('b', 0, 1, 10, 'ash')] }) });
  assert.deepEqual(result.route.map(r => r.id), ['a']);
  assert.equal(result.totalWaitHours, null);
  assert.equal(result.state.resources.gems.balance, undefined);
  assert.equal(result.completeComparison, false);
  assert.deepEqual(result.missingResources.map(r => r.resource), ['ash']);
});

test('consumes shared inventory sequentially and accrues independent income during waiting', () => {
  const result = recommendUnifiedGrowth({ snapshot: snapshot(), resources: {
    gems: { balance: '15', incomePerHour: '10' }, ash: { balance: '3', incomePerHour: '2' },
  }, steps: 2, buildCandidates: state => ({ candidates: [row('a', state.levels.a || 0, 10)] }) });
  close(result.route[0].waitHours, 0);
  close(result.route[1].waitHours, 0.5);
  close(Number(result.state.resources.gems.balance), 0);
  close(Number(result.state.resources.ash.balance), 4);
  close(result.totalEffortHours, 2);
});

test('production changes alter subsequent candidate costs in common time units', () => {
  const result = recommendUnifiedGrowth({ snapshot: snapshot(), objective: 'gold', resources: { gold: { balance: '0', incomePerHour: '10' } },
    steps: 2, buildCandidates: state => {
      const level = state.levels.a || 0;
      const candidate = { ...row('a', level, 10, Math.log10(2), 'gold'), objective: 'gold', scope: 'production' };
      candidate.transition.incomeMultipliers = { gold: 2 };
      return { candidates: [candidate] };
    } });
  close(result.route[0].effortHours, 1);
  close(result.route[1].effortHours, 0.5);
  close(Number(result.state.resources.gold.incomePerHour), 40);
});

test('failed state transition rolls back spending and chooses next valid candidate', () => {
  const broken = row('broken', 0, 1, 100); broken.transition.snapshot = [{ path: ['__proto__', 'polluted'], value: 1 }];
  const result = recommendUnifiedGrowth({ snapshot: snapshot(), steps: 1, resources: { gems: { balance: '20', incomePerHour: '10' } },
    buildCandidates: () => ({ candidates: [broken, row('valid', 0, 10)] }) });
  assert.deepEqual(result.route.map(r => r.id), ['valid']);
  close(Number(result.state.resources.gems.balance), 10);
  assert.equal({}.polluted, undefined);
  assert.ok(result.blocked.some(r => r.id === 'broken'));
  assert.deepEqual(result.initialRanking.map(row=>row.id),['valid']);
  assert.ok(result.initialBlocked.some(row=>row.id==='broken'));
});

test('unmapped transitions and unnormalized future rewards never enter a route', () => {
  const noTransition = row('not-connected', 0, 1); delete noTransition.transition;
  const result = recommendUnifiedGrowth({ snapshot: snapshot(), steps: 1, resources: { gems: { incomePerHour: '10' } },
    buildCandidates: () => ({ candidates: [noTransition, { ...row('future', 0, 1), scope: 'future' }] }) });
  assert.equal(result.route.length, 0);
  assert.equal(result.blocked.length, 2);
});

test('huge costs remain rankable in log space and full cost budget is enforced', () => {
  const resources = { gems: { incomePerHour: '1e490' } };
  const result = recommendUnifiedGrowth({ snapshot: snapshot(), resources, steps: 1,
    buildCandidates: () => ({ candidates: [row('huge', 0, '1e500')] }) });
  close(result.route[0].effortLog, 10);
  const budgeted = recommendUnifiedGrowth({ snapshot: snapshot(), resources, steps: 1, maxHours: 1e9,
    buildCandidates: () => ({ candidates: [row('huge', 0, '1e500')] }) });
  assert.equal(budgeted.route.length, 0);
});

test('APK spec bridge advances profile and entered levels, recalculating next marginal effect', async () => {
  const data = JSON.parse(await readFile(new URL('../../calc/growth/spec-efficiency-data.json', import.meta.url), 'utf8'));
  data.actions = data.actions.filter(a => a.id === 'epic:4004');
  const initial = snapshot(); initial.g.epic_levels = { 4004: { n: 0, c: 100 } };
  const result = recommendUnifiedGrowth({ snapshot: initial, resources: { '1:0': { incomePerHour: '80' } }, steps: 2,
    buildCandidates: state => {
      const built = buildSpecEfficiency(state.snapshot, data, { inputs: state.inputs });
      return { ...built, candidates: withSpecTransitions(built.candidates, data, state) };
    } });
  assert.deepEqual(result.route.map(r => [r.from, r.to]), [[0, 1], [1, 2]]);
  assert.ok(result.route[1].gainLog10 < result.route[0].gainLog10);
  assert.equal(result.state.snapshot.g.epic_levels[4004].n, 2);
  assert.equal(initial.g.epic_levels[4004].n, 0);
});

test('legacy prerequisite bundle commits every action and purchased library capacity', () => {
  const state = { snapshot: snapshot(), inputs: {}, resources: {}, levels: {}, completed: [] };
  state.snapshot.g.book_levels = { 10: { n: 25, c: 25 } };
  const candidate = { ...row('existing:forbidden:1:1', 0, 1), actions: [
    { id: 'archive:codex', to: 2 }, { id: 'library-fill:10', to: 40 }, { id: 'forbidden:1', to: 1 },
  ] };
  delete candidate.transition;
  const connected = withExistingTransitions([candidate], { additional: { libraries: [{ Id: 10, AddCount: 25 }] } }, state)[0];
  applyGrowthTransition(state, connected.transition);
  assert.equal(state.snapshot.g.book_levels[10].c, 50);
  assert.equal(state.snapshot.g.book_levels[10].n, 40);
  assert.equal(state.snapshot.g.forbidden_books[1].d, true);
  assert.equal(state.snapshot.r.codex_level.n, 2);
});

test('additive changes update shared current totals before comparing other upgrades', () => {
  const data = { actions: [{ id: 'a', kind: 'common', group: 'upgrade', row: { Id: 1 } }] };
  const state = { snapshot: snapshot(), inputs: { a: { 'currentStat:30': 100 }, b: { 'currentStat:30': 100 } }, resources: {}, levels: {}, completed: [] };
  const candidate = { ...row('a', 0, 10), effects: [{ type: 30, delta: 20 }] };
  delete candidate.transition;
  const connected = withSpecTransitions([candidate], data, state)[0];
  applyGrowthTransition(state, connected.transition);
  assert.equal(Number(state.inputs.a['currentStat:30']), 120);
  assert.equal(Number(state.inputs.b['currentStat:30']), 120);
  assert.equal(state.snapshot.g.upgrade[1].n, 1);
});

test('existing supplied transitions are not replaced by compatibility bridges', () => {
  const candidate = row('a', 0, 1);
  const original = candidate.transition;
  assert.equal(withSpecTransitions([candidate], { actions: [] }, {})[0].transition, original);
  assert.equal(withExistingTransitions([candidate], {}, {})[0].transition, original);
});

test('production preparation enters the power route only when its next target becomes cheaper overall', () => {
  const resources = { gems: { balance: '0', incomePerHour: '10' } };
  const calls = [];
  const result = recommendUnifiedGrowth({ snapshot: snapshot(), resources, steps: 1, buildCandidates: (state, options) => {
    calls.push(options.includeSupport);
    const support = { ...row('production', state.levels.production || 0, 10, Math.log10(2)), objective: 'gold', scope: 'production' };
    support.transition.incomeMultipliers = { gems: 2 };
    return { candidates: [row('power', state.levels.power || 0, 100)], supportCandidates: options.includeSupport ? [support] : [] };
  } });
  assert.equal(result.route.length, 1);
  assert.match(result.route[0].id, /^prepared:/);
  assert.deepEqual(result.route[0].actions.map(a => a.id), ['production', 'power']);
  close(result.totalGainLog10, 1); // The production multiplier is not power.
  close(result.totalEffortHours, 6); // 10/10 + 100/20, versus 100/10 direct.
  close(result.totalWaitHours, 6);
  close(Number(result.state.resources.gems.balance), 0); // No double spending.
  close(Number(result.state.resources.gems.incomePerHour), 20);
  assert.equal(result.state.levels.production, 1);
  assert.equal(result.state.levels.power, 1);
  assert.deepEqual(calls, [true, false]);
  assert.equal(resources.gems.incomePerHour, '10');
});

test('expensive production preparation is rejected and does not alter direct route state', () => {
  const result = recommendUnifiedGrowth({ snapshot: snapshot(), resources: { gems: { balance: '100', incomePerHour: '10' } }, steps: 1,
    buildCandidates: (state, options) => {
      const support = { ...row('production', 0, 100), objective: 'gold' };
      support.transition.incomeMultipliers = { gems: 2 };
      return { candidates: [row('power', 0, 100)], supportCandidates: options.includeSupport ? [support] : [] };
    } });
  assert.equal(result.route[0].id, 'power');
  close(result.totalEffortHours, 10);
  close(Number(result.state.resources.gems.balance), 0);
  close(Number(result.state.resources.gems.incomePerHour), 10);
  assert.equal(result.state.levels.production, undefined);
});

test('production bundles consume multiple shared currencies once and re-evaluate the next step', () => {
  const result = recommendUnifiedGrowth({ snapshot: snapshot(), resources: {
    gems: { balance: '1000', incomePerHour: '10' }, ash: { balance: '1000', incomePerHour: '10' },
  }, steps: 2, buildCandidates: (state, options) => {
    const level = state.levels.power || 0;
    const target = row('power', level, 100 * (level + 1));
    target.costs.push({ resource: 'ash', amount: '50' });
    const support = { ...row('production', 0, 10), objective: 'gold' };
    support.costs.push({ resource: 'ash', amount: '10' });
    support.transition.incomeMultipliers = { gems: 10, ash: 10 };
    support.transition.completed = ['production'];
    return { candidates: [target], supportCandidates: options.includeSupport ? [support] : [] };
  } });
  assert.match(result.route[0].id, /^prepared:/);
  assert.equal(result.route[1].id, 'power');
  assert.equal(result.route[1].from, 1);
  close(result.totalEffortHours, 6); // support2 + target1.5 + next2.5
  close(Number(result.state.resources.gems.balance), 690);
  close(Number(result.state.resources.ash.balance), 890);
  close(result.totalGainLog10, 2);
});

test('repeated Type70 upgrades update their affected share after each simulated purchase', async () => {
  const data = JSON.parse(await readFile(new URL('../../calc/growth/spec-efficiency-data.json', import.meta.url), 'utf8'));
  data.actions = data.actions.filter(a => a.id === 'epic:4022');
  const initial = snapshot(); initial.b = { WeaponEnhanceBonus: { c: 16, m: 0 } };
  const result = recommendUnifiedGrowth({ snapshot: initial, inputs: { 'epic:4022': { level: 2, 'affectedShare:70': 11 / 16 } },
    resources: { '1:0': { incomePerHour: '1000' } }, steps: 2, buildCandidates: state => {
      const built = buildSpecEfficiency(state.snapshot, data, { inputs: state.inputs });
      return { ...built, candidates: withSpecTransitions(built.candidates, data, state) };
    } });
  close(result.route[0].gainLog10, Math.log10(16.5 / 16));
  close(result.route[1].gainLog10, Math.log10(17 / 16.5));
  close(result.state.inputs['epic:4022']['affectedShare:70'], 12 / 17);
  close(result.state.snapshot.b.WeaponEnhanceBonus.c, 17);
  close(initial.b.WeaponEnhanceBonus.c, 16);
});

test('profile bonus patches accumulate repeated effects and share totals with other adapters', () => {
  const data = { actions: [{ id: 'a', kind: 'common', group: 'upgrade', row: { Id: 1 } }] };
  const state = { snapshot: { ...snapshot(), b: { AllWeaponDmg: { c: 100, m: 0 } } },
    inputs: { b: { 'currentStat:30': 100 } }, resources: {}, levels: {}, completed: [] };
  const candidate = { ...row('a', 0, 10), effects: [{ type: 30, delta: 20 }, { type: 30, delta: 30 }] };
  delete candidate.transition;
  const connected = withSpecTransitions([candidate], data, state)[0];
  assert.equal(connected.transition.snapshot.filter(p => p.path[0] === 'b').length, 1);
  applyGrowthTransition(state, connected.transition);
  close(state.snapshot.b.AllWeaponDmg.c, 150);
  close(Number(state.inputs.b['currentStat:30']), 150);
});

test('beast preparation updates main target raw separately from threshold reward gains', () => {
  const state = { snapshot: snapshot(), inputs: { cube: { 'target:DivineBeast:9:30': 100 } }, resources: {}, levels: {}, completed: [] };
  const candidate = { ...row('existing:beast:9:surge:2', 0, 1), actions: [
    { id: 'beast:9:awakening', from: 0, to: 3 }, { id: 'beast:9:surge', from: 0, to: 2 },
  ] }; delete candidate.transition;
  const connected = withExistingTransitions([candidate], { upgrades: { beasts: [{ Id: 9, ExBonus: [2, 3, 4], SurgeBonus: [5, 6] }] } }, state)[0];
  applyGrowthTransition(state, connected.transition);
  close(Number(state.inputs.cube['target:DivineBeast:9:30']), 2400);
});
