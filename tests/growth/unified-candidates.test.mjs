import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { mergeResourceDefinitions, unifiedResourceValues, createUnifiedCandidateBuilder } from '../../calc/growth/unified-candidates.js';
import { getArchivePreparationRecipes } from '../../calc/growth/archive-upgrades.js';
import { recommendUnifiedGrowth } from '../../calc/growth/unified-growth.js';
import { GEM_PURCHASE_PRICES } from '../../calc/growth/gem-forging.js';

const names = ['spec-efficiency-data', 'full-growth-data', 'supplementary-growth-data', 'advanced-growth-data', 'content-registry', 'forge-data', 'upgrade-data', 'additional-data', 'unlock-data', 'direct-data', 'archive-data', 'training-data'];
const [spec, full, supplementary, advanced, registry, forge, upgrades, additional, unlocks, direct, archive, training] = await Promise.all(names.map(async name => JSON.parse(await readFile(new URL(`../../calc/growth/${name}.json`, import.meta.url), 'utf8'))));
const datasets = { spec, full, supplementary, advanced, registry, sources: { upgrades, additional, unlocks, direct, archive, training,
  forge: { ...forge, recipes: [...forge.recipes, ...getArchivePreparationRecipes(archive)], materials: { ...forge.materials, ...additional.materials, ...direct.materials, ...archive.materials, ...training.materials } },
} };
datasets.newWorld = JSON.parse(await readFile(new URL('../../calc/new-world/data.json', import.meta.url), 'utf8'));
const profile = () => ({ communityId: 'TEST01', snapshot: { v: 1, c: { Gem: 1000, TimeStone: { c: 2, m: 3 } }, b: {}, g: {}, r: {}, u: [], x: [] } });
const state = account => ({ snapshot: account.snapshot, inputs: {}, resources: {}, levels: {}, completed: [], craftedStock: {}, step: 0 });

test('resource metadata preserves known profile keys through legacy null mappings', () => {
  const merged = mergeResourceDefinitions({ '131:0': { name: 'TimeStone', snapshotKey: 'TimeStone' } }, { '131:0': { name: '타임 스톤', snapshotKey: null } });
  assert.equal(merged['131:0'].snapshotKey, 'TimeStone');
  assert.equal(merged['131:0'].name, '타임 스톤');
  const values = unifiedResourceValues(profile(), merged, { inputs: { '131:0': { balance: '0', incomePerHour: '10' } } });
  assert.equal(values['131:0'].balance, '2e9');
  assert.equal(values['131:0'].incomePerHour, '10');
});

test('new-world resource inputs never inherit normal-world profile stock', () => {
  const values = unifiedResourceValues(profile(), { gems: { snapshotKey: 'Gem' } }, { context: 'new-world' });
  assert.equal(values.gems.balance, '');
  const entered = unifiedResourceValues(profile(), { gems: { snapshotKey: 'Gem' } }, { context: 'new-world', inputs: { gems: { balance: '7' } } });
  assert.equal(entered.gems.balance, '7');
});

test('new-world research joins its own world and never reads main profile research levels', () => {
  const account = profile();
  account.snapshot.g.research_levels = { 3001: { n: 10, c: 10 } };
  const build = createUnifiedCandidateBuilder({ datasets, profile: account, context: 'new-world' });
  const built = build(state(account));
  const definition = built.inputDefinitions.find(row => row.id.startsWith('nw:research:'));
  assert.ok(definition);
  assert.equal(definition.fields[0].key, 'nw:researchLevels');
  assert.equal(definition.fields[0].source, '미제공');
  assert.equal(built.candidates.some(row => row.id.startsWith('epic:')), false);
});

test('manual resources from another context or objective cannot leak into current inputs', () => {
  const manual = { communityId: 'TEST01', objective: 'gold', ranked: [{ context: 'main', costs: [{ resource: 'Gem', balance: '0', incomePerHour: '999' }] }] };
  const values = unifiedResourceValues(profile(), { gems: { snapshotKey: 'Gem' } }, { context: 'new-world', objective: 'gold', manual });
  assert.equal(values.gems.incomePerHour, '');
  assert.equal(unifiedResourceValues(profile(), { gems: { snapshotKey: 'Gem' } }, { objective: 'power', manual }).gems.incomePerHour, '');
});

test('additional-only objectives do not invoke an incompatible legacy spec objective', () => {
  const account = profile();
  const build = createUnifiedCandidateBuilder({ datasets, profile: account, objective: 'stat:20' });
  const built = build(state(account), { includeSupport: false });
  assert.ok(built.inputDefinitions.some(row => row.id.startsWith('full:')));
  assert.ok(built.objectives.some(row => row.id === 'stat:20'));
  assert.equal(built.candidates.some(row => row.id.startsWith('epic:')), false);
});

test('target bindings and local effects survive the candidate merge and worker transfer', () => {
  const account = profile();
  account.snapshot.g.soul_upgrade_levels = { 5002: { n: 2, a: 2, c: 9999 } };
  account.snapshot.g.soul_enhance_levels = { 5002: { n: 1, a: 1, c: 5 } };
  const current = state(account), id = 'supp:soul:5002:upgrade:damage';
  current.inputs[id] = { affectedShare: 0.5 };
  const build = createUnifiedCandidateBuilder({ datasets, profile: account });
  const copied = structuredClone(build(current, { includeSupport: false }));
  const candidate = copied.candidates.find(row => row.id === id);
  assert.ok(candidate);
  assert.deepEqual(candidate.targetBinding, { type: 30, targetIds: [5002], key: 'affectedShare' });
  assert.deepEqual(copied.inputDefinitions.find(row => row.id === id).targetBinding, candidate.targetBinding);
  assert.deepEqual(candidate.transition.localTargetEffects[0].targetIds, [5002]);
  assert.ok(candidate.transition.localTargetEffects[0].localRatio > 1);
  current.inputs[id].affectedShare = null;
  const invalidated = build(current, { includeSupport: false });
  assert.equal(invalidated.candidates.some(row => row.id === id), false);
  assert.ok(invalidated.blocked.find(row => row.id === id).needs.includes('affectedShare'));
});

test('explicit game-value scenario shares resource units and enters the route once', () => {
  const account = profile();
  const manual = { communityId: account.communityId, objective: 'power', excluded: [], ranked: [{ id: 'checked', contentId: 'ragnarok', context: 'main', name: '게임에서 확인한 별도 투자', scope: 'current', gainLog10: 1, costs: [{ resource: 'Gem', amount: '10', incomePerHour: '10' }] }] };
  const build = createUnifiedCandidateBuilder({ datasets, profile: account, objective: 'power', manual });
  const initial = build(state(account), { includeSupport: false });
  const candidate = initial.candidates.find(row => row.id === 'manual:checked');
  assert.equal(candidate.costs[0].resource, '1:0');
  assert.deepEqual(candidate.transition.completed, ['manual:checked']);
  const result = recommendUnifiedGrowth({ snapshot: account.snapshot, steps: 2, resources: { '1:0': { balance: '1000', incomePerHour: '10' } }, buildCandidates: current => {
    const built = build(current, { includeSupport: false });
    return { ...built, candidates: built.candidates.filter(row => row.id === 'manual:checked') };
  } });
  assert.equal(result.route.length, 1);
  assert.equal(result.state.resources['1:0'].balance, '990');
});

test('the real unified builder admits forge upgrades and keeps unpriced paths explicit', () => {
  const account = profile();
  account.snapshot.x = ['time_bureau'];
  account.snapshot.r = { codex_level: { n: 1 }, rank_max: { n: 200 }, forge_level: { n: 25 } };
  account.snapshot.g = {
    beast_list: { 9009: { n: 5, a: 0, b: 0 } },
    forbidden_books: Object.fromEntries(archive.forbiddenBookIds.slice(0, 4).map(id => [id, { d: true }])),
    book_levels: Object.fromEntries(additional.libraries.map(row => [row.Id, { n: 1000, c: 1000 }])),
    cosmic_lab_levels: Object.fromEntries(direct.cosmicLab.map(row => [row.Id, { n: row.UpgradeLevel, c: row.UpgradeLevel }])),
  };
  const before = structuredClone(account);
  const build = createUnifiedCandidateBuilder({ datasets, profile: account, forgePrices: GEM_PURCHASE_PRICES });
  const inputs = { __shared: { 'target:DivineBeast:9009:2': 100 } };
  const initial = build({ ...state(account), inputs }, { includeSupport: false });
  const forged = initial.candidates.filter(row => Object.keys(row.forgeCrafts || {}).length);
  assert.ok(forged.some(row => row.id.startsWith('existing:beast:9009:')), initial.blocked.filter(row => row.id.includes('9009')).slice(0, 3).map(row => row.reason).join('\n'));
  assert.ok(!initial.blocked.some(row => row.id.includes('forbidden:') && row.reason.includes('프리즘 결정')));
  assert.ok(forged.every(row => row.costs.every(cost => cost.resource === '1:0') && row.executionHours === '0'));
  const target = forged.find(row => row.id.startsWith('existing:beast:9009:'));
  const result = recommendUnifiedGrowth({ snapshot: account.snapshot, inputs, comparisonMode: 'currency', steps: 1,
    buildCandidates: current => { const built = build(current, { includeSupport: false }); return { ...built, candidates: built.candidates.filter(row => row.id === target.id) }; } });
  assert.equal(result.route.length, 1);
  assert.ok(Number(result.totalCurrencyCost) > 0);
  assert.ok(result.route[0].gemMaterials.some(row => row.resource === '103:0'));
  assert.deepEqual(account, before);
  const otherWorld = createUnifiedCandidateBuilder({ datasets, profile: account, context: 'new-world', forgePrices: GEM_PURCHASE_PRICES })(state(account), { includeSupport: false });
  assert.ok(otherWorld.candidates.every(row => !row.gemConversion));
});

test('real purchased spellbook blessings jump to later upgrades and fill six merged groups', () => {
  const account=profile();
  account.snapshot.g={ destiny_vault:{2:{w:{c:100.6895286957,m:8}},4:{w:{c:57.154572350458,m:6}}},
    epic_levels:{4004:{n:80,c:100},4010:{n:80,c:100}} };
  account.snapshot.r={forge_level:{n:25},destiny_rank:{n:250}};
  const before=structuredClone(account);
  const build=createUnifiedCandidateBuilder({datasets,profile:account,forgePrices:GEM_PURCHASE_PRICES});
  const result=recommendUnifiedGrowth({snapshot:account.snapshot,comparisonMode:'currency',stepBasis:'group',steps:6,maxPurchases:150,buildCandidates:build});
  assert.equal(result.displayGroupCount,6,`${result.stopReason}: ${result.route.map(row=>row.id).join(',')}`);
  assert.equal(result.stopReason,'group-count');
  assert.ok(result.route.some(row=>row.sequenceBatch));
  assert.ok(result.route.some(row=>row.id.startsWith('epic:')));
  assert.ok(result.purchaseCount>100, result.purchaseCount);
  const sequential=recommendUnifiedGrowth({snapshot:account.snapshot,comparisonMode:'currency',stepBasis:'group',steps:6,buildCandidates:(...args)=>build(...args)});
  assert.equal(result.purchaseCount,sequential.purchaseCount);
  assert.ok(Math.abs(Number(result.totalCurrencyCost)-Number(sequential.totalCurrencyCost))<1e-6);
  assert.ok(Math.abs(result.totalGainLog10-sequential.totalGainLog10)<1e-9);
  assert.deepEqual(result.state.snapshot.g.epic_levels,sequential.state.snapshot.g.epic_levels);
  assert.deepEqual(account,before);
});
