import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { generateMaps } from '../../calc/pioneers/model.js';
import { takeSpacedCells } from '../../calc/new-world/engine/pioneers_map.js';

const data = JSON.parse(readFileSync(new URL('../../calc/new-world/data.json', import.meta.url)));
// Season 7 production snapshot and an independent build 10687 reconstruction
// for a synthetic season 8 using the same seed and dates.
const snapshots = {
  7: [
    'cc3df813092b8888f5b46cc3793a8f1349d59dd01a6673ce5ee54e10bf472c65',
    '7b80180a939f78da9bbfdc645e6f0a7130b83f16d740cc83efc1410cff03b039',
    '701b292be31aa4c96ac75cd892c3fac825d743c55da7c3870e4b7d1866ec476a',
  ],
  8: [
    'e1d2521b1ce49ebde1ce6897b083835804b9d97e3ec66840de5d1b3121c2fad9',
    '653fb94696dd2e4ff6ab61a9dff91be67fb832e701f2773f72773bc8c1d7c153',
    'a4a63610ea366e921d7417e1c0dd0564ef1b8361b177bb45e4a7f0185a9ac102',
  ],
};

for (const Number of [7, 8]) {
  test('season ' + Number + ' matches all three reference layouts', () => {
    const maps = generateMaps(data, {Number, Seed:859790154, startAt:'2026-12-12T15:00:00Z', endAt:'2026-12-18T14:59:59Z'});
    assert.deepEqual(maps.map(map => {
      const cells = map.Tiles.map(t => [t.Terrain, t.OreId, t.ForestType, t.Revealed]);
      return createHash('sha256').update(JSON.stringify(cells)).digest('hex');
    }), snapshots[Number]);
  });
}

test('failed distance 4 restarts at distance 3 with the original candidates', () => {
  const candidates = [3,4,6,1], occupied = [0];
  takeSpacedCells(candidates, occupied, 7, 2);
  assert.deepEqual(occupied, [0,3,6]);
  assert.deepEqual(candidates, [4,1]);
});

test('farthest fallback preserves candidate order for ties', () => {
  const candidates = [2,1,3], occupied = [0];
  takeSpacedCells(candidates, occupied, 4, 3);
  assert.deepEqual(occupied, [0,3,2,1]);
  assert.deepEqual(candidates, []);
});
