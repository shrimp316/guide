import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildTrainingTracks, trainingTriggerFactor } from '../../calc/growth/training-upgrades.js';
import { quoteForge } from '../../calc/growth/forge-model.js';
const data = JSON.parse(await readFile(new URL('../../calc/growth/training-data.json', import.meta.url), 'utf8'));
function snapshot(level = 10, cap = 10) {
  const state = { v: 1, r: { rank_max: { n: 100 } }, g: {} };
  for (const system of data.systems) {
    state.g[system.skillGroup] = Object.fromEntries(system.skills.map(row => [row.Id, { n: level, c: cap }]));
    state.g[system.capGroup] = Object.fromEntries(system.capUpgrades.map(row => [row.Id, { n: 1, c: row.MaxLevel }]));
  }
  return state;
}

test('native future reward factors use distinct meditation/scanner and truth-path offsets', () => {
  const skill = data.systems[0].skills[0];
  assert.equal(trainingTriggerFactor(skill, 1, 1), 1);
  assert.equal(trainingTriggerFactor(skill, 2, 1), 1.02);
  assert.equal(trainingTriggerFactor(skill, 0, 0), 1);
  assert.equal(trainingTriggerFactor(skill, 1, 0), 1.02);
  assert.equal(trainingTriggerFactor(skill, 94, 1), 88.42);
  assert.throws(() => trainingTriggerFactor(skill, 100000, 1));
});

test('training yields future-only opportunities and never current-stat tracks', () => {
  const result = buildTrainingTracks(snapshot(10, 11), data, 'weapon');
  assert.deepEqual(result.tracks, []);
  assert.equal(result.opportunities.length, 4); // meditation 6,19; truth 6; scanner 12
  assert.ok(result.opportunities.every(row => row.scope === 'future-trigger' && row.actions.length === 1));
  const meditation = result.opportunities.find(row => row.id === 'training:Meditation:6');
  const skill = data.systems[0].skills.find(row => row.Id === 6);
  assert.deepEqual(meditation.requirements, { '14:0': skill.UpgradeCost + skill.UpgradeCostup * 10 });
  assert.ok(Math.abs(meditation.logGain - Math.log10(2.1 / 1.9)) < 1e-12);
  assert.match(meditation.note, /소급 적용하지 않습니다/);
});

test('cap purchase is bundled with one skill payment, with alternative sources kept separate', () => {
  const state = snapshot();
  const result = buildTrainingTracks(state, data, 'weapon');
  const options = result.opportunities.filter(row => row.id.startsWith('training:Meditation:6:'));
  const blessing = options.find(row => row.id.endsWith('training-cap:19002'));
  const rune = options.find(row => row.id.endsWith('training-cap:19001'));
  assert.ok(blessing && rune && options.length > 1);
  assert.equal(blessing.actions.length, 2);
  assert.equal(blessing.actions[0].kind, 'unlock');
  assert.equal(blessing.requirements['16:0'], 30);
  assert.equal(rune.requirements['14:0'], blessing.requirements['14:0'] + 30000);
  assert.equal(blessing.logGain, rune.logGain);
  assert.equal(state.g.meditation_skills['6'].n, 10);
});

test('five-component power selection includes separate skill opportunities without multiplying them', () => {
  const result = buildTrainingTracks(snapshot(10, 11), data);
  const represented = new Set(result.opportunities.map(row => row.effectType));
  assert.deepEqual([...represented].sort((a, b) => a - b), [2, 30, 51, 53]);
  assert.ok(result.opportunities.every(row => row.logGain < 0.1));
  assert.ok(!represented.has(71)); // weapon cost is not weapon enhancement
});

test('missing stats, unreached ranks, unlearned baseline, and fractional cap cost are explicit blockers', () => {
  const missing = snapshot(); delete missing.g.meditation_skills['6'].n;
  assert.equal(buildTrainingTracks(missing, data, 'weapon').blockedTargets.find(row => row.id === 'training:Meditation:6').status, 'unknown');
  const unlearned = snapshot(); unlearned.g.meditation_skills['6'].n = 0;
  assert.equal(buildTrainingTracks(unlearned, data, 'weapon').blockedTargets.find(row => row.id === 'training:Meditation:6').status, 'locked');
  const onlyFractional = { ...data, systems: [{ ...data.systems[0], capUpgrades: [data.systems[0].capUpgrades.find(row => row.Id === 19006)] }] };
  assert.equal(buildTrainingTracks(snapshot(), onlyFractional, 'weapon').opportunities.length, 0);
  assert.ok(buildTrainingTracks(snapshot(), onlyFractional, 'weapon').blockedTargets.every(row => row.status === 'unknown'));
  const done = snapshot(); for (const row of Object.values(done.g.meditation_max)) row.n = row.c;
  assert.equal(buildTrainingTracks(done, data, 'weapon').blockedTargets.find(row => row.id === 'training:Meditation:6').status, 'locked');
  const lowRank = snapshot(); lowRank.r.rank_max.n = 0;
  assert.equal(buildTrainingTracks(lowRank, data, 'weapon').opportunities.length, 0);
  const linked = { ...data, systems: [{ ...data.systems[0], capUpgrades: [{ ...data.systems[0].capUpgrades[0], Unlock: 19000 }] }] };
  assert.equal(buildTrainingTracks(snapshot(), linked, 'weapon').opportunities.length, 0);
  assert.ok(buildTrainingTracks(snapshot(), linked, 'weapon').blockedTargets.every(row => row.status === 'unknown'));
});

test('future opportunity costs quote actual forge recipes while preserving rune leaf cost', async () => {
  const catalog = JSON.parse(await readFile(new URL('../../calc/growth/forge-data.json', import.meta.url), 'utf8'));
  const item = buildTrainingTracks(snapshot(), data, 'weapon').opportunities.find(row => row.id === 'training:Meditation:6:via:training-cap:19002');
  const quote = quoteForge(item.requirements, catalog, { forgeLevel: 100 });
  assert.equal(quote.ok, true, quote.reason);
  assert.ok(quote.seconds > 0);
  assert.ok(quote.leaves['14:0'] >= item.requirements['14:0']);
  const free = buildTrainingTracks(snapshot(10, 11), data, 'weapon').opportunities.find(row => row.id === 'training:Meditation:6');
  const quoteFree = quoteForge(free.requirements, catalog, { forgeLevel: 100 });
  assert.equal(quoteFree.seconds, 0);
  assert.ok(quoteFree.leaves['14:0'] > 0); // no claim of zero total acquisition time
});
