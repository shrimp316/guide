import test from 'node:test';
import assert from 'node:assert/strict';
import { bigNumberLog10, formatSnapshotValue, itemValue, extraItemValues, snapshotCounts } from '../../calc/growth/snapshot-view.js';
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

test('completion, grade arrays and all additional fields remain visible without inventing semantics', () => {
  const item = { n: 5, a: 2, b: 0, c: 10, d: false, g: [10, 11, 0], w2: { c: 2, m: 2 }, future: { value: 3 } };
  const before = structuredClone(item);
  assert.equal(itemValue(item), '5 / 완료 상태: 미완료');
  assert.equal(itemValue({ d: true }), '완료 상태: 완료');
  assert.equal(extraItemValues(item), 'a: 2 · b: 0 · g: [10,11,0] · w2: 2e6 · future: {"value":3}');
  assert.equal(extraItemValues({ g: [] }), 'g: []');
  assert.equal(extraItemValues({ n: 0, c: 10, d: false }), '—');
  assert.deepEqual(item, before);
});

test('record extras preserve next thresholds and unfamiliar keys instead of hiding them', () => {
  const record = { n: 12, w: { c: 2, m: 2 }, next: 13, c: 14 };
  assert.equal(itemValue(record), '12 / 2e6');
  assert.equal(extraItemValues(record, ['n', 'w', 'd']), 'next: 13 · c: 14');
  assert.equal(itemValue({}), '미제공');
  assert.equal(extraItemValues({}), '—');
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
