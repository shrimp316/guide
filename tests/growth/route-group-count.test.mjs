import test from 'node:test';
import assert from 'node:assert/strict';
import { recommendUnifiedGrowth } from '../../calc/growth/unified-growth.js';
import { groupConsecutiveRoute } from '../../calc/growth/route-display.js';

const purchase = (id, from, extra = {}) => ({ id, name: id, from, to: from + 1, gainLog10: 1,
  costs: [{ resource: '1:0', amount: '10' }], transition: { levels: { [id]: from + 1 } }, ...extra });
const options = { comparisonMode: 'currency', stepBasis: 'group', snapshot: { g: {}, r: {}, c: {} } };

test('six requested groups include all three purchases in each run, without buying the seventh group', () => {
  const result = recommendUnifiedGrowth({ ...options, steps: 6, resources: { '1:0': { balance: '1000' } },
    buildCandidates: state => {
      const id = `upgrade:${Math.floor(state.step / 3)}`;
      return { candidates: [purchase(id, state.levels[id] || 0)] };
    } });
  const groups = groupConsecutiveRoute(result.route);
  assert.equal(groups.length, 6);
  assert.ok(groups.every(group => group.from === 0 && group.to === 3));
  assert.equal(result.route.length, 18);
  assert.equal(result.displayGroupCount, 6);
  assert.equal(result.stopReason, 'group-count');
  assert.equal(result.totalCurrencyCost, '180');
  assert.equal(result.totalGainLog10, 18);
  assert.equal(result.state.levels['upgrade:6'], undefined);
  assert.equal(result.state.resources['1:0'].balance, '820');
});

test('the same item returning after another investment is a new group', () => {
  const sequence = ['a', 'a', 'b', 'b', 'a', 'a', 'c'];
  const result = recommendUnifiedGrowth({ ...options, steps: 3,
    buildCandidates: state => ({ candidates: sequence[state.step] ? [purchase(sequence[state.step], state.levels[sequence[state.step]] || 0)] : [] }) });
  assert.deepEqual(groupConsecutiveRoute(result.route).map(row => [row.id, row.from, row.to]), [['a', 0, 2], ['b', 0, 2], ['a', 2, 4]]);
  assert.equal(result.state.levels.c, undefined);
});

test('long runs can exceed 100 purchases and exhausted candidates do not invent extra groups', () => {
  const result = recommendUnifiedGrowth({ ...options, steps: 6,
    buildCandidates: state => ({ candidates: (state.levels.a || 0) < 150 ? [purchase('a', state.levels.a || 0)] : [] }) });
  assert.equal(result.route.length, 150);
  assert.equal(groupConsecutiveRoute(result.route).length, 1);
  assert.equal(result.stopReason, 'exhausted');
});

test('an endless run returns bounded partial results with an explicit calculation limit', () => {
  const result = recommendUnifiedGrowth({ ...options, steps: 6, maxPurchases: 25,
    buildCandidates: state => ({ candidates: [purchase('a', state.levels.a || 0)] }) });
  assert.equal(result.route.length, 25);
  assert.equal(result.displayGroupCount, 1);
  assert.equal(result.stopReason, 'calculation-limit');
});

test('a prerequisite bundle is one atomic recommendation and the next bundle is not applied', () => {
  const result = recommendUnifiedGrowth({ ...options, steps: 1,
    buildCandidates: state => ({ candidates: [purchase(`bundle:${state.step}`, 0, {
      actions: [purchase('support', 0), purchase('target', 0)],
    })] }) });
  assert.equal(result.route.length, 1);
  assert.equal(result.displayGroupCount, 1);
  assert.equal(result.route[0].actions.length, 2);
  assert.equal(result.state.levels['bundle:1'], undefined);
});

test('time comparison also counts merged runs and excludes the next group from totals', () => {
  const result = recommendUnifiedGrowth({ ...options, comparisonMode: 'time', steps: 2,
    resources: { '1:0': { balance: '100', incomePerHour: '10' } },
    buildCandidates: state => {
      const id = `upgrade:${Math.floor(state.step / 2)}`;
      return { candidates: [purchase(id, state.levels[id] || 0)] };
    } });
  assert.equal(result.route.length, 4);
  assert.equal(result.displayGroupCount, 2);
  assert.ok(Math.abs(result.totalEffortHours - 4) < 1e-10);
  assert.equal(result.state.resources['1:0'].balance, '60');
});
