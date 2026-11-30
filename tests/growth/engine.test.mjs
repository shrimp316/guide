import test from 'node:test';
import assert from 'node:assert/strict';
import { compareInvestments, logValue, formatLog } from '../../calc/growth/engine.js';

const currencies = [
  { id: 'gold', name: '골드', balance: '500', incomePerHour: '100' },
  { id: 'science', name: '과학', balance: '20', incomePerHour: '10' },
];
const candidates = [
  { name: 'A', currencyId: 'gold', after: '1.2e300', cost: '200' },
  { name: 'B', currencyId: 'gold', after: '1.5e300', cost: '1000' },
  { name: 'C', currencyId: 'science', after: '1.3e300', cost: '50' },
];

test('huge game values do not overflow or silently become zero', () => {
  assert.equal(logValue('1e1200'), 1200);
  assert.equal(logValue('.01e2'), 0);
  assert.equal(logValue('000.00010'), -4);
  assert.equal(logValue(''), null);
  assert.equal(logValue('0'), -Infinity);
  for (const value of ['-1', 'Infinity', '1e1000001', '1,000', 'abc', '1e-1000001']) assert.throws(() => logValue(value));
  assert.equal(formatLog(Math.log10(9999999)), '1e7');
});

test('time ranking uses full cost, while wait time subtracts current balance', () => {
  const result = compareInvestments({ baseline: '1e300', currencies, candidates, mode: 'time' });
  assert.deepEqual(result.ranked.map(row => row.name), ['A', 'C', 'B']);
  assert.ok(Math.abs(10 ** result.ranked[0].effortLog - 2) < 1e-10);
  assert.equal(result.ranked[0].waitLog, -Infinity);
  assert.ok(Math.abs(10 ** result.ranked[1].waitLog - 3) < 1e-10);
  assert.ok(Math.abs(10 ** result.ranked[2].waitLog - 5) < 1e-10);
});

test('currencies are compared separately when farming rates are not requested', () => {
  const result = compareInvestments({ baseline: '1e300', currencies, candidates });
  assert.deepEqual(result.ranked.map(row => [row.group, row.name]), [['gold', 'A'], ['gold', 'B'], ['science', 'C']]);
});

test('unknown balance is distinct from zero; missing rate excludes time comparisons', () => {
  const unknown = [{ id: 'gold', name: '골드', balance: '', incomePerHour: '' }];
  const input = { baseline: '1e300', currencies: unknown, candidates: [candidates[0]] };
  const row = compareInvestments(input).ranked[0];
  assert.equal(row.affordable, null);
  assert.equal(row.waitLog, null);
  assert.equal(compareInvestments({ ...input, mode: 'time' }).excluded.length, 1);
});

test('free, unaffordable and non-improving purchases are handled explicitly', () => {
  const result = compareInvestments({ baseline: '1e300', currencies, candidates: [
    { ...candidates[0], name: '무료', cost: '0' },
    { ...candidates[0], name: '감소', after: '0.9e300' },
    { ...candidates[0], name: '누락', cost: '' },
    { ...candidates[0], name: '재화 없음', currencyId: 'unknown' },
  ], mode: 'time' });
  assert.equal(result.ranked.length, 1);
  assert.equal(result.ranked[0].free, true);
  assert.equal(result.excluded.length, 3);
});

test('time ranking is invariant when currency unit scale changes', () => {
  const original = compareInvestments({ baseline: '1e300', currencies, candidates, mode: 'time' });
  const scaled = compareInvestments({ baseline: '1e300', currencies: currencies.map(c => ({ ...c, balance: `${c.balance}e900`, incomePerHour: `${c.incomePerHour}e900` })), candidates: candidates.map(c => ({ ...c, cost: `${c.cost}e900` })), mode: 'time' });
  assert.deepEqual(scaled.ranked.map(r => r.name), original.ranked.map(r => r.name));
  assert.ok(Math.abs(scaled.ranked[1].waitLog - original.ranked[1].waitLog) < 1e-10);
});

test('invalid baseline and duplicate currency IDs fail clearly', () => {
  assert.throws(() => compareInvestments({ baseline: '0', currencies, candidates }));
  assert.throws(() => compareInvestments({ baseline: '1', currencies: [currencies[0], currencies[0]], candidates }));
});

test('free purchases require neither a known balance nor a farming rate', () => {
  const result = compareInvestments({ baseline: '1', mode: 'time', currencies: [{ id: 'x', name: '미확인 재화' }], candidates: [{ name: '무료', currencyId: 'x', cost: '0', after: '2' }] });
  assert.equal(result.ranked[0].affordable, true);
  assert.equal(result.ranked[0].waitLog, -Infinity);
  assert.equal(result.ranked[0].effortLog, -Infinity);
});
