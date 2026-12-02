import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { quoteForge } from '../../calc/growth/forge-model.js';

const catalog = JSON.parse(await readFile(new URL('../../calc/growth/forge-data.json', import.meta.url), 'utf8'));

test('automatic clock and blessing costs use ether and spell books even with booster stock', () => {
  for (const [key, count, ether, recipeId] of [['20:0', 3, 100, 251], ['16:0', 1, 250, 230]]) {
    const quote = quoteForge({ [key]: count }, catalog, { forgeLevel: 3, stock: { '10:0': 1e9 } });
    assert.equal(quote.ok, true);
    assert.deepEqual(quote.leaves, { '107:0': ether, '14:0': 3000 });
    assert.equal(quote.crafts[recipeId], 1);
    assert.equal(quote.stock['10:0'], 1e9);
    assert.ok(quote.seconds > catalog.recipes.find(row => row.id === recipeId).seconds);
  }
});

test('indirect forge chains never charge booster points or select booster recipes', () => {
  const boosterRecipes = catalog.recipes.filter(row => row.inputs['10:0'] > 0).map(row => String(row.id));
  for (const key of ['20:1', '17:0', '21:1', '31:1', '114:0', '129:0', '23:0', '30:0', '133:0']) {
    const quote = quoteForge({ [key]: 1 }, catalog, { forgeLevel: 25 });
    assert.equal(quote.ok, true, key);
    assert.equal(quote.leaves['10:0'], undefined, key);
    assert.ok(quote.leaves['107:0'] > 0, key);
    assert.ok(quote.leaves['14:0'] > 0, key);
    assert.ok(boosterRecipes.every(id => !quote.crafts[id]), key);
  }
});

test('current APK forge rows preserve batch output and all input resources', () => {
  const blessing = catalog.recipes.find(row => row.id === 234);
  assert.deepEqual(blessing.output, { key: '16:0', count: 15 });
  assert.deepEqual(blessing.inputs, { '107:0': 3750, '103:0': 2250 });
  assert.equal(blessing.seconds, 172800);
  assert.equal(blessing.unlockLevel, 18);
  const books = catalog.recipes.find(row => row.id === 202);
  assert.deepEqual(books.output, { key: '103:0', count: 250 });
  assert.deepEqual(books.inputs, { '14:0': 5000 });
  assert.equal(books.seconds, 162000);
});

test('inactive legacy IDs and unsupported random or unique production never become deterministic options', () => {
  assert.equal(catalog.recipes.length, 54);
  assert.ok(catalog.recipes.every(row => row.id >= 200));
  assert.equal(catalog.recipes.find(row => row.id === 203).deterministic, false);
  assert.equal(catalog.recipes.find(row => row.id === 210).deterministic, false);
  assert.ok(catalog.recipes.filter(row => row.unique || row.output.key.startsWith('401:')).every(row => row.deterministic === false));
  for (const row of catalog.recipes) {
    assert.ok(Number.isFinite(row.seconds) && row.seconds > 0);
    assert.ok(Number.isInteger(row.output.count) && row.output.count > 0);
    for (const [key, count] of Object.entries(row.inputs)) {
      assert.ok(catalog.materials[key]);
      assert.ok(Number.isFinite(count) && count > 0);
    }
  }
});
