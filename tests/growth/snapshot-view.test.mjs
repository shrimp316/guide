import test from 'node:test';
import assert from 'node:assert/strict';
import { bigNumberLog10, formatSnapshotValue, itemValue, snapshotCounts } from '../../calc/growth/snapshot-view.js';
import { getItemLabel, getStatLabel } from '../../calc/growth/stat-labels.js';

test('serialized BigNumber uses base 1000, including omitted zero magnitude and huge numbers', () => {
  assert.equal(bigNumberLog10({ c: 1, m: 632 }), 1896);
  assert.equal(formatSnapshotValue({ c: 2, m: 2 }), '2e6');
  assert.equal(formatSnapshotValue({ c: 2 }), '2');
  assert.equal(formatSnapshotValue({ c: 0, m: 900 }), '0');
  assert.equal(formatSnapshotValue({ c: -2, m: 2 }), '-2e6');
  assert.equal(bigNumberLog10({ m: 1 }), null);
});
test('missing values are not zero and caps never become current levels', () => {
  assert.equal(itemValue({ c: 1000 }), '미제공');
  assert.equal(itemValue({ n: 0, c: 1000 }), '0');
  assert.equal(itemValue({ w: { c: 2, m: 2 } }), '2e6');
  assert.equal(formatSnapshotValue(undefined), '미제공');
});
test('item IDs are scoped to their group and unknowns keep original keys', () => {
  const master = { sheets: { Weapon: [{ Id: 1, Name: 'weapon' }], Card: [{ Id: 1, Name: 'card' }] }, text: { name_weapon: '무기 이름', name_card: '카드 이름' } };
  assert.equal(getItemLabel('weapon_levels', '1', master), '무기 이름');
  assert.equal(getItemLabel('card_levels', '1', master), '카드 이름');
  assert.equal(getItemLabel('unknown', '1', master), '1');
  assert.equal(getStatLabel('c', 'DStone'), '차원 에너지');
  assert.equal(getStatLabel('c', 'FutureCurrency'), 'FutureCurrency');
});
test('coverage counts actual provided entries, including empty groups', () => {
  assert.deepEqual(snapshotCounts({ r: {}, c: { Gold: {} }, b: {}, g: { weapon_levels: { '1': {} }, empty: {} } }), { currencies: 1, bonuses: 0, records: 0, groups: 2, items: 1 });
});
