import test from 'node:test';
import assert from 'node:assert/strict';
import { createGrowthViewStore, sharedComparisonRows, candidateInRoute, candidateInputDefinitions } from '../../calc/growth/shared-growth-view.js';
import { recommendUnifiedGrowth } from '../../calc/growth/unified-growth.js';

test('both views share one accepted result and new requests immediately invalidate the previous rows',()=>{
 const store=createGrowthViewStore(),seen=[];store.subscribe(value=>seen.push(value));
 const first=store.begin({account:{communityId:'FIRST1'},objective:'power'});
 const candidate={id:'one',gainLog10:2,costLog:3},initial={blocked:[]},result={initialRanking:[candidate],initialBlocked:[],route:[candidate]};
 assert.equal(store.complete(first,{initial,result}),true);
 assert.equal(store.get().initial,initial);assert.equal(store.get().result,result);
 assert.equal(sharedComparisonRows(store.get()).ranked[0],candidate);
 const second=store.begin({account:{communityId:'SECOND'},objective:'gold'});
 assert.equal(store.get().status,'loading');assert.deepEqual(sharedComparisonRows(store.get()),{ranked:[],blocked:[]});
 assert.equal(store.complete(first,{initial,result}),false);
 assert.equal(store.fail(first,Error('old worker failure')),false);
 const replacement={initialRanking:[],initialBlocked:[],route:[]};store.complete(second,{initial:{blocked:[]},result:replacement});
 assert.equal(store.get().result,replacement);assert.equal(store.get().objective,'gold');
 store.clear();assert.equal(store.get().status,'empty');assert.equal(store.complete(second,{initial,result}),false);
 assert.deepEqual(seen.map(value=>value.status),['empty','loading','ready','loading','ready','empty']);
});

test('accepted failures clear comparison data while stale errors cannot clear a newer result',()=>{
 const store=createGrowthViewStore(),first=store.begin({context:'main'});store.fail(first,Error('timeout'));
 assert.equal(store.get().status,'error');assert.equal(store.get().initial,null);
 const next=store.begin({context:'new-world'});store.complete(next,{initial:{},result:{initialRanking:[]}});
 assert.equal(store.fail(first,Error('late timeout')),false);assert.equal(store.get().status,'ready');
});

test('initial quote failures are captured before later state failures and never merged into the initial ranked view',()=>{
 const snapshot={v:1,c:{},b:{},r:{},g:{}};
 const a={id:'a',name:'A',objective:'power',from:0,to:1,gainLog10:1,costs:[{resource:'1:0',amount:'10'}],transition:{levels:{a:1}}};
 const b={id:'b',name:'B',objective:'power',from:0,to:1,gainLog10:1,costs:[{resource:'14:0',amount:'10'}],transition:{levels:{b:1}}};
 const initial={candidates:[a,b],blocked:[{id:'missing',reason:'current state unknown'}],resources:{}};
 const result=recommendUnifiedGrowth({snapshot,steps:2,objective:'power',comparisonMode:'currency',currency:'1:0',resources:{},
   buildCandidates:state=>state.levels.a?{candidates:[],blocked:[{id:'a',reason:'future state unavailable',from:1,to:2}],resources:{}}:initial});
 assert.deepEqual(result.initialRanking.map(row=>row.id),['a']);
 assert.deepEqual(result.initialBlocked.map(row=>row.id).sort(),['b','missing']);
 assert.ok(result.blocked.some(row=>row.id==='a'));
 const details=sharedComparisonRows({status:'ready',initial,result});
 assert.equal(details.ranked,result.initialRanking);assert.equal(details.blocked,result.initialBlocked);
 assert.ok(!details.blocked.some(row=>row.id==='a'));
});

test('route membership requires the actual upgrade interval, including split prerequisite purchases',()=>{
 const candidate={id:'existing:beast:9027:surge:5',from:3,to:5,actions:[{id:'beast:9027:surge',from:3,to:5}]};
 const first={id:'existing:beast:9027:surge:4',from:3,to:4,actions:[{id:'beast:9027:surge',from:3,to:4}]};
 const second={id:'existing:beast:9027:surge:5',from:4,to:5,actions:[{id:'beast:9027:surge',from:4,to:5}]};
 assert.equal(candidateInRoute(candidate,[first]),false);
 assert.equal(candidateInRoute(candidate,[second]),false);
 assert.equal(candidateInRoute(candidate,[first,second]),true);
 assert.equal(candidateInRoute({...candidate,actions:[{id:'beast:9045:surge',from:3,to:5}]},[first,second]),false);
 const prepared={id:'prepared:production:target',actions:[{id:'production',from:0,to:1},{id:'target',from:0,to:1}]};
 assert.equal(candidateInRoute(prepared,[{id:'target',from:0,to:1}]),false);
 assert.equal(candidateInRoute(prepared,[{id:'production',from:0,to:1},{id:'target',from:0,to:1}]),true);
});

test('supplement buttons bind to the same editable definitions and exclude unrelated or derived fields',()=>{
 const initial={inputDefinitions:[
   {id:'legacy:beast:9045',fields:[{key:'node',type:'boolean',source:'미제공'}]},
   {id:'legacy:beast:9027',fields:[{key:'raw',source:'공개통계'}]},
   {id:'legacy:bonus:70',fields:[{key:'affectedShare:70',readOnly:true,source:'사용자입력'}]},
   {id:'full:upgrade',fields:[{key:'level',source:'미제공'}]},
 ]};
 const phoenix={id:'existing:beast:9045:surge:3',actions:[{id:'beast:9045:surge',from:2,to:3}]};
 assert.deepEqual(candidateInputDefinitions(phoenix,initial).map(row=>row.id),['legacy:beast:9045']);
 assert.deepEqual(candidateInputDefinitions({id:'full:upgrade'},initial).map(row=>row.id),['full:upgrade']);
 assert.deepEqual(candidateInputDefinitions({id:'existing:beast:9027:surge:4'},initial),[]);
  const withMissingShare={inputDefinitions:[{id:'legacy:bonus:70',fields:[{key:'affectedShare:70',source:'미제공'}]}]};
  assert.deepEqual(candidateInputDefinitions({id:'existing:forbidden:1:1',bonusEffects:[{type:70}]},withMissingShare),[]);
  assert.deepEqual(candidateInputDefinitions({...phoenix,bonusEffects:[{type:70}]},withMissingShare).map(row=>row.id),['legacy:bonus:70']);
});
