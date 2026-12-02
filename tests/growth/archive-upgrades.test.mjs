import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildArchiveTracks, CODEX_TRACK_ID, getArchivePreparationRecipes } from '../../calc/growth/archive-upgrades.js';
import { buildAdditionalTracks } from '../../calc/growth/additional-upgrades.js';
import { quoteGrowthGoal, quoteForge } from '../../calc/growth/forge-model.js';
const read = async name => JSON.parse(await readFile(new URL(`../../calc/growth/${name}-data.json`, import.meta.url), 'utf8'));
const [data, additional, forge] = await Promise.all(['archive', 'additional', 'forge'].map(read));
const snapshot = (count = 28) => ({ v: 1, r: { codex_level: { n: 1 }, rank_max: { n: 200 } }, g: {
  forbidden_books: Object.fromEntries(data.forbiddenBookIds.slice(0, count).map(id => [id, { d: true }])),
  book_levels: Object.fromEntries(data.libraries.map(row => [row.Id, { n: 100, c: 100 }])),
} });

test('codex costs use each current-level row, not target rows; power combines four populated matching libraries', () => {
  const track = buildArchiveTracks(snapshot(), data).tracks[0];
  assert.equal(track.id, CODEX_TRACK_ID); assert.equal(track.current, 1); assert.equal(track.cap, 7);
  assert.deepEqual(track.cost(1, 2), { '129:0': 5 });
  assert.deepEqual(track.cost(1, 4), { '129:0': 30 });
  assert.equal(track.gain(1, 2), 4 * Math.log10(4));
  assert.equal(track.gain(1, 4), 4 * Math.log10(64));
  assert.throws(() => track.cost(1, 8));
});

test('single weapon and inverse rank objectives count only their own library', () => {
  assert.equal(buildArchiveTracks(snapshot(), data, 'weapon').tracks[0].gain(1, 2), Math.log10(4));
  assert.equal(buildArchiveTracks(snapshot(), data, 'rank').tracks[0].gain(1, 2), Math.log10(4));
});

test('cap-only empty libraries are known empty, while malformed empty items remain unknown',()=>{
  const state=snapshot();for(const id of Object.keys(state.g.book_levels))state.g.book_levels[id]={c:100};
  const out=buildArchiveTracks(state,data,'weapon');assert.equal(out.excluded.length,0);assert.equal(out.tracks[0].gain(1,2),0);
  state.g.book_levels[25007]={};
  assert.ok(buildArchiveTracks(state,data,'weapon').excluded.some(row=>row.name==='코덱스 일부 서재 효과'));
});

test('book gate counts simulated new books but never double-counts already owned books', () => {
  const state = snapshot(4); const track = buildArchiveTracks(state, data).tracks[0];
  assert.equal(track.available(), true);
  assert.throws(() => track.gain(1, 3), /금서 8권/);
  const duplicates = Object.fromEntries(data.forbiddenBookIds.slice(0,4).map(id => [`forbidden:${id}`, 1]));
  assert.throws(() => track.gain(1, 3, duplicates), /현재 경로 보유 4권/);
  const purchases = Object.fromEntries(data.forbiddenBookIds.slice(4,8).map(id => [`forbidden:${id}`, 1]));
  assert.equal(track.gain(1, 3, purchases), 4 * Math.log10(16));
  assert.equal(typeof buildArchiveTracks(snapshot(3), data).tracks[0].available(), 'string');
});

test('missing counts do not become occupied libraries and simulated filled libraries are reevaluated', () => {
  const state = snapshot(); delete state.g.book_levels[25007];
  const built = buildArchiveTracks(state, data); const track = built.tracks[0];
  assert.ok(built.excluded.some(row => row.reason.includes('1개')));
  assert.equal(track.gain(1, 2), 3 * Math.log10(4));
  assert.equal(track.gain(1, 2, { 'library-fill:25007': 1 }), 4 * Math.log10(4));
  for (const item of Object.values(state.g.book_levels)) item.n = 0;
  assert.equal(buildArchiveTracks(state, data).tracks[0].gain(1, 2), 0);
});

test('unknown codex or owned-book group is not assumed available; complete codex is not sold again', () => {
  const state = snapshot(); delete state.r.codex_level.n;
  assert.equal(buildArchiveTracks(state, data).tracks.length, 0);
  state.r.codex_level.n = 7;
  assert.equal(buildArchiveTracks(state, data).tracks.length, 0);
  delete state.g.forbidden_books;
  assert.equal(buildArchiveTracks(state, data).blockedTargets[0].status, 'unknown');
});

test('codex unlocks larger library capacity inside a fully paid forbidden-book prerequisite path', () => {
  const state = snapshot(4);
  for (const item of Object.values(state.g.book_levels)) Object.assign(item, { n: 1000, c: 1000 });
  const target = { ...additional.forbiddenBooks.find(row => row.Id === 26014), NeedLibrary: 3001 };
  const codex = buildArchiveTracks(state, data, 'weapon').tracks[0];
  const bookTracks = buildAdditionalTracks(state, { ...additional, forbiddenBooks: [target] }, 'weapon', { codexTrack: codex }).tracks;
  const tracks = [codex, ...bookTracks]; const levels = Object.fromEntries(tracks.map(row => [row.id, row.current]));
  const quote = quoteGrowthGoal(tracks, { ...forge, materials: { ...forge.materials, ...additional.materials } }, { id: 'forbidden:26014', to: 1, levels, forgeLevel: 25 });
  assert.equal(quote.ok, true, quote.reason);
  assert.deepEqual(quote.actions.map(row => row.id), [CODEX_TRACK_ID, 'library-fill:25007', 'forbidden:26014']);
  assert.equal(quote.quote.requirements['129:0'], 5);
  assert.equal(quote.quote.requirements['114:0'], 1);
  assert.equal(quote.quote.requirements['32:0'], 111);
  assert.ok(Math.abs(quote.logGain - Math.log10(4 * 125)) < 1e-12);
  assert.equal(quote.levels[CODEX_TRACK_ID], 2);
  assert.equal(state.r.codex_level.n, 1);
});

test('book preparation charges scroll chains while preserving separate librarian production time', () => {
  const recipes = getArchivePreparationRecipes(data);
  assert.equal(recipes.length, 2);
  const normal = recipes.find(row => row.id === 'archive-book-normal');
  const golden = recipes.find(row => row.id === 'archive-book-golden');
  assert.deepEqual(normal.inputs, { '31:0': 1, '109:0': 250 });
  assert.deepEqual(golden.inputs, { '31:1': 1, '109:0': 3750 });
  assert.equal(golden.output.count, 25); assert.equal(golden.productionSeconds, 15000);
  assert.equal(normal.productionSeconds, 600); assert.equal(normal.queueCapacity, 250);
  assert.equal(normal.seconds, 0); assert.equal(normal.kind, 'preparation');
  const catalog = { ...forge, materials: { ...forge.materials, ...additional.materials }, recipes: [...forge.recipes, ...recipes] };
  const quote = quoteForge({ '32:0': 26 }, catalog, { forgeLevel: 25 });
  assert.equal(quote.ok, true, quote.reason);
  assert.ok(quote.seconds > 0); assert.equal(quote.requirements['32:0'], 26);
  assert.equal(quote.leaves['32:0'], undefined);
  assert.ok(quote.leaves['109:0'] > 0);
  assert.ok(quote.crafts['archive-book-normal'] || quote.crafts['archive-book-golden']);
  const produced = recipes.reduce((sum, row) => sum + (quote.crafts[row.id] || 0) * row.output.count, 0);
  assert.equal(produced - 26, quote.stock['32:0']);
  assert.equal(recipes.reduce((sum, row) => sum + (quote.crafts[row.id] || 0) * row.productionSeconds, 0), produced * 600);
  assert.equal(quote.productionSeconds, produced * 600);
});
