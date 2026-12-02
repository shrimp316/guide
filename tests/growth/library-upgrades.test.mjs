import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { libraryFillGain } from '../../calc/growth/library-upgrades.js';
import { cosmicLibraryGain, buildDirectTracks } from '../../calc/growth/direct-upgrades.js';
import { buildAdditionalTracks } from '../../calc/growth/additional-upgrades.js';
import { buildGrowthCatalog } from '../../calc/growth/growth-catalog.js';
import { getArchivePreparationRecipes } from '../../calc/growth/archive-upgrades.js';
import { quoteGrowthGoal } from '../../calc/growth/forge-model.js';

const names = { forge: 'forge', upgrades: 'upgrade', additional: 'additional', archive: 'archive', direct: 'direct', training: 'training' };
const sources = Object.fromEntries(await Promise.all(Object.entries(names).map(async ([key, name]) => [key, JSON.parse(await readFile(new URL(`../../calc/growth/${name}-data.json`, import.meta.url), 'utf8'))])));
const library = id => sources.additional.libraries.find(row => row.Id === id);
const advanced = id => sources.direct.cosmicLab.find(row => row.Target === id && row.Id > 300);
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-11, `${actual} != ${expected}`);
const snapshot = () => ({ v: 1, x: ['time_bureau'], r: { rank_max: { n: 200 }, codex_level: { n: 1 }, forge_level: { n: 25 } }, g: {
  forbidden_books: Object.fromEntries(sources.archive.forbiddenBookIds.map(id => [id, { d: true }])),
  book_levels: Object.fromEntries(sources.additional.libraries.map(row => [row.Id, { n: 100, c: 100 }])),
  cosmic_lab_levels: Object.fromEntries(sources.direct.cosmicLab.map(row => [row.Id, { n: 0, c: row.UpgradeLevel }])),
} });
const build = (state, objective = 'weapon') => buildAdditionalTracks(state, sources.additional, objective, { directData: sources.direct });
const catalog = { ...sources.forge, materials: Object.assign({}, ...Object.values(sources).map(source => source.materials || {})), recipes: [...sources.forge.recipes, ...getArchivePreparationRecipes(sources.archive)] };

test('nonempty library increments follow the verified exponential factor, including inverse bonuses', () => {
  close(libraryFillGain(library(25007), advanced(25007), 2, 100, 125), 25 * Math.log10(1.022));
  close(libraryFillGain(library(25003), advanced(25003), 0, 100, 125), -25 * Math.log10(0.95));
  close(libraryFillGain(library(25007), advanced(25007), 2, 100, 110) + libraryFillGain(library(25007), advanced(25007), 2, 110, 125), libraryFillGain(library(25007), advanced(25007), 2, 100, 125));
  assert.throws(() => libraryFillGain(library(25007), advanced(25007), 0, 0, 1));
  assert.throws(() => libraryFillGain(library(25007), advanced(25007), 21, 100, 101));
});

test('filling then advanced research equals advanced research then filling; simulated levels are used', () => {
  const state = snapshot();
  const fill = build(state).tracks.find(row => row.id === 'library-fill:25007');
  const research = buildDirectTracks(state, sources.direct, 'weapon').tracks.find(row => row.id === 'cosmic-library:307');
  const firstFill = fill.gain(100, 140) + research.gain(0, 2, { 'library-fill:25007': 140 });
  const firstResearch = research.gain(0, 2, { 'library-fill:25007': 100 }) + fill.gain(100, 140, { 'cosmic-library:307': 2 });
  close(firstFill, firstResearch);
  close(firstFill, 140 * Math.log10(1.022) - 100 * Math.log10(1.02));
  close(cosmicLibraryGain(advanced(25007), library(25007), 0, 2, 140), research.gain(0, 2, { 'library-fill:25007': 140 }));
  assert.throws(() => fill.gain(100, 101, { 'cosmic-library:307': -1 }));
});

test('standalone libraries remain candidates when every forbidden book is owned, with no duplicate IDs', () => {
  const state = snapshot();
  const original = structuredClone(state);
  const built = build(state);
  const fill = built.tracks.find(row => row.id === 'library-fill:25007');
  assert.ok(fill && !fill.prerequisiteOnly);
  assert.equal(built.tracks.filter(row => row.id.startsWith('forbidden:')).length, 0);
  assert.equal(new Set(built.tracks.map(row => row.id)).size, built.tracks.length);
  assert.deepEqual(fill.cost(100, 110), { '32:0': 10, '114:0': 1 });
  assert.deepEqual(fill.cost(110, 125), { '32:0': 15 });
  assert.deepEqual(state, original);
  const levels = Object.fromEntries(built.tracks.map(row => [row.id, row.current]));
  const quote = quoteGrowthGoal(built.tracks, catalog, { id: fill.id, to: 101, levels, forgeLevel: 25 });
  assert.equal(quote.ok, true, quote.reason);
  assert.ok(quote.quote.seconds > 0);
  close(quote.logGain, Math.log10(1.02));
});

test('wrong or absent advanced Level records are excluded, while explicit cap-only zero is supported', () => {
  const invalid = [undefined, {}, { n: -1, c: 20 }, { n: 21, c: 20 }, { n: null, c: 20 }, { n: '0', c: 20 }, { n: 0, c: 100 }, { n: 0, c: 20, d: true }, []];
  for (const value of invalid) {
    const state = snapshot(); state.g.cosmic_lab_levels[307] = value;
    const built = build(state);
    assert.ok(!built.tracks.some(row => row.id === 'library-fill:25007' && !row.prerequisiteOnly));
    assert.ok(built.excluded.some(row => row.name.includes('학문 : 무기') && row.reason.includes('현재 레벨')));
  }
  const state = snapshot(); state.g.cosmic_lab_levels[307] = { c: 20 };
  assert.ok(build(state).tracks.some(row => row.id === 'library-fill:25007' && !row.prerequisiteOnly));
});

test('explicit current research without redundant cap supports both library and research candidates',()=>{
  const state=snapshot();state.g.cosmic_lab_levels[307]={n:2};
  const fill=build(state).tracks.find(row=>row.id==='library-fill:25007'&&!row.prerequisiteOnly);
  const research=buildDirectTracks(state,sources.direct,'weapon').tracks.find(row=>row.id==='cosmic-library:307');
  assert.ok(fill);assert.ok(research);assert.equal(research.current,2);
  close(fill.gain(100,110),libraryFillGain(library(25007),advanced(25007),2,100,110));
});

test('empty libraries retain only prerequisite costs and never acquire an invented first-book gain', () => {
  const state = snapshot(); state.g.forbidden_books = {};
  state.g.book_levels[25007] = { n: 0, c: 100 };
  const built = build(state);
  const fill = built.tracks.find(row => row.id === 'library-fill:25007');
  assert.ok(fill?.prerequisiteOnly);
  assert.equal(fill.gain(0, 100), 0);
  assert.ok(built.excluded.some(row => row.name === fill.name && row.reason.includes('첫 권')));
  assert.deepEqual(fill.cost(0, 100), { '32:0': 100 });
});

test('incompatible effect direction, missing rank and unverified advanced formula cannot be promoted', () => {
  const state = snapshot();
  const wrong = structuredClone(sources.additional);
  wrong.libraries.find(row => row.Id === 25007).ValueTypeList = [4];
  assert.ok(!buildAdditionalTracks(state, wrong, 'weapon', { directData: sources.direct }).tracks.some(row => row.id === 'library-fill:25007' && !row.prerequisiteOnly));
  delete state.r.rank_max.n;
  assert.equal(build(state).tracks.length, 0);
  const direct = structuredClone(sources.direct); direct.cosmicLab.find(row => row.Id === 307).ValueUpType = 3;
  assert.ok(!buildAdditionalTracks(snapshot(), sources.additional, 'weapon', { directData: direct }).tracks.some(row => row.id === 'library-fill:25007' && !row.prerequisiteOnly));
});

test('capacity expansion includes the codex prerequisite and each cost/effect once', () => {
  const state = snapshot();
  for (const item of Object.values(state.g.book_levels)) Object.assign(item, { n: 1000, c: 1000 });
  const built = buildGrowthCatalog(state, sources, 'weapon');
  const levels = Object.fromEntries(built.tracks.map(row => [row.id, row.current]));
  const quote = quoteGrowthGoal(built.tracks, catalog, { id: 'library-fill:25007', to: 1001, levels, forgeLevel: 25 });
  assert.equal(quote.ok, true, quote.reason);
  assert.deepEqual(quote.actions.map(row => row.id), ['archive:codex', 'library-fill:25007']);
  assert.deepEqual(quote.quote.requirements, { '129:0': 5, '32:0': 1, '114:0': 1 });
  close(quote.logGain, Math.log10(4) + Math.log10(1.02));
  assert.equal(quote.levels['archive:codex'], 2);
  assert.equal(state.r.codex_level.n, 1);
});

test('forbidden-book prerequisites count the verified fill effect once without changing the fixed book bonus', () => {
  const state = snapshot(); state.g.forbidden_books = {};
  const built = build(state);
  const levels = Object.fromEntries(built.tracks.map(row => [row.id, row.current]));
  const quote = quoteGrowthGoal(built.tracks, catalog, { id: 'forbidden:26014', to: 1, levels, forgeLevel: 25 });
  assert.equal(quote.ok, true, quote.reason);
  assert.equal(quote.actions.filter(row => row.id === 'library-fill:25007').length, 1);
  close(quote.logGain, 100 * Math.log10(1.02) + Math.log10(125));
  assert.equal(quote.quote.requirements['32:0'], 210);
});
