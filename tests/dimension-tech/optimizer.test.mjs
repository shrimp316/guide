import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { evaluateSelection, optimizeSelection } from '../../calc/dimension-tech/optimizer.js';
import { loadData, validateSelection } from '../../calc/dimension-tech/engine.js';

const data = JSON.parse(await readFile(new URL('../../calc/dimension-tech/data.json', import.meta.url), 'utf8'));
await loadData(data);
const sampleRaw = Buffer.from('effd7cffff3ff8bfff3ff8fff3ff3f', 'hex');
const sample = data.nodes.filter(n => n.circle && sampleRaw[n.circle * (n.circle - 1) / 2 + Math.floor((n.number - 1) / 8)] & (1 << ((n.number - 1) % 8))).map(n => n.id);

test('milestone count follows expansion flags and restores threshold rewards', () => {
  const expansion = data.nodes.filter(n => n.expansion).slice(0, 6);
  const a = evaluateSelection(data, expansion.map(n => n.id));
  assert.equal(a.milestonePoints, 6);
  assert.equal(a.activeMilestones.length, data.milestones.filter(m => m.level <= 6).length);
  assert.equal(a.nextMilestone.level, 7);
  const b = evaluateSelection(data, expansion.slice(0, 5).map(n => n.id));
  assert.equal(b.milestonePoints, 5);
  assert.equal(b.activeMilestones.length, 5);
});

test('main excludes expansion direct effect; dive includes it', () => {
  const main = evaluateSelection(data, [16536], { mode: 'main', objective: 'gold' });
  const dive = evaluateSelection(data, [16536], { mode: 'dive', objective: 'gold' });
  assert.equal(main.milestonePoints, 1);
  assert.ok(Math.abs(dive.score / main.score - 8) < 1e-8);
});

test('native Percent effects compound individually with milestone rewards', () => {
  // Gold +500% (16101) and +100% (16202) are 6 * 2, not 1 + 600%.
  const base = evaluateSelection(data, [16101, 16202], { mode: 'main', objective: 'gold' });
  assert.ok(Math.abs(base.score - 12) < 1e-10);
  // First expanded node unlocks milestone 1: Gold +1000%, another factor 11.
  const milestone = evaluateSelection(data, [16101, 16202, 16536], { mode: 'main', objective: 'gold' });
  assert.ok(Math.abs(milestone.score - 132) < 1e-10);
});

test('recommendations satisfy independently implemented activation constraints', () => {
  for (const mode of ['main', 'dive']) {
    for (const objective of ['damage', 'gold', 'energy']) {
      const result = optimizeSelection(data, { mode, objective, budget: 100, seedIds: sample });
      assert.equal(result.valid, true);
      assert.equal(result.ids.length, 100);
      assert.equal(validateSelection(result.ids, 100).valid, true);
      assert.ok(result.evaluation.score >= result.baseline.score * (1 - 1e-10));
      assert.ok(Number.isFinite(result.evaluation.logScore));
    }
  }
});

test('low budgets never bypass 24-tech expansion requirement', () => {
  for (const budget of [0, 1, 23, 24, 25]) {
    const result = optimizeSelection(data, { budget, mode: 'main' });
    assert.ok(result.ids.length <= budget);
    assert.equal(validateSelection(result.ids, budget).valid, true);
    if (budget <= 24) assert.equal(result.evaluation.milestonePoints, 0);
  }
});

test('locked nodes preserved and invalid parameters rejected', () => {
  const result = optimizeSelection(data, { budget: 100, lockedIds: [16105, 16540] });
  assert.ok(result.ids.includes(16105));
  assert.ok(result.ids.includes(16540));
  assert.equal(validateSelection(result.ids, 100).valid, true);
  assert.throws(() => optimizeSelection(data, { budget: 101 }));
  assert.throws(() => optimizeSelection(data, { lockedIds: [12345] }));
  assert.throws(() => evaluateSelection(data, [12345]));
});
