import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { getMainBuildPlan, BASE_IMAGE_IDS, OUTER_INVESTMENT_IDS } from '../../calc/dimension-tech/main-build.js';
import { loadData, initCodec, validateSelection, encodeCode, decodeCode } from '../../calc/dimension-tech/engine.js';

const data = JSON.parse(await readFile(new URL('../../calc/dimension-tech/data.json', import.meta.url), 'utf8'));
await loadData(data);
await initCodec(await readFile(new URL('../../calc/dimension-tech/vendor/package/pkg.web/brotli_wasm_bg.wasm', import.meta.url)));

test('base IDs match the supplied screenshot number positions, including 35 and 40', () => {
  // Independently transcribed image grid, cropped to source coordinates x/y 2..8.
  const imageGrid = [
    [24, null, 39, 17, 18, 19, 20],
    [23, 31, 41, 11, null, 33, 21],
    [22, 37, 4, 6, 7, 38, 40],
    [3, 2, 1, null, 8, 9, 34],
    [12, 13, 5, null, 10, 25, 26],
    [14, 32, null, null, null, 28, 27],
    [15, 16, 35, 36, null, 29, 30],
  ];
  const coords = new Map(data.nodes.map(n => [`${n.x},${n.y}`, n.id]));
  imageGrid.forEach((row, y) => row.forEach((number, x) => {
    if (number !== null) assert.equal(BASE_IMAGE_IDS[number - 1], coords.get(`${x + 2},${y + 2}`), `image number ${number}`);
  }));
});

test('before follows all 41 screenshot labels and preserves excess budget', () => {
  for (let budget = 0; budget <= 100; budget++) {
    const plan = getMainBuildPlan(data, { stage: 'before', budget });
    assert.deepEqual(plan.ids, BASE_IMAGE_IDS.slice(0, budget));
    assert.equal(plan.allocatedPoints, Math.min(41, budget));
    assert.equal(plan.remainingPoints, Math.max(0, budget - 41));
    assert.equal(plan.maxPoints, 41);
    assert.equal(validateSelection(plan.ids, budget).valid, true);
    assert.equal(plan.orderedSteps.length, 41);
    assert.equal(plan.milestonePoints, 0);
  }
});

test('after approved phase boundaries distinguish image numbers from investment steps', () => {
  const plan = getMainBuildPlan(data, { stage: 'after', budget: 100 });
  assert.deepEqual(plan.phases.map(p => [p.fromStep, p.toStep, p.count]), [[1, 24, 24], [25, 26, 2], [27, 85, 59], [86, 100, 15]]);
  assert.equal(plan.orderedSteps[24].imageNumber, 35);
  assert.equal(plan.orderedSteps[25].imageNumber, 40);
  assert.equal(plan.orderedSteps[26].imageNumber, null);
  assert.equal(plan.orderedSteps[26].outerNumber, 1);
  assert.equal(plan.orderedSteps[84].outerNumber, 59);
  assert.equal(new Set(plan.ids).size, 100);
  assert.deepEqual(plan.orderedSteps.filter(s => s.group === 'base').map(s => s.imageNumber).sort((a, b) => a - b), Array.from({ length: 41 }, (_, i) => i + 1));
  assert.equal(plan.complete, true);
  assert.equal(plan.nextStep, null);
});

test('all 100 after prefixes activate in sequence and export/import without selection changes', async () => {
  for (let budget = 1; budget <= 100; budget++) {
    const plan = getMainBuildPlan(data, { stage: 'after', budget });
    assert.equal(plan.ids.length, budget);
    assert.equal(plan.remainingPoints, 0);
    const validation = validateSelection(plan.ids, budget);
    assert.equal(validation.valid, true, `budget ${budget}`);
    assert.deepEqual(validation.activationOrder, plan.ids, `native activation order at ${budget}`);
    const decoded = await decodeCode(await encodeCode(plan.ids, `메인 ${budget}`));
    assert.deepEqual(decoded.ids, [...plan.ids].sort((a, b) => a - b));
  }
});

test('important budgets follow 24+2+59+15 rather than silently forcing unreachable outer nodes', () => {
  const cases = [[24, 24, 0], [25, 25, 0], [26, 26, 0], [27, 26, 1], [85, 26, 59], [100, 41, 59]];
  for (const [budget, baseCount, outerCount] of cases) {
    const plan = getMainBuildPlan(data, { stage: 'after', budget });
    assert.equal(plan.orderedSteps.filter(s => s.allocated && s.group === 'base').length, baseCount);
    assert.equal(plan.milestonePoints, outerCount);
  }
  assert.equal(OUTER_INVESTMENT_IDS.length, 59);
  assert.throws(() => getMainBuildPlan(data, { stage: 'unknown' }));
  assert.throws(() => getMainBuildPlan(data, { budget: 101 }));
  assert.throws(() => getMainBuildPlan(data, { budget: 2.5 }));
});
