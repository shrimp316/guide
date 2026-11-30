import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildGrowthTracks } from '../../calc/growth/growth-upgrades.js';
import { buildAdditionalTracks } from '../../calc/growth/additional-upgrades.js';
import { recommendGrowth } from '../../calc/growth/forge-model.js';

const read = async name => JSON.parse(await readFile(new URL(`../../calc/growth/${name}-data.json`, import.meta.url), 'utf8'));
const [forge, beasts, books] = await Promise.all(['forge','upgrade','additional'].map(read));
const catalog = { ...forge, materials: { ...forge.materials, ...books.materials } };

test('combined synthetic account compares one-time books with stage upgrades and preserves full leaf costs', () => {
  // Synthetic state, no private community snapshot stored in this repository.
  const snapshot = { v: 1, r: { rank_max: { n: 200 }, forge_level: { n: 25 } }, g: {
    beast_list: { 9100: { n: 5, a: 5, b: 1 } }, forbidden_books: {},
    book_levels: Object.fromEntries(books.libraries.map(row => [row.Id, { n: 1000 }])),
  } };
  const tracks = [...buildGrowthTracks(snapshot, beasts, 'weapon').tracks, ...buildAdditionalTracks(snapshot, books, 'weapon').tracks];
  const result = recommendGrowth(tracks, catalog, { forgeLevel: 25, steps: 20 });
  assert.ok(result.route.some(row => row.family === '금서'));
  assert.ok(result.route.some(row => row.family === '신수 폭주'));
  const ids = result.route.filter(row => row.family === '금서').map(row => row.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(result.leaves['32:0'] > 0); assert.ok(result.leaves['107:0'] > 1e30);
  assert.ok(Number.isFinite(result.totalSeconds) && result.totalSeconds > 0);
  assert.ok(result.route.every(row => row.to > row.from && row.quote.ok));
  assert.ok(!result.excluded.some(row => row.name === '파멸자 폭주'));
  assert.equal(snapshot.g.beast_list[9100].b, 1);
});

test('a finished track is not marked as blocked by its next-stage prerequisite', () => {
  const track = { id: 'done', name: '완료', current: 1, cap: 1, available: () => '선행 강화 필요', cost: () => ({}), gain: () => 1 };
  assert.deepEqual(recommendGrowth([track], catalog, { forgeLevel: 25 }).excluded, []);
});
