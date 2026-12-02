import test from 'node:test';
import assert from 'node:assert/strict';
import { recommendUnifiedGrowth } from '../../calc/growth/unified-growth.js';
import { groupConsecutiveRoute, blessingBreakdown, blessingOrderPreview } from '../../calc/growth/route-display.js';
const close = (a,b) => assert.ok(Math.abs(a-b) < Math.max(1e-8, Math.abs(b)*1e-8), `${a} != ${b}`);
const options = { snapshot: { v:1, g:{}, r:{}, c:{} }, comparisonMode:'currency', stepBasis:'group', steps:6 };
function builder(gain, accelerate=true) {
  let calls=0;
  const blessing = (state,id,count=1) => {
    const from=state.levels[id]||0,q=from+(id==='power'?10:10.2);
    return {id,name:id,table:'Destiny',contentId:'destiny',from,to:from+count,purchaseCount:count,
      blessing:{q},gainLog10:Math.log1p(count/q)/Math.LN10,costs:[{resource:'1:0',amount:String(60*count)}],
      transition:{levels:{[id]:from+count}}};
  };
  const build = state => {
    calls++;
    const n=state.levels.upgrade||0;
    return {candidates:[blessing(state,'power'),blessing(state,'damage'),
      {id:`epic:${n}`,name:'epic',from:n,to:n+1,gainLog10:gain/2**n,costs:[{resource:'1:0',amount:'60'}],transition:{levels:{upgrade:n+1}}}]};
  };
  if(accelerate)build.blessingBatch=blessing;
  build.calls=()=>calls;
  return build;
}
test('hundreds of thousands of blessings reach six complete segments with bounded candidate rebuilds',()=>{
  const build=builder(0.00001);
  const result=recommendUnifiedGrowth({...options,buildCandidates:build,maxPurchases:100});
  const groups=groupConsecutiveRoute(result.route);
  assert.equal(groups.length,6);assert.equal(result.stopReason,'group-count');
  assert.deepEqual(groups.map(row=>row.table==='Destiny'?'blessing':'epic'),['blessing','epic','blessing','epic','blessing','epic']);
  assert.ok(result.purchaseCount>100000);assert.ok(build.calls()<60,build.calls());
  assert.equal(result.state.levels.upgrade,3);
  close(Number(result.totalCurrencyCost),result.purchaseCount*60);
  assert.equal(blessingBreakdown(groups[0]).reduce((n,row)=>n+row.count,0),groups[0].purchaseCount);
  assert.equal(blessingOrderPreview(groups[0]).length,200);
});
test('batched boundaries, state, costs, gains and exact order match individual greedy purchases',()=>{
  const slow=recommendUnifiedGrowth({...options,buildCandidates:builder(0.02,false)});
  const fast=recommendUnifiedGrowth({...options,buildCandidates:builder(0.02)});
  assert.equal(fast.stopReason,'group-count');
  assert.equal(fast.purchaseCount,slow.purchaseCount);
  assert.deepEqual(fast.state.levels,slow.state.levels);
  close(Number(fast.totalCurrencyCost),Number(slow.totalCurrencyCost));close(fast.totalGainLog10,slow.totalGainLog10);
  const a=groupConsecutiveRoute(fast.route),b=groupConsecutiveRoute(slow.route);
  assert.deepEqual(a.filter(row=>row.table==='Destiny').map(row=>blessingOrderPreview(row,2000)),b.filter(row=>row.table==='Destiny').map(row=>blessingOrderPreview(row,2000)));
});
test('only blessings stop explicitly instead of manufacturing later upgrade segments',()=>{
  const full=builder(0.02),build=state=>({candidates:full(state).candidates.filter(row=>row.table==='Destiny')});
  build.blessingBatch=full.blessingBatch;
  const result=recommendUnifiedGrowth({...options,buildCandidates:build});
  assert.equal(result.stopReason,'blessing-only');assert.equal(result.displayGroupCount,1);assert.equal(result.purchaseCount,1);
});
test('a changing competing score rejects the jump and preserves sequential results',()=>{
  const make=accelerate=>{
    const base=builder(0.02,accelerate);
    const build=state=>{const out=base(state);out.candidates.at(-1).gainLog10*=1+(state.levels.power||0);return out;};
    if(accelerate)build.blessingBatch=base.blessingBatch;
    return build;
  };
  const slow=recommendUnifiedGrowth({...options,buildCandidates:make(false)}),fast=recommendUnifiedGrowth({...options,buildCandidates:make(true)});
  assert.deepEqual(fast.state.levels,slow.state.levels);close(fast.totalGainLog10,slow.totalGainLog10);
});

test('batch recipe cost differences fall back without spending the rejected quote',()=>{
  const build=builder(0.02),bulk=build.blessingBatch;
  build.blessingBatch=(state,id,count)=>{const row=bulk(state,id,count);row.costs[0].amount=String(30*count);return row;};
  const slow=recommendUnifiedGrowth({...options,buildCandidates:builder(0.02,false)}),fast=recommendUnifiedGrowth({...options,buildCandidates:build});
  assert.deepEqual(fast.state.levels,slow.state.levels);assert.equal(fast.totalCurrencyCost,slow.totalCurrencyCost);
});
