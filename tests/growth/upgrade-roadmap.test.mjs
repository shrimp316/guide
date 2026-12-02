import test from 'node:test';
import assert from 'node:assert/strict';
import { routeTiles, rankingTileGroups } from '../../calc/growth/upgrade-roadmap.js';

test('roadmap keeps route and prerequisite order, including repeated later investments', () => {
  const route = [
    { id: 'forbidden:1', order: 1, actions: [
      { id: 'archive:codex', name: '코덱스', from: 1, to: 2 },
      { id: 'library-fill:1', name: '서재', from: 100, to: 200 },
      { id: 'forbidden:1', name: '금서', from: 0, to: 1 },
    ] },
    { id: 'library-fill:1', order: 2, actions: [{ id: 'library-fill:1', name: '서재', from: 200, to: 250 }] },
  ];
  const original = structuredClone(route);
  const tiles = routeTiles(route);
  assert.deepEqual(tiles.map(row => [row.id, row.to, row.number]), [
    ['archive:codex', 2, 1], ['library-fill:1', 200, 2], ['forbidden:1', 1, 3], ['library-fill:1', 250, 4],
  ]);
  assert.deepEqual(tiles.map(row => row.phase), ['선행 준비', '선행 준비', '목표 강화', '목표 강화']);
  assert.deepEqual(tiles.map(row => row.detailId), ['growth-route-detail-0', 'growth-route-detail-0', 'growth-route-detail-0', 'growth-route-detail-1']);
  assert.deepEqual(route, original);
  assert.deepEqual(routeTiles([]), []);
});

test('efficiency tiles preserve comparison groups and omit unranked candidates', () => {
  const rows = [
    { id: 'a', group: 'current:currency:Gem', scoreLog: 2, to: 8 },
    { id: 'b', group: 'current:currency:Gem', scoreLog: 1, to: 20 },
    { id: 'c', group: 'current:legacy-power:time', scoreLog: 3, to: 1 },
    { id: 'd', group: 'unranked', scoreLog: null, to: 1 },
    { id: 'e', group: 'current:time', scoreLog: null, to: 1 },
  ];
  const original = structuredClone(rows);
  const groups = rankingTileGroups(rows);
  assert.deepEqual([...groups.keys()], ['current:currency:Gem', 'current:legacy-power:time']);
  assert.deepEqual([...groups.values()].map(group => group.map(row => [row.id, row.number, row.detailId])), [
    [['a', 1, 'spec-result-detail-0'], ['b', 2, 'spec-result-detail-1']], [['c', 1, 'spec-result-detail-2']],
  ]);
  assert.ok([...groups.values()].flat().every(row => row.phase === '효율 순위'));
  assert.deepEqual(rows, original);
  assert.equal(rankingTileGroups([]).size, 0);
});
