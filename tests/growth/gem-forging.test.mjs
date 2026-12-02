import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GEM_PURCHASE_PRICES, withGemForging } from '../../calc/growth/gem-forging.js';
import { quoteForge } from '../../calc/growth/forge-model.js';
import { recommendUnifiedGrowth } from '../../calc/growth/unified-growth.js';
import { groupConsecutiveRoute } from '../../calc/growth/route-display.js';
const catalog = JSON.parse(await readFile(new URL('../../calc/growth/forge-data.json', import.meta.url), 'utf8'));
catalog.materials['1:0'] = { name: '보석' };
const state = () => ({ snapshot: { v: 1, g: {}, r: { forge_level: { n: 25 } }, c: {} }, inputs: {}, craftedStock: {}, levels: {}, resources: {}, completed: [] });
const row = (id, resource, amount, gainLog10 = 1) => ({ id, name: id, from: 0, to: 1, gainLog10,
  costs: [{ resource, amount: String(amount) }], transition: { completed: [id] } });
const priced = requirements => quoteForge(requirements, catalog, { forgeLevel: 25, resourcePrices: GEM_PURCHASE_PRICES });

test('spellbooks are purchased at 0.4 gems rather than recursively forged from free runes', () => {
  const result = priced({ '103:0': 150 });
  assert.equal(result.ok, true); assert.deepEqual(result.leaves, { '103:0': 150 });
  assert.deepEqual(result.crafts, {});
  const converted = withGemForging([row('book', '103:0', 150)], catalog, state()).candidates[0];
  assert.equal(converted.costs[0].amount, '60');
});

test('real awakening stone recipe includes its blessing chain and all purchased books', () => {
  const result = withGemForging([row('awakening', '17:0', 1)], catalog, state());
  assert.equal(result.blocked.length, 0);
  const plan = result.candidates[0];
  assert.equal(plan.costs[0].amount, '280'); // 3 * 150 + 250 books, at 0.4 gems.
  assert.ok(Math.abs(10 ** plan.gemMaterials.find(row => row.resource === '103:0').amountLog10 - 700) < 1e-9);
  assert.deepEqual(plan.forgeCrafts, { 230: 3, 240: 1 });
  assert.equal(plan.executionHours, '0'); assert.ok(plan.baseForgeHours > 0);
  assert.equal(plan.gemMaterials.find(row => row.resource === '107:0').gemUnitPrice, 0);
});

test('gem mode prefers cheaper materials even when that recipe takes longer', () => {
  const data = { materials: { item: { name: '제작품' }, '103:0': { name: '마법서' } }, recipes: [
    { id: 'fast', output: { key: 'item', count: 1 }, inputs: { '103:0': 10 }, seconds: 1, unlockLevel: 1 },
    { id: 'cheap', output: { key: 'item', count: 1 }, inputs: { '103:0': 5 }, seconds: 100, unlockLevel: 1 },
  ] };
  assert.deepEqual(quoteForge({ item: 1 }, data, { forgeLevel: 1 }).crafts, { fast: 1 });
  const result = quoteForge({ item: 1 }, data, { forgeLevel: 1, resourcePrices: GEM_PURCHASE_PRICES });
  assert.deepEqual(result.crafts, { cheap: 1 }); assert.equal(result.leaves['103:0'], 5);
});

test('only the five agreed resources are free and locked or unpriced ingredients stay excluded', () => {
  const raw = ['14:0', '107:0', '22:0', '26:0', '109:0'].map(key => row(key, key, 10));
  const result = withGemForging([...raw, row('unpriced', 'unknown:0', 1)], catalog, state());
  assert.ok(result.candidates.every(candidate => candidate.costs[0].amount === '0'));
  assert.equal(result.candidates.length, 5); assert.equal(result.blocked[0].id, 'unpriced');
  assert.deepEqual(priced({ '22:0': 10, '26:0': 10 }).crafts, {});
  const locked = state(); locked.snapshot.r.forge_level.n = 1;
  assert.equal(withGemForging([row('locked', '17:0', 1)], catalog, locked).candidates.length, 0);
});

test('forged upgrades compete against direct gem upgrades by effect per gem', () => {
  const result = recommendUnifiedGrowth({ snapshot: state().snapshot, comparisonMode: 'currency', steps: 1,
    buildCandidates: current => withGemForging([row('forge', '16:0', 1), row('direct', '1:0', 80)], catalog, current) });
  assert.equal(result.route[0].id, 'forge'); assert.equal(result.totalCurrencyCost, '60');
});

test('batch leftovers are reused in later purchases and merged details charge only once', () => {
  const result = recommendUnifiedGrowth({ snapshot: state().snapshot, comparisonMode: 'currency', steps: 2,
    buildCandidates: current => {
      const from = current.levels.a || 0;
      return withGemForging([{ ...row('a', '21:0', 1), from, to: from + 1,
        transition: { levels: { a: from + 1 } } }], catalog, current);
    } });
  assert.equal(result.totalCurrencyCost, '40');
  assert.equal(result.route[1].costs[0].amount, '0');
  assert.equal(result.state.craftedStock['21:0'], 3);
  const [group] = groupConsecutiveRoute(result.route);
  assert.deepEqual(group.forgeCrafts, { 260: 1 });
  assert.equal(group.gemMaterials.find(row => row.resource === '103:0').amountLog10, 2);
});

test('existing priced prerequisite quotes preserve leftovers without forging twice', () => {
  const forgeQuote = priced({ '21:0': 1 });
  const candidate = { ...row('existing', '103:0', 100), forgeQuote, costs: Object.entries(forgeQuote.leaves).map(([resource, amount]) => ({ resource, amount: String(amount) })) };
  const converted = withGemForging([candidate], catalog, state()).candidates[0];
  assert.equal(converted.costs[0].amount, '40');
  assert.equal(converted.transition.craftedStock['21:0'], 4);
  assert.deepEqual(converted.forgeCrafts, { 260: 1 });
});

test('prism stones now include free crystals and paid spellbook forging chains', () => {
  const result = withGemForging([row('prism', '114:0', 1)], catalog, state());
  assert.equal(result.blocked.length, 0);
  const [candidate] = result.candidates;
  assert.equal(candidate.gemMaterials.find(row => row.resource === '109:0').gemUnitPrice, 0);
  assert.ok(Number(candidate.costs[0].amount) > 0);
  assert.ok(candidate.gemMaterials.some(row => row.resource === '103:0'));
  assert.ok(Object.hasOwn(candidate.forgeCrafts, '290'));
});
