import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GEM_PURCHASE_PRICES, withGemForging } from '../../calc/growth/gem-forging.js';
import { createGemValuation, GEM_PER_SPELL_BOOK, SPELL_BOOKS_PER_GEM } from '../../calc/growth/gem-valuation.js';
import { quoteGemCandidate } from '../../calc/growth/gem-comparison.js';

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} != ${b}`);
const row=(id,costs,gainLog10=0.1)=>({id,name:id,gainLog10,costs});
const catalog=JSON.parse(await readFile(new URL('../../calc/growth/forge-data.json',import.meta.url),'utf8'));
const valuation=createGemValuation({recipes:catalog.recipes,resources:catalog.materials,forgeLevel:25});

test('standalone valuation shares the deployed 0.4-gem spellbook price as its single source',()=>{
 assert.equal(GEM_PER_SPELL_BOOK,GEM_PURCHASE_PRICES['103:0']);assert.equal(GEM_PER_SPELL_BOOK,0.4);
 assert.equal(SPELL_BOOKS_PER_GEM,2.5);
 const q=quoteGemCandidate(row('mixed',[{resource:'1:0',amount:100},{resource:'103:0',amount:40}]));
 assert.equal(q.gemCostText,'116');assert.equal(q.bookCostText,'290');close(q.scoreLog,Math.log10(0.1/116));
 assert.equal(quoteGemCandidate(row('book',[{resource:'SpellBook',amount:150}])).gemCostText,'60');
});

test('all five deployed zero-price assumptions stay comparable and explicitly classified',()=>{
 const zero=Object.entries(GEM_PURCHASE_PRICES).filter(([,unit])=>unit===0).map(([resource])=>resource);
 assert.deepEqual(zero,['14:0','107:0','22:0','26:0','109:0']);
 for(const resource of zero){
  const q=quoteGemCandidate(row(resource,[{resource,amount:20}]));
  assert.equal(q.gemCostText,'0');assert.equal(q.rankable,true);assert.equal(q.scoreLog,Infinity);
  assert.equal(q.valuationStatus,'excluded-only');assert.equal(q.excludedValuationCosts[0].resource,resource);
 }
});

test('full investment value is independent from owned stock or previous hourly inputs',()=>{
 const candidate=row('book',[{resource:'103:0',amount:40}]);
 const owned=quoteGemCandidate(candidate,{'103:0':{balance:40,incomePerHour:0}});
 const deficit=quoteGemCandidate(candidate,{'103:0':{balance:0},'1:0':{balance:1000000}});
 assert.equal(owned.gemCostText,'16');assert.equal(deficit.gemCostText,'16');
 assert.equal(owned.readiness.status,'ready');assert.equal(deficit.readiness.status,'shortfall');
 assert.equal(deficit.readiness.shortages[0].amount,'40');
});

test('duplicates and verified snapshot names use canonical costs and profile balances',()=>{
 const prices=createGemValuation({recipes:catalog.recipes,forgeLevel:25,resources:{...catalog.materials,'20:0':{snapshotKey:'Clock'}}});
 const q=quoteGemCandidate(row('alias',[{resource:'Clock',amount:1}]),{Clock:{balance:0},'20:0':{balance:1}},prices);
 assert.equal(q.costs[0].resource,'20:0');assert.equal(q.gemCostText,'60');assert.equal(q.readiness.status,'ready');
 const duplicate=quoteGemCandidate(row('gem',[{resource:'Gem',amount:2},{resource:'gems',amount:3},{resource:'1:0',amount:5}]));
 assert.equal(duplicate.gemCostText,'10');assert.equal(duplicate.costs.length,1);
 const ambiguous=createGemValuation({resources:{a:{snapshotKey:'Ambiguous'},b:{snapshotKey:'Ambiguous'}}});
 assert.equal(ambiguous.canonical('Ambiguous'),'Ambiguous');
});

test('crafted resources use actual whole batches rather than a fractional unit price',()=>{
 const q=quoteGemCandidate(row('clock',[{resource:'20:0',amount:1}]),{},valuation);
 assert.equal(q.gemCostText,'60');assert.equal(q.valuationForgeQuote.stock['20:0'],2);
 assert.equal(q.valuationForgeQuote.leaves['103:0'],150);assert.equal(q.costs[0].gemUnitValue,null);
 assert.ok(q.valuationExclusions.includes('107:0'));
 const blessing=quoteGemCandidate(row('blessing',[{resource:'16:0',amount:4}]),{},valuation);
 assert.equal(blessing.gemCostText,'240');assert.equal(blessing.valuationForgeQuote.leaves['103:0'],600);
});

test('standalone crafted quotes can reenter the primary converter without masquerading as expanded leaves',()=>{
 const candidate={...row('clock',[{resource:'20:0',amount:1}]),transition:{completed:['clock']}};
 const standalone=quoteGemCandidate(candidate,{},valuation);
 assert.equal(Object.hasOwn(standalone,'forgeQuote'),false);
 assert.equal(standalone.costs[0].resource,'20:0');
 const primary=withGemForging([standalone],catalog,{snapshot:{v:1,r:{forge_level:{n:25}}},craftedStock:{}});
 assert.deepEqual(primary.blocked,[]);assert.equal(primary.candidates[0].costs[0].amount,'60');
 assert.equal(primary.candidates[0].forgeCrafts[251],1);
 assert.equal(primary.candidates[0].transition.craftedStock['20:0'],2);
});

test('standalone full-batch costs match the deployed conversion for real forge items',()=>{
 for(const resource of ['17:0','20:0','20:1','21:0','21:1','23:0','31:0','31:1','114:0']){
  const candidate=row(resource,[{resource,amount:1}]);
  const primary=withGemForging([candidate],catalog,{snapshot:{v:1,r:{forge_level:{n:25}}},craftedStock:{}});
  assert.equal(primary.blocked.length,0,resource);
  const secondary=quoteGemCandidate(candidate,{},valuation);
  close(Number(secondary.gemCostText),Number(primary.candidates[0].costs[0].amount));
 }
});

test('multiple crafted costs in one candidate share intermediate leftovers once',()=>{
 const make=(id,key,inputs,count=1)=>({id,output:{key,count},inputs,seconds:1,unlockLevel:1,deterministic:true,unique:false});
 const prices=createGemValuation({forgeLevel:1,recipes:[make('part','part',{'103:0':10},3),make('a','a',{part:2}),make('b','b',{part:1})]});
 const q=quoteGemCandidate(row('combined',[{resource:'a',amount:1},{resource:'b',amount:1}]),{},prices);
 assert.equal(q.gemCostText,'4');assert.equal(q.valuationForgeQuote.crafts.part,1);assert.equal(q.valuationForgeQuote.leaves['103:0'],10);
});

test('unknown positive resources keep a subtotal without becoming free or comparable',()=>{
 const q=quoteGemCandidate(row('partial',[{resource:'1:0',amount:100},{resource:'unpriced',amount:8}]),{unpriced:{balance:100}},valuation);
 assert.equal(q.gemCostText,null);assert.equal(q.pricedGemCostText,'100');assert.equal(q.rankable,false);
 assert.equal(q.unpricedCosts[0].amount,'8');assert.equal(q.scoreLog,null);
 for(const resource of ['toString','valueOf'])assert.equal(quoteGemCandidate(row(resource,[{resource,amount:1}]),{},valuation).rankable,false);
});

test('locked, unknown and New World forge conditions cannot inherit main-world material prices',()=>{
 for(const prices of [createGemValuation({recipes:catalog.recipes}),createGemValuation({recipes:catalog.recipes,forgeLevel:0}),createGemValuation({recipes:catalog.recipes,forgeLevel:25,context:'new-world'})]){
  assert.equal(quoteGemCandidate(row('clock',[{resource:'20:0',amount:1}]),{},prices).rankable,false);
 }
 assert.equal(quoteGemCandidate(row('book',[{resource:'103:0',amount:10}]),{},createGemValuation({context:'new-world'})).gemCostText,'4');
});

test('missing costs are rejected while explicit zero unknown material does not need a price',()=>{
 const q=quoteGemCandidate(row('zero',[{resource:'unknown',amount:0}]));
 assert.equal(q.gemCostText,'0');assert.equal(q.valuationStatus,'complete');assert.equal(q.rankable,true);
 for(const amount of [undefined,null,'',-1])assert.throws(()=>quoteGemCandidate(row('bad',[{resource:'1:0',amount}])));
 assert.throws(()=>quoteGemCandidate(row('bad',[{resource:'__proto__',amount:1}])));
});

test('large anchor values retain logarithmic precision and crafting time is a separate reference',()=>{
 const q=quoteGemCandidate({...row('large',[{resource:'103:0',amount:'1e1000'}]),executionHours:'1e500'});
 close(q.gemCostLog10,1000+Math.log10(0.4));assert.equal(q.bookCostText,'1e1000');assert.ok(Number.isFinite(q.scoreLog));
 assert.equal(q.executionHours,'1e500');
 const tooLarge=quoteGemCandidate(row('craft',[{resource:'20:0',amount:'1e1000'}]),{},valuation);
 assert.equal(tooLarge.rankable,false);assert.match(tooLarge.unpricedCosts[0].reason,/정확한 계산 범위/);
});

test('the selected objective and permanent scope stay explicit',()=>{
 assert.throws(()=>quoteGemCandidate({...row('future',[]),scope:'future'}));
 assert.throws(()=>quoteGemCandidate({...row('different',[]),objective:'science'}, {},valuation,'power'));
 assert.equal(quoteGemCandidate({...row('science',[{resource:'1:0',amount:1}]),objective:'science',scope:'production'}, {},valuation,'science').rankable,true);
});
