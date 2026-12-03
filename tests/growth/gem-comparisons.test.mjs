import test from 'node:test';
import assert from 'node:assert/strict';
import {compareSpecEfficiency} from '../../calc/growth/spec-efficiency.js';
import {compareManualInvestments} from '../../calc/growth/manual-investments.js';

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} != ${b}`);
test('individual comparisons use the fixed gem/book basis with no income inputs',()=>{
 const candidates=[
  {id:'gem',name:'보석 투자',gainLog10:1,costs:[{resource:'1:0',amount:'100'}]},
  {id:'book',name:'마법서 투자',gainLog10:1,costs:[{resource:'103:0',amount:'250'}]},
  {id:'mixed',name:'혼합 투자',gainLog10:2,costs:[{resource:'1:0',amount:'100'},{resource:'103:0',amount:'250'}],executionHours:'24'},
 ];
 const result=compareSpecEfficiency(candidates,{mode:'gem',resources:{'1:0':{balance:'1000',incomePerHour:'obsolete invalid rate'},'103:0':{balance:'0'}}});
 assert.equal(result.ranked.length,3);assert.equal(result.unranked.length,0);
 for(const row of result.ranked)close(row.scoreLog,-2);
 assert.equal(result.ranked.find(r=>r.id==='gem').affordable,true);
 assert.equal(result.ranked.find(r=>r.id==='book').affordable,false);
 assert.equal(result.ranked.find(r=>r.id==='mixed').bookCostText,'500');
 assert.equal(result.ranked.find(r=>r.id==='mixed').executionHours,'24');
 const separate=compareSpecEfficiency([...candidates,{...candidates[0],id:'legacy',comparisonBasis:'legacy-power'}],{mode:'gem'});
 assert.notEqual(separate.ranked.find(r=>r.id==='gem').group,separate.ranked.find(r=>r.id==='legacy').group);
});

test('manual gem comparisons retain original cost balances and distinguish partial valuation',()=>{
 const result=compareManualInvestments({baseline:'1',costBasis:'gem',candidates:[
  {id:'mixed',name:'혼합 비용',after:'10',costs:[{resource:'Gem',amount:'100',balance:'200',incomePerHour:'obsolete invalid rate'},{resource:'SpellBook',amount:'40',balance:'50'}]},
  {id:'unknown',name:'미평가 재료',after:'10',costs:[{resource:'Gem',amount:'100'},{resource:'Unpriced',amount:'2'}]},
  {id:'future',name:'미래 보상',after:'10',scope:'future',costs:[{resource:'Gem',amount:'1'}]},
 ]});
 assert.equal(result.excluded.length,0);
 const mixed=result.ranked.find(r=>r.id==='mixed');assert.equal(mixed.group,'current:gem');close(mixed.gemCostLog10,Math.log10(116));
 assert.equal(mixed.affordable,true);assert.equal(mixed.costs[1].balance,'50');assert.equal(mixed.costs[1].resource,'SpellBook');
 const unknown=result.ranked.find(r=>r.id==='unknown');assert.equal(unknown.group,'unranked');assert.equal(unknown.scoreLog,null);assert.equal(unknown.pricedGemCostText,'100');
 assert.equal(result.ranked.find(r=>r.id==='future').group,'unranked');
});

test('excluded Ether and Rune costs use the same zero gem contribution as the current primary comparison',()=>{
 const costs=[{resource:'Gem',amount:'100',balance:'200'},{resource:'Rune',amount:'10000',balance:'20000'},{resource:'Ether',amount:'1000',balance:'0'}];
 const mixed={id:'mixed',name:'혼합',after:'10',gainLog10:1,costs};
 const only={id:'only',name:'비교 제외 재료만',after:'10',gainLog10:1,costs:costs.slice(1)};
 const manual=compareManualInvestments({baseline:'1',costBasis:'gem',candidates:[mixed,only]});
 assert.equal(manual.excluded.length,0);
 const m=manual.ranked.find(r=>r.id==='mixed');assert.equal(m.gemCostText,'100');assert.equal(m.affordable,false);assert.equal(m.excludedValuationCosts.length,2);
 const o=manual.ranked.find(r=>r.id==='only');assert.equal(o.group,'current:gem');assert.equal(o.gemCostText,'0');assert.equal(o.valuationStatus,'excluded-only');
 const spec=compareSpecEfficiency([mixed,only],{mode:'gem'});
 assert.equal(spec.ranked.length,2);assert.equal(spec.unranked.length,0);assert.equal(spec.ranked.find(row=>row.id==='only').gemCostText,'0');
});
