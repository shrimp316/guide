import test from 'node:test';
import assert from 'node:assert/strict';
import { quoteGrowthGoal, recommendGrowth } from '../../calc/growth/forge-model.js';
import { classifyGoal, buildProgressionBoard } from '../../calc/growth/progression.js';

const catalog = { materials: { token: { name:'재료' }, ore: { name:'원석' } }, recipes: [{ id:'token', output:{key:'token',count:1}, inputs:{ore:2}, seconds:10, unlockLevel:1 }] };
const prep = { id:'prep', name:'선행 해금', family:'준비', current:0, cap:2, prerequisiteOnly:true, gain:()=>0, cost:(a,b)=>({token:b-a}), unlocks:(a,b)=>[`${b}단계 목표 해금`] };
const goal = { id:'goal', name:'첫 핵심 보상', family:'보상', current:0, cap:2, milestones:[2], prerequisites:to=>[{id:'prep',to}], gain:(a,b)=>2*(b-a), cost:(a,b)=>({token:b-a}), rewardMilestones:[{level:1,label:'첫 보상'}] };

test('zero-gain preparation is included with its full cost before the first reward', () => {
  const result = quoteGrowthGoal([prep,goal],catalog,{id:'goal',to:1,levels:{prep:0,goal:0},forgeLevel:1});
  assert.equal(result.ok,true); assert.equal(result.quote.seconds,20); assert.equal(result.logGain,2);
  assert.deepEqual(result.actions.map(row=>row.id),['prep','goal']);
  assert.deepEqual(result.levels,{prep:1,goal:1}); assert.equal(result.hasPrerequisites,true);
  assert.deepEqual(result.quote.leaves,{ore:4}); assert.deepEqual(result.rewards,['첫 보상']);
});

test('a large locked reward loses to an immediate purchase after including unlock costs', () => {
  const expensive = {...prep,cost:()=>({token:100})};
  const immediate = {id:'now',name:'즉시 강화',current:0,cap:1,cost:()=>({token:1}),gain:()=>1};
  const result = recommendGrowth([expensive,goal,immediate],catalog,{forgeLevel:1,steps:1});
  assert.equal(result.route[0].id,'now');
  assert.ok(result.initialCandidates.some(row=>row.id==='goal' && row.hasPrerequisites));
});

test('shared prerequisites are paid once; repeated goals use the updated state', () => {
  const other = {...goal,id:'other',cap:1,milestones:[1]};
  const result = recommendGrowth([prep,{...goal,cap:1,milestones:[1]},other],catalog,{forgeLevel:1,steps:2});
  assert.equal(result.route.length,2); assert.equal(result.totalSeconds,30);
  assert.equal(result.route[0].actions.length,2); assert.equal(result.route[1].actions.length,1);
});

test('missing and cyclic prerequisite costs remain unknown, not free', () => {
  assert.equal(quoteGrowthGoal([goal],catalog,{id:'goal',to:1,levels:{goal:0},forgeLevel:1}).ok,false);
  const cycle = {...prep,prerequisites:()=>[{id:'goal',to:1}]};
  const result = quoteGrowthGoal([cycle,goal],catalog,{id:'goal',to:1,levels:{prep:0,goal:0},forgeLevel:1});
  assert.equal(result.ok,false); assert.match(result.reason,/순환/);
});

test('budget counts prep and reward together; unaffordable rewards stay visible as later targets', () => {
  const result = recommendGrowth([prep,goal],catalog,{forgeLevel:1,steps:2,maxSeconds:15});
  assert.equal(result.route.length,0); assert.ok(result.initialCandidates.length>0);
  assert.ok(result.initialCandidates.every(row=>row.withinBudget===false));
  const board = buildProgressionBoard(result,10);
  assert.equal(board.ready.length,0); assert.equal(board.unlock.length,1);
  assert.equal(board.later.length,1); assert.equal(board.spikes.length,1);
});

test('large gains and high efficiency are independent; classification does not reorder recommendations', () => {
  const small = {id:'small',score:2,logGain:Math.log10(2),withinBudget:true,quote:{seconds:1},rewards:[],unlocks:[]};
  const large = {id:'large',score:0.1,logGain:2,withinBudget:true,quote:{seconds:20},rewards:['주요 보상'],unlocks:[]};
  const result={initialRanking:[small,large],initialCandidates:[small,large]};
  const board=buildProgressionBoard(result,10);
  assert.equal(board.ready[0].id,'small'); assert.equal(board.spikes[0].id,'large');
  assert.equal(classifyGoal(large,100).spike,true); assert.equal(classifyGoal(small,10).spike,false);
  assert.equal(result.initialRanking[0].id,'small'); assert.throws(()=>classifyGoal(large,1));
});

test('raw currency investments stay visible without winning the forge-time ranking', () => {
  const currency = {id:'currency',name:'재화 강화',current:0,cap:2,cost:()=>({ore:100}),gain:()=>3};
  const crafted = {id:'crafted',name:'제련 강화',current:0,cap:1,cost:()=>({token:1}),gain:()=>1};
  const result = recommendGrowth([currency,crafted],catalog,{forgeLevel:1,steps:2});
  assert.deepEqual(result.route.map(row=>row.id),['crafted']);
  const board = buildProgressionBoard(result,10);
  assert.equal(board.parallel.length,1);
  assert.equal(board.parallel[0].score,null);
  assert.deepEqual(board.parallel[0].quote.requirements,{ore:100});
  assert.ok(board.ready.every(row=>row.id!=='currency'));
  assert.ok(board.spikes.every(row=>row.id!=='currency'));
});

test('crafted leftovers still allow zero additional forge workload', () => {
  const track = {id:'crafted',name:'제련 강화',current:0,cap:1,cost:()=>({token:1}),gain:()=>1};
  const result = quoteGrowthGoal([track],catalog,{id:'crafted',to:1,levels:{crafted:0},stock:{token:1},forgeLevel:1});
  assert.equal(result.comparison,'forge'); assert.equal(result.score,Infinity);
  assert.equal(result.quote.seconds,0);
});
