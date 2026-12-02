import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildAdditionalTracks } from '../../calc/growth/additional-upgrades.js';
import { quoteGrowthGoal } from '../../calc/growth/forge-model.js';
const data = JSON.parse(await readFile(new URL('../../calc/growth/additional-data.json', import.meta.url), 'utf8'));
const snapshot = () => ({ v: 1, r: { rank_max: { n: 200 } }, g: { forbidden_books: {}, book_levels: Object.fromEntries(data.libraries.map(row => [row.Id, { n: 1000 }])) } });

test('fixed book effect counts only the selected objective and charges golden scrolls and books', () => {
  const state = snapshot();
  const weapon = buildAdditionalTracks(state, data, 'weapon').tracks.find(row => row.id === 'forbidden:26014');
  const brick = buildAdditionalTracks(state, data, 'brick').tracks.find(row => row.id === 'forbidden:26014');
  assert.ok(weapon && brick);
  assert.deepEqual(weapon.cost(0, 1), { '32:0': 110, '31:1': 7 });
  assert.equal(weapon.gain(0, 1), Math.log10(125));
  assert.equal(brick.gain(0, 1), 2);
  assert.throws(() => weapon.cost(1, 2));
});

test('owned books cannot be bought again and missing group is not treated as unowned', () => {
  const state = snapshot(); state.g.forbidden_books['26014'] = { d: true };
  assert.ok(!buildAdditionalTracks(state, data, 'weapon').tracks.some(row => row.id === 'forbidden:26014'));
  delete state.g.forbidden_books;
  assert.equal(buildAdditionalTracks(state, data, 'weapon').tracks.length, 0);
});

test('filled-book prerequisites use their sum; missing counts and insufficient rank are blocked', () => {
  const row = data.forbiddenBooks.find(row => row.Id === 26014);
  const state = snapshot();
  for (const id of row.requiredLibraryIds) state.g.book_levels[id].n = 100;
  assert.ok(!buildAdditionalTracks(state, data, 'weapon').tracks.some(track => track.id === 'forbidden:26014'));
  state.g.book_levels[row.requiredLibraryIds[0]].n = 200;
  assert.ok(buildAdditionalTracks(state, data, 'weapon').tracks.some(track => track.id === 'forbidden:26014'));
  delete state.g.book_levels[row.requiredLibraryIds[0]].n;
  assert.ok(!buildAdditionalTracks(state, data, 'weapon').tracks.some(track => track.id === 'forbidden:26014'));
  const lowRank = snapshot(); lowRank.r.rank_max.n = row.requiredRank - 1;
  assert.ok(!buildAdditionalTracks(lowRank, data, 'weapon').tracks.some(track => track.id === 'forbidden:26014'));
  assert.equal(buildAdditionalTracks(lowRank, data, 'weapon').blockedTargets.find(track => track.id === 'forbidden:26014').status, 'locked');
});

const lockedSnapshot = () => {
  const state = snapshot(); state.r.codex_level = { n: 1 };
  for (const item of Object.values(state.g.book_levels)) Object.assign(item, { n: 100, c: 100 });
  return state;
};

test('cap-only empty libraries feed prerequisite counts and retain sequential fill progress',()=>{
  const state=lockedSnapshot(),row=data.forbiddenBooks.find(row=>row.Id===26014);
  for(const id of row.requiredLibraryIds)state.g.book_levels[id]={c:1000};
  const original=structuredClone(state),out=buildAdditionalTracks(state,data,'weapon'),book=out.tracks.find(track=>track.id==='forbidden:26014');assert.ok(book);
  const levels=Object.fromEntries(out.tracks.map(track=>[track.id,track.current]));
  for(const id of row.requiredLibraryIds)assert.equal(levels[`library-fill:${id}`],0);
  const needs=book.prerequisites(1,levels);assert.equal(needs.reduce((sum,step)=>sum+step.to,0),row.NeedLibrary);
  for(const step of needs)levels[step.id]=step.to;
  assert.equal(book.available(levels),true);assert.deepEqual(book.prerequisites(1,levels),[]);assert.deepEqual(state,original);
  state.g.book_levels[row.requiredLibraryIds[0]]={};
  assert.ok(!buildAdditionalTracks(state,data,'weapon').tracks.some(track=>track.id==='forbidden:26014'));
});

test('locked book path pays ordinary books and exact prism capacity expansions before the reward', () => {
  const result = buildAdditionalTracks(lockedSnapshot(), data, 'weapon');
  const book = result.tracks.find(row => row.id === 'forbidden:26014');
  const levels = Object.fromEntries(result.tracks.map(row => [row.id, row.current]));
  assert.equal(typeof book.available(levels), 'string');
  const needs = book.prerequisites(1, levels);
  assert.deepEqual(needs, [{ id: 'library-fill:25007', to: 200 }]);
  const fill = result.tracks.find(row => row.id === needs[0].id);
  assert.equal(fill.prerequisiteOnly, true);
  assert.equal(fill.gain(100, 200), 0);
  assert.deepEqual(fill.cost(100, 200), { '32:0': 100, '114:0': 4 });
  assert.ok(fill.unlocks(100, 200, levels).some(label => label.includes('금서의 서재 조건 충족')));
  levels[fill.id] = 200;
  assert.equal(book.available(levels), true);
  assert.deepEqual(book.prerequisites(1, levels), []);
  assert.deepEqual(book.cost(0, 1), { '32:0': 110, '31:1': 7 });
  assert.match(fill.note, /서재 자체 보너스/);
});

test('paid capacity and simulated library counts are reused without charging another stone', () => {
  const result = buildAdditionalTracks(lockedSnapshot(), data, 'weapon');
  const fill = result.tracks.find(row => row.id === 'library-fill:25007');
  assert.deepEqual(fill.cost(100, 110), { '32:0': 10, '114:0': 1 });
  assert.deepEqual(fill.cost(110, 125), { '32:0': 15 });
  assert.deepEqual(fill.cost(125, 126), { '32:0': 1, '114:0': 1 });
  const book = result.tracks.find(row => row.id === 'forbidden:26014');
  const levels = Object.fromEntries(result.tracks.map(row => [row.id, row.current]));
  levels[fill.id] = 180;
  const needs = book.prerequisites(1, levels);
  assert.deepEqual(needs, [{ id: fill.id, to: 200 }]);
  assert.deepEqual(fill.cost(180, 200), { '32:0': 20 });
});

test('existing free space is used before expanding another library', () => {
  const state = lockedSnapshot(); state.g.book_levels['25013'].c = 200;
  const result = buildAdditionalTracks(state, data, 'weapon');
  const book = result.tracks.find(row => row.id === 'forbidden:26014');
  const needs = book.prerequisites(1, {});
  assert.deepEqual(needs, [{ id: 'library-fill:25013', to: 200 }]);
  assert.deepEqual(result.tracks.find(row => row.id === needs[0].id).cost(100, 200), { '32:0': 100 });
});

test('codex extends the native capacity cap; missing codex permits only already purchased slots', () => {
  const state = lockedSnapshot(); state.r.codex_level.n = 3;
  const row = data.forbiddenBooks.find(row => row.Id === 26014);
  const expanded = { ...data, forbiddenBooks: [{ ...row, NeedLibrary: 3100 }] };
  let result = buildAdditionalTracks(state, expanded, 'weapon');
  const book = result.tracks.find(track => track.id === 'forbidden:26014');
  assert.ok(book);
  assert.equal(result.tracks.find(track => track.id === 'library-fill:25007').cap, 1050);
  assert.equal(book.prerequisites(1, {}).reduce((sum, need) => sum + need.to - 100, 0), 2800);
  result = buildAdditionalTracks(state, { ...data, forbiddenBooks: [{ ...row, NeedLibrary: 3151 }] }, 'weapon');
  assert.equal(result.blockedTargets[0].status, 'locked');
  delete state.r.codex_level;
  result = buildAdditionalTracks(state, data, 'weapon');
  assert.equal(result.blockedTargets.find(track => track.id === 'forbidden:26014').status, 'unknown');
  state.g.book_levels['25013'].c = 200;
  result = buildAdditionalTracks(state, data, 'weapon');
  assert.ok(result.tracks.find(track => track.id === 'forbidden:26014'));
});

test('planner quotes library preparation and the book together and preserves its fixed reward', async () => {
  const catalog = JSON.parse(await readFile(new URL('../../calc/growth/forge-data.json', import.meta.url), 'utf8'));
  catalog.materials = { ...catalog.materials, ...data.materials };
  const { tracks } = buildAdditionalTracks(lockedSnapshot(), data, 'weapon');
  const levels = Object.fromEntries(tracks.map(track => [track.id, track.current]));
  const plan = quoteGrowthGoal(tracks, catalog, { id: 'forbidden:26014', to: 1, levels, forgeLevel: 100 });
  assert.equal(plan.ok, true, plan.reason);
  assert.deepEqual(plan.actions.map(action => action.id), ['library-fill:25007', 'forbidden:26014']);
  assert.deepEqual(plan.quote.requirements, { '32:0': 210, '114:0': 4, '31:1': 7 });
  assert.equal(plan.quote.leaves['32:0'], 210);
  assert.ok(plan.quote.seconds > 0);
  assert.equal(plan.logGain, Math.log10(125));
  assert.equal(plan.hasPrerequisites, true);
  assert.equal(plan.kind, 'unlock');
  assert.equal(plan.levels['library-fill:25007'], 200);
  assert.equal(levels['library-fill:25007'], 100);
});

test('codex capacity is bought before filling and its prerequisite cost is charged once', async () => {
  const state = lockedSnapshot(); state.r.codex_level.n = 1;
  const row = data.forbiddenBooks.find(row => row.Id === 26014);
  const source = { ...data, forbiddenBooks: [{ ...row, NeedLibrary: 3025 }] };
  const codexTrack = {id:'archive:codex',name:'코덱스',current:1,cap:7,gain:()=>0,cost:(from,to)=>({'114:0':5*(to-from)})};
  const built = buildAdditionalTracks(state,source,'weapon',{codexTrack});
  const tracks = [...built.tracks,codexTrack];
  const catalog = JSON.parse(await readFile(new URL('../../calc/growth/forge-data.json',import.meta.url),'utf8'));
  catalog.materials = {...catalog.materials,...data.materials};
  const levels = Object.fromEntries(tracks.map(track=>[track.id,track.current]));
  const result=quoteGrowthGoal(tracks,catalog,{id:'forbidden:26014',to:1,levels,forgeLevel:100});
  assert.equal(result.ok,true,result.reason);
  assert.equal(result.levels['archive:codex'],2);
  assert.equal(result.actions.filter(action=>action.id==='archive:codex').length,1);
  const expanded = result.actions.findIndex(action=>action.id.startsWith('library-fill:') && action.to>1000);
  assert.ok(result.actions.findIndex(action=>action.id==='archive:codex')<expanded);
  assert.equal(result.quote.requirements['114:0'],114);
  assert.equal(quoteGrowthGoal(tracks.map(track=>track.id==='archive:codex'?{...track,available:()=> '금서 부족'}:track),catalog,{id:'forbidden:26014',to:1,levels,forgeLevel:100}).ok,false);
});
