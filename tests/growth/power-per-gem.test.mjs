import test from 'node:test';
import assert from 'node:assert/strict';
import { powerPercentPerGem, formatPowerPerGem, gemCostLogFromCosts, showsPowerPerGem } from '../../calc/growth/power-per-gem.js';
import { groupConsecutiveRoute } from '../../calc/growth/route-display.js';
import { compareSpecEfficiency } from '../../calc/growth/spec-efficiency.js';

const close=(a,b,tolerance=1e-12)=>assert.ok(Math.abs(a-b)<tolerance,`${a} != ${b}`);

test('display is arithmetic relative percentage gain per gem, not the logarithmic ranking score',()=>{
 const result=powerPercentPerGem(Math.log10(1.1),Math.log10(100));
 assert.equal(result.status,'known');close(10**result.percentLog10,0.1);
 assert.equal(formatPowerPerGem(Math.log10(1.1),2),'보석 1개당 파워 +0.1% · 투자 평균');
 close(10**powerPercentPerGem(Math.log10(1.5),Math.log10(116)).percentLog10,50/116);
});

test('tiny positive gains retain their first-order percentage instead of cancelling to zero',()=>{
 for(const gain of [1e-20,1e-100,Number.MIN_VALUE]){
  const result=powerPercentPerGem(gain,0);
  assert.equal(result.status,'known');assert.ok(Number.isFinite(result.percentLog10));
  close(result.percentLog10,Math.log10(gain)+Math.log10(Math.LN10)+2,1e-11);
  assert.doesNotMatch(formatPowerPerGem(gain,0),/\+0%|Infinity|NaN/);
 }
});

test('large gains and costs cancel in log space without overflowing intermediate powers',()=>{
 close(powerPercentPerGem(1000,1002).percentLog10,0);
 assert.equal(formatPowerPerGem(1000,1002),'보석 1개당 파워 +1% · 투자 평균');
 close(powerPercentPerGem(1000,0).percentLog10,1002);
 assert.match(formatPowerPerGem(1000,0),/\+1e1002%/);
 close(powerPercentPerGem(1,1000).percentLog10,Math.log10(9)+2-1000);
 assert.doesNotMatch(formatPowerPerGem(1,1000),/Infinity|NaN|\+0%/);
});

test('series and exponential branches agree with independent moderate-range arithmetic',()=>{
 for(const gain of [1e-6,0.000009999,0.00001,0.01,0.5,5,19.999,20,20.001]){
  const expected=Math.log10(Math.expm1(gain*Math.LN10)*100/37);
  close(powerPercentPerGem(gain,Math.log10(37)).percentLog10,expected);
 }
});

test('zero, unknown and invalid costs never display infinite or fabricated unit efficiency',()=>{
 assert.equal(formatPowerPerGem(1,-Infinity),'보석 환산 비용 0 · 단위당 증가율 산정 제외');
 for(const cost of [null,undefined,NaN,Infinity]){
  const result=powerPercentPerGem(1,cost);assert.equal(result.status,'unknown-cost');assert.equal(result.percentLog10,null);
  assert.match(formatPowerPerGem(1,cost),/비용 미확인/);
 }
 assert.equal(powerPercentPerGem(-1,0).status,'unknown-gain');
 assert.equal(formatPowerPerGem(0,0),'보석 1개당 파워 +0% · 투자 평균');
});

test('merged groups use summed gem costs and compounded gains despite stale first-step cost metadata',()=>{
 const step=(from,cost,ratio)=>({id:'epic:1',name:'강화',from,to:from+1,scope:'current',currency:'1:0',objective:'power',
  gainLog10:Math.log10(ratio),costLog:Math.log10(cost),gemCostLog10:Math.log10(cost),costs:[{resource:'1:0',amount:String(cost)}]});
 const [group]=groupConsecutiveRoute([step(0,10,1.1),step(1,30,1.2)]);
 assert.equal(group.displaySteps.length,2);close(group.costLog,1); // This inherited value is deliberately stale.
 const cost=gemCostLogFromCosts(group.costs);close(10**cost,40);
 close(10**powerPercentPerGem(group.gainLog10,cost).percentLog10,0.8);
 assert.equal(formatPowerPerGem(group.gainLog10,cost,'구간 평균'),'보석 1개당 파워 +0.8% · 구간 평균');
});

test('cost aggregation preserves unknowns and does not count an unconverted material as zero',()=>{
 close(gemCostLogFromCosts([{resource:'1:0',amountLog10:1000},{resource:'1:0',amountLog10:1000}]),1000+Math.log10(2));
 assert.equal(gemCostLogFromCosts([{resource:'1:0',amountLog10:-Infinity}]),-Infinity);
 for(const costs of [undefined,[{resource:'1:0'}],[{resource:'1:0',amountLog10:null}],[{resource:'1:0',amount:'bad'}],
  [{resource:'1:0',amount:10},{resource:'unknown',amount:1}]])assert.equal(gemCostLogFromCosts(costs),null);
});

test('power labels are limited to current-power comparisons on a gem basis',()=>{
 assert.equal(showsPowerPerGem({objective:'power',basis:'gem'}),true);
 for(const objective of ['gold','science','stat:2'])assert.equal(showsPowerPerGem({objective,basis:'gem'}),false);
 for(const basis of ['time','currency',''])assert.equal(showsPowerPerGem({objective:'power',basis}),false);
 for(const scope of ['production','future','reset','temporary'])assert.equal(showsPowerPerGem({objective:'power',basis:'gem',scope}),false);
});

test('adding a percentage-average display does not change the existing logarithmic recommendation order',()=>{
 const rows=[{id:'small',name:'small',gainLog10:Math.log10(1.1),costs:[{resource:'1:0',amount:1}]},
  {id:'large',name:'large',gainLog10:Math.log10(2),costs:[{resource:'1:0',amount:8}]}];
 const comparison=compareSpecEfficiency(rows,{mode:'gem'});
 assert.deepEqual(comparison.ranked.map(row=>row.id),['small','large']);
 const saved=structuredClone(comparison);
 const display=comparison.ranked.map(row=>powerPercentPerGem(row.gainLog10,row.gemCostLog10));
 assert.ok(display[1].percentLog10>display[0].percentLog10); // The arithmetic averages intentionally differ from rank order.
 assert.deepEqual(comparison,saved);
});
