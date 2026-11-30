import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { evaluateUnlocks } from '../../calc/growth/unlock-state.js';

const data = JSON.parse(await readFile(new URL('../../calc/growth/unlock-data.json', import.meta.url)));
const get = (snapshot, id) => evaluateUnlocks(snapshot, data).find(row => row.id === id);

test('current master rank fixtures and unique content identifiers', () => {
  assert.equal(new Set(data.contents.map(row => row.id)).size, data.contents.length);
  for (const [id, rank] of Object.entries({forge:22, divine_beast_surge:33, dimensional_archive:51, nexus:53, challenge_dive:55, ragnarok:58, dimensional_archive_expansion:64, singularity_expansion:78})) {
    assert.equal(data.contents.find(row => row.id === id).conditions[0].target, rank);
  }
});

test('missing or malformed sparse fields never become zero or false', () => {
  for (const snapshot of [{}, {u:[]}, {r:{rank_max:{}}}, {r:{rank_max:{n:null}}}, {r:{rank_max:{n:'79'}}}, {r:{rank_max:{n:NaN}}}]) {
    assert.equal(get(snapshot, 'forge').status, 'unknown');
    assert.equal(get(snapshot, 'forge').conditions[0].remaining, null);
  }
});

test('known unmet gate gives precise remaining amount, met gate alone stays unknown', () => {
  const below = get({r:{rank_max:{n:21}}}, 'forge');
  assert.equal(below.status, 'locked');
  assert.equal(below.conditions[0].remaining, 1);
  const reached = get({u:[],r:{rank_max:{n:22}}}, 'forge');
  assert.equal(reached.status, 'unknown');
  assert.equal(reached.prerequisitesMet, true);
  assert.equal(reached.costKnown, false);
});

test('positive completion wins over missing or stale rank; x is separate from u', () => {
  assert.equal(get({u:['forge'],r:{rank_max:{n:1}}}, 'forge').status, 'unlocked');
  assert.equal(get({x:['sigma']}, 'sigma').status, 'unlocked');
  assert.equal(get({u:['sigma']}, 'sigma').status, 'unknown');
  assert.equal(get({x:[]}, 'sigma').status, 'unknown');
});
