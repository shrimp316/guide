import test from 'node:test';
import assert from 'node:assert/strict';
import { groupConsecutiveRoute, routePresentation } from '../../calc/growth/route-display.js';
import { logValue } from '../../calc/growth/engine.js';

const upgrade = (id, from, to, extra = {}) => ({ id, name: id, from, to,
  gainLog10: Math.log10(1.1), costs: [{ resource: '1:0', amount: '10' }], ...extra });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);

test('consecutive upgrades become one interval with total cost and compounded gain', () => {
  const route = [upgrade('epic:1', 1, 2), upgrade('epic:1', 2, 3), upgrade('epic:1', 3, 4)];
  const original = structuredClone(route);
  const [group] = groupConsecutiveRoute(route);
  assert.equal(group.from, 1); assert.equal(group.to, 4);
  assert.equal(group.displaySteps.length, 3);
  assert.equal(group.actions.length, 1);
  assert.equal(group.actions[0].from, 1); assert.equal(group.actions[0].to, 4);
  close(10 ** group.gainLog10, 1.1 ** 3);
  close(10 ** group.costs[0].amountLog10, 30);
  assert.equal(group.effortHoursText, undefined);
  assert.deepEqual(route, original);
});

test('intervening investments, gaps, resets and different identities stay separate', () => {
  const route = [upgrade('a', 1, 2), upgrade('a', 2, 3), upgrade('b', 0, 1), upgrade('a', 3, 4),
    upgrade('a', 5, 6), upgrade('a', 6, 0), upgrade('a', 0, 1), upgrade('different', 1, 2, { name: 'a' })];
  assert.deepEqual(groupConsecutiveRoute(route).map(row => [row.id, row.from, row.to]),
    [['a', 1, 3], ['b', 0, 1], ['a', 3, 4], ['a', 5, 6], ['a', 6, 0], ['a', 0, 1], ['different', 1, 2]]);
  assert.deepEqual(groupConsecutiveRoute([]), []);
  assert.equal(groupConsecutiveRoute([upgrade('a', '현재', 1), upgrade('a', 1, 2)]).length, 2);
});

test('prerequisite bundles and changing scope remain in their original order', () => {
  const first = upgrade('a', 1, 2, { actions: [upgrade('support', 0, 1), upgrade('a', 1, 2)] });
  const route = [first, upgrade('a', 2, 3), upgrade('a', 3, 4, { scope: 'production' })];
  const grouped = groupConsecutiveRoute(route);
  assert.equal(grouped.length, 3);
  assert.deepEqual(grouped[0].actions, first.actions);
});

test('stable single action IDs group steps whose outer candidate IDs change', () => {
  const route = [1, 2, 3].map(from => upgrade(`existing:a:${from + 1}`, from, from + 1,
    { name: '강화 A', actions: [{ id: 'a', name: '강화 A', from, to: from + 1 }] }));
  const [group] = groupConsecutiveRoute(route);
  assert.equal(group.displaySteps.length, 3); assert.equal(group.actions[0].to, 4);
});

test('huge and multiple currency costs sum independently and unknown wait stays unknown', () => {
  const route = [1, 2].map(from => upgrade('a', from, from + 1, {
    costs: [{ resource: '1:0', amount: '1e500' }, { resource: 'ash', amount: '20' }],
    effortHoursText: '2e400', waitHoursText: from === 1 ? null : '3',
  }));
  const [group] = groupConsecutiveRoute(route);
  close(group.costs[0].amountLog10, 500 + Math.log10(2));
  close(10 ** group.costs[1].amountLog10, 40);
  close(logValue(group.effortHoursText), 400 + Math.log10(4));
  assert.equal(group.waitHoursText, null);
  const [known] = groupConsecutiveRoute(route.map(row => ({ ...row, waitHoursText: '3' })));
  close(logValue(known.waitHoursText), Math.log10(6));
});

test('blessing cards distinguish counts from huge vault effects without changing the route', () => {
  const step = upgrade('advanced:Destiny:2', 1.006895286957e26, 1.106895286957e26, { table: 'Destiny' });
  const before = structuredClone(step);
  assert.deepEqual(routePresentation(step), { change: '축복 1회', target: '1회', detail: '저장고 누적 효과: 1.007e26 → 1.107e26' });
  assert.deepEqual(step, before);
  const [merged] = groupConsecutiveRoute([step, { ...step, from: step.to, to: 1.206895286957e26 }]);
  assert.equal(routePresentation(merged).change, '축복 2회');
  assert.equal(routePresentation(upgrade('epic:1', 1, 4)).change, '1 → 4');
});
