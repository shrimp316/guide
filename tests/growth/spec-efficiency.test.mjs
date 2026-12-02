import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildSpecEfficiency, compareSpecEfficiency, nextUpgradeCost, mergeRequirements, snapshotEquipmentSlots } from '../../calc/growth/spec-efficiency.js';
import { buildExistingEfficiency } from '../../calc/growth/spec-existing.js';
import { getArchivePreparationRecipes } from '../../calc/growth/archive-upgrades.js';

const data = JSON.parse(await readFile(new URL('../../calc/growth/spec-efficiency-data.json', import.meta.url), 'utf8'));
const snapshot = () => ({ v: 1, g: {}, r: {}, c: {} });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);
function evaluate(id, input = {}, objective = 'power', state = snapshot()) {
  const result = buildSpecEfficiency(state, { ...data, actions: data.actions.filter(a => a.id === id) }, { objective, inputs: { [id]: input } });
  return { ...result, candidate: result.candidates[0] };
}

test('exact APK master covers new formula families and corrects older parsed vector corruption', async () => {
  assert.equal(data.actions.length, 293);
  assert.equal(data.actions.filter(a => a.kind === 'epic').length, 99);
  assert.equal(data.actions.filter(a => a.kind === 'merge').length, 24);
  assert.deepEqual(data.actions.find(a => a.id === 'epic:4042').row.TypeList, [60]);
  assert.deepEqual(data.actions.find(a => a.id === 'epic:4063').row.TypeList, [320]);
  assert.equal(data.actions.find(a => a.id === 'epic:4004').row.CostUp, 0);
  const registry = JSON.parse(await readFile(new URL('../../calc/growth/content-registry.json', import.meta.url), 'utf8'));
  for (const action of data.actions) assert.ok(registry.contents.some(row => row.id === action.contentId && row.calculation === 'conditional'), action.id);
});

test('epic uses gem spender rather than default CostType 0; capped omitted n is real zero, absent is unknown', () => {
  const state = snapshot(); state.g.epic_levels = { 4004: { c: 100 } };
  const before = structuredClone(state);
  const result = evaluate('epic:4004', {}, 'power', state);
  assert.deepEqual(result.candidate.costs.map(c => [c.resource, c.amount]), [['1:0', '80']]);
  close(10 ** result.candidate.gainLog10, 1.05);
  assert.equal(result.candidate.from, 0);
  assert.deepEqual(state, before);
  assert.equal(evaluate('epic:4004').candidates.length, 0);
  state.g.epic_levels[4004] = { n: 1, c: 99 };
  assert.equal(evaluate('epic:4004', {}, 'power', state).candidates.length, 0);
  state.g.epic_levels[4004] = { n: 100, c: 100 };
  assert.equal(evaluate('epic:4004', {}, 'power', state).completed.length, 1);
});

test('locked epic needs explicit prerequisite confirmation and inverse reductions compare correctly', () => {
  assert.equal(evaluate('epic:4005', { level: 0 }).candidates.length, 0);
  assert.equal(evaluate('epic:4005', { level: 0, prerequisiteComplete: false }).candidates.length, 0);
  assert.ok(evaluate('epic:4005', { level: 0, prerequisiteComplete: true }).candidate);
  const result = evaluate('epic:4026', { level: 50 }, 'rank');
  close(10 ** result.candidate.gainLog10, 50 / 49);
});

test('native common cost truncates the complete quote below 1000, epic uses ties-to-even', () => {
  const row = data.actions.find(a => a.id === 'common:19053').row;
  close(10 ** nextUpgradeCost(row, 3), 1); // 1.25^3 = 1.953125 -> 1
  close(10 ** nextUpgradeCost(row, 4), 2);
  close(10 ** nextUpgradeCost({ Cost: '5', CostUp: 0.5, CostUpType: 3 }, 1, 'epic'), 2);
  close(10 ** nextUpgradeCost({ Cost: '7', CostUp: 0.5, CostUpType: 3 }, 1, 'epic'), 4);
  assert.equal(nextUpgradeCost({ Cost: '1e500', CostUp: 10, CostUpType: 3 }, 10), 510);
});

test('additive epic applies downstream multipliers; unknown stacking never defaults to 1', () => {
  const incomplete = evaluate('epic:4002', { level: 1, 'currentStat:10': 2.02 }, 'stat:10');
  assert.equal(incomplete.candidates.length, 0);
  const result = evaluate('epic:4002', { level: 1, 'currentStat:10': 2.02, 'incrementMultiplier:10': 1.01 }, 'stat:10');
  close(10 ** result.candidate.gainLog10, 2.2725 / 2.02);
  assert.ok(result.candidate.stateProvenance.some(v => v.field === 'incrementMultiplier:10'));
});

test('Type70 respects downstream additive alloy research rather than using the layer ratio', () => {
  assert.equal(evaluate('epic:4022', { level: 2 }).candidates.length, 0);
  // Base10 * epic1.10 + additive5 = 16; next epic1.15 yields16.5.
  const result = evaluate('epic:4022', { level: 2, 'affectedShare:70': 11 / 16 });
  close(10 ** result.candidate.gainLog10, 16.5 / 16);
});

test('epic weapon compares global 0.5% only, independent from personal 10% per level', () => {
  const action = data.actions.find(a => a.kind === 'epicWeapon');
  const result = evaluate(action.id, { level: 30 });
  close(10 ** result.candidate.gainLog10, 1.005);
  assert.equal(Number(result.candidate.costs[0].amount), Number(action.row.EpicUpgradeCost));
  assert.match(result.candidate.note, /개별/);
});

test('doomfire and Lagrange investments have distinct resources and yield conditions', () => {
  const doom = evaluate('common:19054', { level: 4 }, 'ash').candidate;
  close(10 ** doom.gainLog10, 1.05);
  close(Number(doom.costs[0].amount), 1000000 * 1.25 ** 4);
  assert.equal(doom.costs[0].resource, '107:0');
  const lagrange = evaluate('common:19071', { level: 1, 'currentStat:363': 10, 'incrementMultiplier:363': 1 }, 'stat:363').candidate;
  close(10 ** lagrange.gainLog10, 1.1);
  assert.equal(lagrange.costs[0].amount, '750000');
  assert.equal(lagrange.scope, 'production');
});

test('ash uses actual equipped grade sum and current target multiplier, never an assumed final 10%', () => {
  const input = { level: 10, cap: 50, equippedGrades: '1:2', targetMultiplier: 2 };
  const ash = evaluate('ash:15004', input).candidate;
  // 2 common reactors *15 raw*current2 => +60%; next enhancer2.1=>+63%.
  close(10 ** ash.gainLog10, 1.63 / 1.6);
  assert.equal(Number(ash.costs[0].amount), 400 * 2 ** 10);
  assert.equal(evaluate('ash:15004', { ...input, equippedGrades: '0' }).candidates.length, 0);
  assert.equal(evaluate('ash:15004', { ...input, equippedGrades: '1:10' }).candidates.length, 0);
  assert.equal(evaluate('ash:15004', { level: 10, cap: 50, equippedGrades: '1:2' }).candidates.length, 0);
});

test('artifact merge pays unequipped copies and exact grade-specific extras, with replacement effects', () => {
  const action = data.actions.find(a => a.id === 'merge:15004');
  const costs = Object.fromEntries(mergeRequirements(action, 11).map(c => [c.resource, Number(c.amount)]));
  assert.deepEqual(costs, { 'artifact:15004:11': 1, '114:0': 10, '116:0': 1 });
  const result = evaluate(action.id, { sourceGrade: 1, available: true, equippedGrades: '1:1', replacementGrade: 1, targetMultiplier: 1 }).candidate;
  close(10 ** result.gainLog10, 1.30 / 1.15);
  assert.equal(Number(result.costs[0].amount), 3);
  assert.equal(evaluate(action.id, { sourceGrade: 1, available: true, equippedGrades: '1:1', replacementGrade: 3, targetMultiplier: 1 }).candidates.length, 0);
});

test('eternity consumes every recipe item and requires known completion and enhancement', () => {
  assert.equal(evaluate('eternity:1', {}, 'gold').candidates.length, 0);
  const done = evaluate('eternity:1', { completed: true }, 'gold'); assert.equal(done.completed.length, 1);
  const result = evaluate('eternity:1', { completed: false, available: true, targetMultiplier: 1 }, 'gold').candidate;
  close(10 ** result.gainLog10, 2);
  assert.deepEqual(result.costs.map(c => [c.resource, Number(c.amount)]), [['artifact:15001:4', 1], ['artifact:15002:4', 1]]);
  const ranking = compareSpecEfficiency([result], { mode: 'time' });
  assert.equal(ranking.ranked.length, 0); assert.equal(ranking.unranked[0].affordable, null);
});

test('huge costs rank by the same resource or full cost income; zero balance and unknown balance differ', () => {
  const candidate = (id, resource, amount, gainLog10 = 0.1) => ({ id, gainLog10, costs: [{ resource, amount }], scope: 'current' });
  const rows = [candidate('a', '1:0', '1e500'), candidate('b', '1:0', '1e501'), candidate('c', '14:0', '1e500')];
  const grouped = compareSpecEfficiency(rows);
  assert.deepEqual(grouped.ranked.filter(r => r.group.endsWith('1:0')).map(r => r.id), ['a', 'b']);
  assert.equal(grouped.ranked.find(r => r.id === 'a').affordable, null);
  const withIncome = compareSpecEfficiency(rows, { mode: 'time', resources: { '1:0': { balance: '0', incomePerHour: '1e499' }, '14:0': { balance: '1e500', incomePerHour: '1e498' } } });
  assert.equal(withIncome.ranked[0].id, 'a');
  close(withIncome.ranked[0].waitLog, 1);
  assert.equal(withIncome.ranked.find(r => r.id === 'c').waitLog, -Infinity);
  assert.equal(withIncome.ranked.find(r => r.id === 'c').affordable, true);
  assert.equal(compareSpecEfficiency(rows, { mode: 'time' }).ranked.length, 0);
});

test('multiple materials use sum for work and maximum for concurrent wait; execution is not free', () => {
  const row = { id: 'mixed', scope: 'current', gainLog10: 0.2, costs: [{ resource: 'a', amount: '100' }, { resource: 'b', amount: '40' }], executionHours: '2' };
  const result = compareSpecEfficiency([row], { mode: 'time', resources: { a: { balance: '0', incomePerHour: '10' }, b: { balance: '20', incomePerHour: '10' } } }).ranked[0];
  close(10 ** result.effortLog, 16); close(10 ** result.waitLog, 12);
  assert.equal(compareSpecEfficiency([row]).ranked.length, 0);
  assert.equal(compareSpecEfficiency([{ ...row, costs: [{ resource: 'a', amount: '' }] }]).excluded.length, 1);
});

test('existing route bridge uses leaf requirements, includes work and keeps source snapshot immutable', async () => {
  const names = { forge: 'forge', upgrades: 'upgrade', additional: 'additional', archive: 'archive', direct: 'direct', training: 'training' };
  const sources = Object.fromEntries(await Promise.all(Object.entries(names).map(async ([key, name]) => [key, JSON.parse(await readFile(new URL(`../../calc/growth/${name}-data.json`, import.meta.url), 'utf8'))])));
  sources.forge = { ...sources.forge, recipes: [...sources.forge.recipes, ...getArchivePreparationRecipes(sources.archive)], materials: Object.assign({}, ...Object.values(sources).map(s => s.materials || {})) };
  const state = { v: 1, x: ['time_bureau'], r: { codex_level: { n: 1 }, rank_max: { n: 200 }, forge_level: { n: 25 } }, g: {
    beast_list: { 9100: { n: 5, a: 5, b: 1 } }, forbidden_books: {},
    book_levels: Object.fromEntries(sources.additional.libraries.map(r => [r.Id, { n: 1000, c: 1000 }])),
    cosmic_lab_levels: Object.fromEntries(sources.direct.cosmicLab.map(r => [r.Id, { n: r.Id === 313 ? 17 : r.UpgradeLevel, c: r.UpgradeLevel }])),
  } };
  const before = structuredClone(state);
  const result = buildExistingEfficiency(state, sources);
  assert.ok(result.candidates.some(r => Number(r.executionHours) > 0));
  const forgeOutputs = new Set(sources.forge.recipes.map(r => r.output.key));
  assert.ok(result.candidates.every(r => r.costs.every(c => !forgeOutputs.has(c.resource))));
  assert.deepEqual(state, before);
  delete state.r.forge_level;
  assert.ok(!buildExistingEfficiency(state, sources).candidates.some(r => r.id.startsWith('existing:cosmic-library:313:')), 'missing forge state must not bypass crafted clock costs');
  assert.ok(result.candidates.every(r => r.comparisonBasis === 'legacy-power'));
});

test('legacy power models never share a ranking with corrected new candidates', () => {
  const candidate = { id: 'new', scope: 'current', gainLog10: 0.1, costs: [{ resource: '1:0', amount: '10' }] };
  const result = compareSpecEfficiency([candidate, { ...candidate, id: 'old', comparisonBasis: 'legacy-power' }]);
  assert.equal(result.ranked.length, 2);
  assert.notEqual(result.ranked[0].group, result.ranked[1].group);
});

test('public equipment arrays auto-fill equipped grades and distinguish empty from locked slots', () => {
  const state = snapshot(), equipment = data.actions.find(a => a.id === 'ash:15004').equipment;
  state.g.mystic_items = { 15004: { g: [1, 1, 0, -1, -1, -1, -1, -1, -1] } };
  const before = structuredClone(state);
  assert.deepEqual(snapshotEquipmentSlots(state, equipment, data.gradeNames), { configuration: '1:2', emptySlots: 1, lockedSlots: 6 });
  const automatic = evaluate('ash:15004', { level: 10, cap: 50, targetMultiplier: 2 }, 'power', state);
  assert.ok(automatic.candidate);
  assert.ok(automatic.candidate.stateProvenance.some(field => field.field === 'equippedGrades' && field.source === '공개통계' && field.value === '1:2'));
  assert.deepEqual(state, before);
  state.g.mystic_items[15004].g = [1, 1, -1, -1, -1, -1, -1, -1, -1];
  const blocked = evaluate('merge:15004', { sourceGrade: 1, available: true, targetMultiplier: 1, replacementGrade: 0 }, 'power', state);
  assert.equal(blocked.candidates.length, 0);
  assert.match(blocked.blocked[0].reason, /열린 빈 슬롯이 없습니다/);
  state.g.mystic_items[15004].g[2] = 0;
  assert.ok(evaluate('merge:15004', { sourceGrade: 1, available: true, targetMultiplier: 1, replacementGrade: 0 }, 'power', state).candidate);
  for (const invalid of [[], [1], Array(9).fill(14), Array(9).fill('1'), Array(9).fill(-2)]) {
    state.g.mystic_items[15004].g = invalid;
    assert.equal(snapshotEquipmentSlots(state, equipment, data.gradeNames), null);
  }
  state.g.mystic_items[15004].g = Array(9).fill(0);
  assert.equal(snapshotEquipmentSlots(state, equipment, data.gradeNames).configuration, '0');
  assert.equal(snapshotEquipmentSlots(snapshot(), equipment, data.gradeNames), null);
  const gear = data.actions.find(a => a.kind === 'merge' && a.row.Id > 20000).equipment;
  state.g.system_items = { [gear.Id]: { g: [3, 3, 4, 0, -1, -1, -1, -1, -1] } };
  assert.deepEqual(snapshotEquipmentSlots(state, gear, data.gradeNames), { configuration: '3:2,4:1', emptySlots: 1, lockedSlots: 5 });
});

test('every supported equipment grade maps to its master value, including Legendary enum versus Legend fields', () => {
  const state = snapshot();
  for (const action of data.actions.filter(row => row.kind === 'merge')) {
    const artifact = action.row.Id < 20000;
    const group = artifact ? 'mystic_items' : 'system_items';
    for (let grade = artifact ? 1 : 3; grade <= 13; grade++) {
      state.g[group] = { [action.row.Id]: { g: [grade, ...Array(8).fill(-1)] } };
      assert.equal(snapshotEquipmentSlots(state, action.equipment, data.gradeNames)?.configuration, `${grade}:1`, `${action.id} grade ${grade}`);
      assert.ok(data.resources[`${artifact ? 'artifact' : 'gear'}:${action.row.Id}:${grade}`]);
    }
  }
  for (const grade of [8, 9, 10]) {
    state.g.mystic_items = { 15004: { g: [grade, 0, ...Array(7).fill(-1)] } };
    assert.ok(evaluate('ash:15004', { level: 10, cap: 50, targetMultiplier: 2 }, 'power', state).candidate);
    assert.ok(evaluate('merge:15004', { sourceGrade: grade, replacementGrade: grade, available: true, targetMultiplier: 1 }, 'power', state).candidate);
  }
});
