import test from 'node:test';
import assert from 'node:assert/strict';
import { recommendUnifiedGrowth } from '../../calc/growth/unified-growth.js';

const snapshot = () => ({ v: 1, g: {}, r: {}, c: {} });
function row(id, from, cost, gain = 1, resource = 'gems') {
  return { id, name: id, from, to: from + 1, objective: 'power', gainLog10: gain,
    costs: [{ resource, amount: String(cost) }], transition: { levels: { [id]: from + 1 } } };
}

test('gem efficiency needs no income and recalculates after each purchase', () => {
  const calculate = resources => recommendUnifiedGrowth({ snapshot: snapshot(), resources,
    comparisonMode: 'currency', currency: 'gems', steps: 3, buildCandidates: (state, options) => {
      assert.equal(options.includeSupport, false);
      return { candidates: [row('a', state.levels.a || 0, 10 * 10 ** (state.levels.a || 0)),
        row('b', state.levels.b || 0, 20 * 10 ** (state.levels.b || 0)), row('ash', 0, 1, 100, 'ash')] };
    } });
  const result = calculate({ gems: { balance: '15' } });
  assert.deepEqual(result.route.map(row => row.id), ['a', 'b', 'a']);
  assert.equal(result.totalCurrencyCost, '130');
  assert.deepEqual(result.missingResources, []);
  assert.equal(result.totalEffortHours, null);
  assert.equal(result.totalWaitHours, null);
  assert.equal(result.state.resources.gems.balance, null);
  assert.deepEqual(calculate({ gems: { incomePerHour: '999' }, ash: { incomePerHour: '1e10' } }).route.map(row => row.id), ['a', 'b', 'a']);
});

test('mixed costs and execution time are not discarded and production cannot invent cheaper gems', () => {
  const mixed = row('mixed', 0, 1, 100); mixed.costs.push({ resource: 'ash', amount: '1' });
  const timed = { ...row('timed', 0, 1, 100), executionHours: '1' };
  const support = row('production', 0, 1); support.transition.incomeMultipliers = { gems: 1e10 };
  const result = recommendUnifiedGrowth({ snapshot: snapshot(), comparisonMode: 'currency', currency: 'gems', steps: 1,
    buildCandidates: () => ({ candidates: [mixed, timed, row('valid', 0, 20)], supportCandidates: [support] }) });
  assert.deepEqual(result.route.map(row => row.id), ['valid']);
  assert.equal(result.blocked.length, 2);
  assert.equal(result.supportEvaluated, 0);
  assert.equal(result.state.resources.gems.balance, undefined);
});

test('another currency, huge costs and known free investments remain comparable', () => {
  const result = recommendUnifiedGrowth({ snapshot: snapshot(), comparisonMode: 'currency', currency: 'ash', steps: 1,
    buildCandidates: () => ({ candidates: [row('gem', 0, 1, 100), row('ash', 0, '1e500', 1, 'ash')] }) });
  assert.equal(result.route[0].id, 'ash');
  assert.equal(result.route[0].scoreLog, -500);
  assert.equal(result.totalCurrencyCost, '1e500');
  const free = recommendUnifiedGrowth({ snapshot: snapshot(), comparisonMode: 'currency', steps: 1,
    buildCandidates: () => ({ candidates: [{ ...row('free', 0, 0), costs: [] }] }) });
  assert.equal(free.route[0].id, 'free');
  assert.equal(free.totalCurrencyCost, '0');
});
