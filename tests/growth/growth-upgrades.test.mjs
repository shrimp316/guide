import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { beastBonusLog, beastStageCost, buildGrowthTracks } from '../../calc/growth/growth-upgrades.js';
const data = JSON.parse(await readFile(new URL('../../calc/growth/upgrade-data.json', import.meta.url), 'utf8'));

test('APK awakening costs budget every minimum roll; surge fixed stones are separate', () => {
  assert.deepEqual(beastStageCost(data.beastSetting, data.awakeningRolls, 'awakening', 0, 1), { '16:0': 20, '17:0': 2 });
  assert.deepEqual(beastStageCost(data.beastSetting, data.awakeningRolls, 'awakening', 3, 5), { '22:0': 750, '23:0': 15 });
  assert.deepEqual(beastStageCost(data.beastSetting, data.awakeningRolls, 'surge', 0, 5, { SurgeTarget: '1E3' }), { '17:0': 28, '23:0': 30, '107:0': 101010101000 });
  assert.throws(() => beastStageCost(data.beastSetting, data.awakeningRolls, 'surge', 0, 1), /에테르/);
  assert.throws(() => beastStageCost(data.beastSetting, [], 'awakening', 0, 1), /최소값/);
  assert.throws(() => beastStageCost({ ...data.beastSetting, SurgeExStar: [] }, data.awakeningRolls, 'surge', 0, 1, { SurgeTarget: '1E3' }), /비용 항목/);
});

test('independent percent bonuses retain their +1 and do not sum unrelated effects', () => {
  const row = data.beasts.find(row => row.Id === 9100);
  const before = beastBonusLog(row, 5, 5, 1, 30);
  const after = beastBonusLog(row, 5, 5, 2, 30);
  // Base 50%*5, awakening64, surge1.5 ->3: 241 ->481, not exactly x2.
  assert.ok(Math.abs(10 ** (after - before) - 481 / 241) < 1e-12);
  // The other native primary effect (QuantumPoint) does not become damage.
  const copy = { ...row, TypeList: [30], ValueTypeList: [2], ValueList: [0], ValueUpList: [50] };
  assert.equal(beastBonusLog(copy, 5, 5, 2, 30), after);
});

test('milestone auxiliary bonuses apply independently and divisive goals improve positively', () => {
  const row = data.beasts.find(row => row.Id === 9100);
  // Surge 4 adds independent quantum +50%, not to its primary percent value.
  const weaponGain = beastBonusLog(row, 5, 5, 4, 30) - beastBonusLog(row, 5, 5, 3, 30);
  const quantumGain = beastBonusLog(row, 5, 5, 4, 530) - beastBonusLog(row, 5, 5, 3, 530);
  assert.ok(Math.abs(quantumGain - weaponGain - Math.log10(1.5)) < 1e-12);
  const rank = data.beasts.find(row => row.Id === 9063);
  assert.ok(beastBonusLog(rank, 5, 1, 1, 202) > beastBonusLog(rank, 5, 1, 0, 202));
});

test('only present captured beasts get scoped omitted-zero defaults; invalid stages are excluded', () => {
  const result = buildGrowthTracks({ g: { beast_list: { '9100': { n: 5 }, '9063': { a: 1 } } } }, data, 'weapon');
  assert.equal(result.tracks.length, 2);
  assert.equal(result.tracks[0].current, 0);
  assert.equal(buildGrowthTracks({ g: { beast_list: {} } }, data).tracks.length, 0);
  const invalid = buildGrowthTracks({ g: { beast_list: { '9100': { n: 5, a: 1, b: 2 } } } }, data);
  assert.equal(invalid.tracks.length, 0);
  assert.ok(invalid.excluded.some(row => row.name.includes('파멸자')));
});

test('surge milestones obey simulated awakening and gains update after earlier upgrades', () => {
  const result = buildGrowthTracks({ g: { beast_list: { '9100': { n: 5, a: 1, b: 1 } } } }, data);
  const awake = result.tracks.find(row => row.id.endsWith(':awakening'));
  const surge = result.tracks.find(row => row.id.endsWith(':surge'));
  const initial = { [awake.id]: 1, [surge.id]: 1 };
  assert.equal(typeof surge.available(initial), 'string');
  assert.throws(() => surge.gain(1, 2, initial), /각성/);
  const advanced = { ...initial, [awake.id]: 2 };
  assert.equal(surge.available(advanced), true);
  assert.ok(surge.gain(1, 2, advanced) > 0);
  const before = awake.gain(1, 2, initial);
  const withSurge = awake.gain(1, 2, { ...initial, [surge.id]: 2 });
  assert.notEqual(before, withSurge);
});
