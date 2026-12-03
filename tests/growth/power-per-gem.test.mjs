import test from 'node:test';
import assert from 'node:assert/strict';
import { powerPercentPerGem, formatPowerPerGem, formatTotalPowerGain, gemCostLogFromCosts, showsPowerPerGem } from '../../calc/growth/power-per-gem.js';
import { groupConsecutiveRoute } from '../../calc/growth/route-display.js';
import { compareSpecEfficiency } from '../../calc/growth/spec-efficiency.js';

const close=(a,b,tolerance=1e-12)=>assert.ok(Math.abs(a-b)<tolerance,`${a} != ${b}`);

test('display compounds the same log-gain-per-gem score used by the recommendation',()=>{
 const result=powerPercentPerGem(Math.log10(1.1),Math.log10(100));
 assert.equal(result.status,'known');close(10**result.percentLog10,0.09535561438964504);
 assert.equal(formatPowerPerGem(Math.log10(1.1),2),'보석당 효율 +0.09536% · 복리 환산 · 투자 평균');
 close(10**powerPercentPerGem(Math.log10(1.5),Math.log10(116)).percentLog10,0.35015048585045966);
});

test('reported blessing and library intervals match the corrected efficiency order',()=>{
 const blessing=powerPercentPerGem(1.398511053549207,Math.log10(4860));
 const library=powerPercentPerGem(10.557455555807264,Math.log10(69280));
 close(10**blessing.percentLog10,0.06628102415900627);
 close(10**library.percentLog10,0.03509484008775429);
 assert.ok(blessing.percentLog10>library.percentLog10);
 assert.match(formatPowerPerGem(10.557455555807264,Math.log10(69280),'구간 평균'),/\+0\.03509% · 복리 환산 · 구간 평균/);
 assert.doesNotMatch(formatPowerPerGem(10.557455555807264,Math.log10(69280)),/5\.21e7/i);
 assert.equal(formatTotalPowerGain(1.398511053549207),'+2,403%');
 assert.equal(formatTotalPowerGain(10.557455555807264),'+3.61e12%');
});

test('tiny positive gains retain their first-order percentage instead of cancelling to zero',()=>{
 for(const gain of [1e-20,1e-100,Number.MIN_VALUE]){
  const result=powerPercentPerGem(gain,0);
  assert.equal(result.status,'known');assert.ok(Number.isFinite(result.percentLog10));
  close(result.percentLog10,Math.log10(gain)+Math.log10(Math.LN10)+2,1e-11);
  assert.doesNotMatch(formatPowerPerGem(gain,0),/\+0%|Infinity|NaN/);
 }
});

test('large and tiny normalized scores stay in logs instead of overflowing or underflowing',()=>{
 close(10**powerPercentPerGem(1000,3).percentLog10,900,1e-10);
 close(10**powerPercentPerGem(1e300,300).percentLog10,900,1e-10);
 close(powerPercentPerGem(1000,1002).percentLog10,-999+Math.log10(Math.LN10)+2);
 close(powerPercentPerGem(1000,0).percentLog10,1002);
 assert.match(formatPowerPerGem(1000,0),/\+1e1002%/);
 close(powerPercentPerGem(1,1000).percentLog10,Math.log10(Math.LN10)+2-1000);
 close(powerPercentPerGem(Number.MIN_VALUE,1000).percentLog10,Math.log10(Number.MIN_VALUE)-1000+Math.log10(Math.LN10)+2);
 assert.doesNotMatch(formatPowerPerGem(1,1000),/Infinity|NaN|\+0%/);
 assert.equal(powerPercentPerGem(1,-1000).status,'out-of-range');
 assert.match(formatPowerPerGem(1,-1000),/계산 범위 초과/);
 assert.doesNotMatch(formatPowerPerGem(1,-1000),/Infinity|NaN/);
});

test('series and exponential branches agree with independent moderate-range arithmetic',()=>{
 for(const normalizedGain of [1e-6,0.000009999,0.00001,0.01,0.5,5,19.999,20,20.001]){
  const expected=Math.log10(Math.expm1(normalizedGain*Math.LN10)*100);
  close(powerPercentPerGem(normalizedGain*37,Math.log10(37)).percentLog10,expected);
 }
});

test('zero, unknown and invalid costs never display infinite or fabricated unit efficiency',()=>{
 assert.equal(formatPowerPerGem(1,-Infinity),'보석 환산 비용 0 · 단위당 증가율 산정 제외');
 for(const cost of [null,undefined,NaN,Infinity]){
  const result=powerPercentPerGem(1,cost);assert.equal(result.status,'unknown-cost');assert.equal(result.percentLog10,null);
  assert.match(formatPowerPerGem(1,cost),/비용 미확인/);
 }
 assert.equal(powerPercentPerGem(-1,0).status,'unknown-gain');
 assert.equal(formatPowerPerGem(0,0),'보석당 효율 +0% · 복리 환산 · 투자 평균');
});

test('total power growth remains a separate stable percent display',()=>{
 assert.equal(formatTotalPowerGain(Math.log10(1.5)),'+50%');
 assert.equal(formatTotalPowerGain(1000),'+1e1002%');
 assert.equal(formatTotalPowerGain(0),'+0%');
 assert.doesNotMatch(formatTotalPowerGain(Number.MIN_VALUE),/\+0%|Infinity|NaN/);
 assert.match(formatTotalPowerGain(null),/미확인/);
});

test('merged groups use summed gem costs and compounded gains despite stale first-step cost metadata',()=>{
 const step=(from,cost,ratio)=>({id:'epic:1',name:'강화',from,to:from+1,scope:'current',currency:'1:0',objective:'power',
  gainLog10:Math.log10(ratio),costLog:Math.log10(cost),gemCostLog10:Math.log10(cost),costs:[{resource:'1:0',amount:String(cost)}]});
 const [group]=groupConsecutiveRoute([step(0,10,1.1),step(1,30,1.2)]);
 assert.equal(group.displaySteps.length,2);close(group.costLog,1); // This inherited value is deliberately stale.
 const cost=gemCostLogFromCosts(group.costs);close(10**cost,40);
 close(10**powerPercentPerGem(group.gainLog10,cost).percentLog10,Math.expm1(Math.log(1.32)/40)*100);
 const weightedLogEfficiency=(Math.log10(1.1)/10*10+Math.log10(1.2)/30*30)/40;
 close(group.gainLog10/10**cost,weightedLogEfficiency);
 assert.match(formatPowerPerGem(group.gainLog10,cost,'구간 평균'),/복리 환산 · 구간 평균/);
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

test('normalized display is monotonic with real logarithmic ranking and leaves that ranking untouched',()=>{
 const rows=[{id:'small',name:'small',gainLog10:Math.log10(1.1),costs:[{resource:'1:0',amount:1}]},
  {id:'large',name:'large',gainLog10:Math.log10(2),costs:[{resource:'1:0',amount:8}]},
  {id:'blessing',name:'blessing',gainLog10:1.398511053549207,costs:[{resource:'1:0',amount:4860}]},
  {id:'library',name:'library',gainLog10:10.557455555807264,costs:[{resource:'1:0',amount:69280}]}];
 const comparison=compareSpecEfficiency(rows,{mode:'gem'});
 assert.deepEqual(comparison.ranked.map(row=>row.id),['small','large','blessing','library']);
 const saved=structuredClone(comparison);
 const display=comparison.ranked.map(row=>powerPercentPerGem(row.gainLog10,row.gemCostLog10));
 for(let index=1;index<display.length;index++)assert.ok(display[index-1].percentLog10>display[index].percentLog10);
 assert.deepEqual(comparison,saved);
});
