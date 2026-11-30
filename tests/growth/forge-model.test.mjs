import test from 'node:test';
import assert from 'node:assert/strict';
import { quoteForge, recommendGrowth } from '../../calc/growth/forge-model.js';

const catalog = { materials: { ore: { name: '원석' }, bar: { name: '주괴' }, gem: { name: '보석' } }, recipes: [
  { id: 'bar', output: { key: 'bar', count: 2 }, inputs: { ore: 3 }, seconds: 10, unlockLevel: 1 },
  { id: 'gem', output: { key: 'gem', count: 1 }, inputs: { bar: 3 }, seconds: 20, unlockLevel: 2 },
] };

test('recursive quote charges intermediate crafts, whole batches, and preserves surplus', () => {
  const input = { gem: 1 }; const stock = {};
  const result = quoteForge(input, catalog, { forgeLevel: 2, stock });
  assert.equal(result.ok, true); assert.equal(result.seconds, 40);
  assert.deepEqual(result.leaves, { ore: 6 }); assert.equal(result.stock.bar, 1);
  assert.deepEqual(result.crafts, { bar: 2, gem: 1 });
  assert.deepEqual(stock, {}); assert.deepEqual(input, { gem: 1 });
  const next = quoteForge({ bar: 1 }, catalog, { forgeLevel: 2, stock: result.stock });
  assert.equal(next.seconds, 0); assert.equal(next.stock.bar, 0);
});

test('locked manufactured resources never become free base resources; unknown forge level is explicit', () => {
  assert.equal(quoteForge({ gem: 1 }, catalog, { forgeLevel: 1 }).ok, false);
  assert.equal(quoteForge({ gem: 1 }, catalog).ok, false);
  const base = quoteForge({ ore: 4 }, catalog, { forgeLevel: 1 });
  assert.deepEqual(base.leaves, { ore: 4 }); assert.equal(base.seconds, 0);
  assert.equal(quoteForge({ typo: 4 }, catalog, { forgeLevel: 1 }).ok, false);
});

test('alternative recipes select available shortest chain while retaining all base costs', () => {
  const alternatives = { ...catalog, materials: { ...catalog.materials, rare: { name: '희귀' } }, recipes: [...catalog.recipes,
    { id: 'gem-fast', output: { key: 'gem', count: 1 }, inputs: { rare: 100 }, seconds: 5, unlockLevel: 3 },
  ] };
  assert.equal(quoteForge({ gem: 1 }, alternatives, { forgeLevel: 2 }).seconds, 40);
  const result = quoteForge({ gem: 1 }, alternatives, { forgeLevel: 3 });
  assert.equal(result.seconds, 5); assert.deepEqual(result.leaves, { rare: 100 });
});

test('cyclic and malformed recipes are rejected without recursion overflow', () => {
  const bad = { materials: { x: { name: 'x' } }, recipes: [{ id: 'cycle', output: { key: 'x', count: 1 }, inputs: { x: 1 }, seconds: 1, unlockLevel: 1 }] };
  assert.equal(quoteForge({ x: 1 }, bad, { forgeLevel: 1 }).ok, false);
  assert.equal(quoteForge({ ore: NaN }, catalog, { forgeLevel: 1 }).ok, false);
});

test('mixed bulk and small batches avoid paying for an unnecessary second bulk batch', () => {
  const books = { materials: { book: { name: '책' }, ore: { name: '원석' } }, recipes: [
    { id: 'bulk', output: { key: 'book', count: 100 }, inputs: { ore: 100 }, seconds: 10, unlockLevel: 1 },
    { id: 'small', output: { key: 'book', count: 25 }, inputs: { ore: 25 }, seconds: 3, unlockLevel: 1 },
    { id: 'unique', output: { key: 'book', count: 200 }, inputs: { ore: 1 }, seconds: 1, unlockLevel: 1, unique: true },
  ] };
  const result = quoteForge({ book: 125 }, books, { forgeLevel: 1 });
  assert.equal(result.seconds, 13); assert.deepEqual(result.crafts, { bulk: 1, small: 1 });
  assert.deepEqual(result.leaves, { ore: 125 });
});

test('route reevaluates diminishing returns and uses surplus without recharging', () => {
  const tracks = [
    { id: 'a', name: 'A', current: 0, cap: 2, cost: (a,b) => ({ bar: b-a }), gain: a => a === 0 ? 1 : 0.01 },
    { id: 'b', name: 'B', current: 0, cap: 1, cost: () => ({ gem: 1 }), gain: () => 0.9 },
  ];
  const result = recommendGrowth(tracks, catalog, { forgeLevel: 2, steps: 3 });
  assert.deepEqual(result.route.map(r => r.id), ['a', 'a', 'b']);
  assert.equal(result.route[1].quote.seconds, 0);
  assert.equal(result.totalSeconds, 50);
  assert.equal(tracks[0].current, 0);
});

test('milestone bundles compete against one-step upgrades; budget prevents overspending', () => {
  const tracks = [{ id: 'a', name: 'A', current: 0, cap: 3, milestones: [3], cost: (a,b) => ({ bar: b-a }), gain: (a,b) => b === 3 ? 2 : 0.01 }];
  const result = recommendGrowth(tracks, catalog, { forgeLevel: 2, maxSeconds: 20 });
  assert.equal(result.route.length, 1); assert.equal(result.route[0].to, 3);
  assert.equal(result.totalSeconds, 20);
  assert.equal(recommendGrowth(tracks, catalog, { forgeLevel: 2, maxSeconds: 0 }).route.length, 0);
});

test('shared-state gain callbacks see previously chosen upgrades', () => {
  const one = { materials: { x: { name: 'x' }, ore: { name: '원석' } }, recipes: [{ id: 'x', output: { key: 'x', count: 1 }, inputs: { ore: 1 }, seconds: 1, unlockLevel: 1 }] };
  const tracks = [
    { id: 'a', name: 'A', current: 0, cap: 1, cost: () => ({ x: 1 }), gain: () => 2 },
    { id: 'b', name: 'B', current: 0, cap: 1, cost: () => ({ x: 1 }), gain: (a,b,state) => state.a ? 0.01 : 1 },
    { id: 'c', name: 'C', current: 0, cap: 1, cost: () => ({ x: 1 }), gain: () => 0.5 },
  ];
  assert.deepEqual(recommendGrowth(tracks, one, { forgeLevel: 1, steps: 3 }).route.map(r => r.id), ['a','c','b']);
});

test('a failed later milestone does not mark a valid next-level track excluded', () => {
  const tracks = [{ id: 'a', name: 'A', current: 0, cap: 3, milestones: [3], cost: (a,b) => b === 3 ? { missing: 1 } : { bar: 1 }, gain: () => 1 }];
  const result = recommendGrowth(tracks, catalog, { forgeLevel: 2, steps: 1 });
  assert.equal(result.route.length, 1); assert.deepEqual(result.excluded, []);
});
