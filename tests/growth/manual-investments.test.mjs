import test from 'node:test';
import assert from 'node:assert/strict';
import { compareManualInvestments, createManualScenario } from '../../calc/growth/manual-investments.js';
import { manualEffectText } from '../../calc/growth/content-ui.js';

const cost = (resource, amount, balance = '', incomePerHour = '') => ({ resource, amount, balance, incomePerHour });
const candidate = (name, costs, extra = {}) => ({ name, after: '2', costs, ...extra });
const compare = candidates => compareManualInvestments({ baseline: '1', candidates });

test('mixed costs use serial full effort and concurrent deficit waiting with distinct results', () => {
  const [row] = compare([candidate('복합 투자', [cost('A', '100', '50', '10'), cost('B', '60', '0', '20')], { executionHours: '2' })]).ranked;
  assert.ok(Math.abs(10 ** row.effortLog - 15) < 1e-10);
  assert.ok(Math.abs(10 ** row.waitLog - 7) < 1e-10);
  assert.equal(row.affordable, false);
  assert.equal(row.group, 'current:time');
});

test('unknown balance remains unknown while full-cost efficiency may be known', () => {
  const [row] = compare([candidate('투자', [cost('Gold', '100', '', '10')])]).ranked;
  assert.equal(row.waitLog, null);
  assert.equal(row.affordable, null);
  assert.equal(row.effortLog, 1);
});

test('unknown and zero rates never make investments free and different currencies never share ranks', () => {
  const rows = compare([
    candidate('A', [cost('Gold', '100', '0', '0')]),
    candidate('B', [cost('Soul', '100')]),
    candidate('C', [cost('Gold', '100'), cost('Soul', '10')]),
  ]).ranked;
  const a = rows.find(row => row.name === 'A');
  assert.equal(a.group, 'current:currency:Gold');
  assert.equal(a.effortLog, null); assert.equal(a.waitLog, null);
  assert.equal(rows.find(row => row.name === 'B').group, 'current:currency:Soul');
  assert.equal(rows.find(row => row.name === 'C').group, 'unranked');
});

test('explicit zero cost works without inventory or income, but missing cost is rejected', () => {
  const result = compare([candidate('무료', [cost('A', '0')]), candidate('미입력', [cost('A', '')])]);
  assert.equal(result.ranked[0].effortLog, -Infinity);
  assert.equal(result.ranked[0].affordable, true);
  assert.equal(result.excluded.length, 1);
  assert.match(result.excluded[0].reason, /비용을 입력/);
});

test('huge numbers stay in logarithmic space and quantity rounding never overflows', () => {
  const result = compareManualInvestments({ baseline: '1e700', candidates: [candidate('대형 투자', [cost('Gold', '2e800', '1e800', '1e700')], { after: '2e700' })] });
  const [row] = result.ranked;
  assert.ok(Math.abs(row.effortLog - (100 + Math.log10(2))) < 1e-9);
  assert.ok(Math.abs(row.waitLog - 100) < 1e-9);
  assert.ok(Number.isFinite(row.scoreLog));
});

test('future/reset/temporary effects cannot enter permanent growth rankings and production has its own ranking', () => {
  const rows = compare(['current', 'production', 'future', 'reset', 'temporary'].map(scope => candidate(scope, [cost('A', '1', '0', '1')], { scope }))).ranked;
  assert.equal(rows.find(row => row.scope === 'current').group, 'current:time');
  assert.equal(rows.find(row => row.scope === 'production').group, 'production:time');
  for (const scope of ['future', 'reset', 'temporary']) assert.equal(rows.find(row => row.scope === scope).group, 'unranked');
});

test('decrease objectives use inverse gain and duplicate/invalid material costs are rejected', () => {
  const result = compareManualInvestments({ baseline: '100', direction: 'decrease', candidates: [candidate('요구 감소', [cost('A', '1')], { after: '50' })] });
  assert.ok(Math.abs(result.ranked[0].gainLog10 - Math.log10(2)) < 1e-12);
  assert.equal(result.ranked[0].direction, 'decrease');
  assert.equal(manualEffectText(result.ranked[0].gainLog10, 'decrease'), '50% 감소 · 역수 효율 2배');
  assert.equal(compare([candidate('중복', [cost('A', '1'), cost('A', '2')])]).excluded.length, 1);
  assert.equal(compare([candidate('음수', [cost('A', '-1')])]).excluded.length, 1);
});

test('scenario entries are copies and changing accounts clears all previous manual comparisons', () => {
  const store = createManualScenario(); assert.equal(store.setAccount('AAAAAA'), true);
  const input = candidate('검토', [cost('Gold', '5')]); store.add(input);
  input.costs[0].amount = '100'; assert.equal(store.candidates[0].costs[0].amount, '5');
  const read = store.candidates; read[0].name = '변경'; assert.equal(store.candidates[0].name, '검토');
  assert.equal(store.setAccount('AAAAAA'), false); assert.equal(store.candidates.length, 1);
  assert.equal(store.setAccount('BBBBBB'), true); assert.equal(store.candidates.length, 0);
  store.add(input); store.setAccount(null); assert.equal(store.candidates.length, 0);
});
