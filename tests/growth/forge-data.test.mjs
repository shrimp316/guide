import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const catalog = JSON.parse(await readFile(new URL('../../calc/growth/forge-data.json', import.meta.url), 'utf8'));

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
