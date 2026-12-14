import test from 'node:test';
import assert from 'node:assert/strict';
import { optimize } from '../../calc/pioneers/optimizer/index.js';
import { validateResult } from '../../calc/pioneers/optimizer/routeValidator.js';

function grid(width, height, mines, magic, blocked = []) {
  const points = (cells, prefix) => cells.map(([x, y], i) => ({ x, y, id: prefix + (i + 1) }));
  return { width, height, mines: points(mines, 'M'), magicCircles: points(magic, 'C'), blocked: points(blocked, 'B') };
}

function oracle({ width, height, mines, magicCircles, blocked }) {
  const cell = ({ x, y }) => y * width + x;
  const magic = magicCircles.map(cell);
  const fixed = new Set([...mines.map(cell), ...magic]);
  const free = Array.from({length: width * height}, (_, i) => i)
    .filter(i => !fixed.has(i) && !blocked.map(cell).includes(i));

  // Forward BFS with strings as sets, independent of the solver's reverse mask graph.
  function distance(start, allowed) {
    const queue = [[cell(start), '', 0]], seen = new Set();
    for (const [v, visited, steps] of queue) {
      if (visited.length === magic.length) return steps;
      for (const n of [v-width, v+width, v-1, v+1]) {
        if (!allowed.has(n) || Math.abs(v % width - n % width) + Math.abs(Math.floor(v / width) - Math.floor(n / width)) !== 1) continue;
        const circle = magic.indexOf(n);
        if (circle >= 0 && visited.includes(String(circle))) continue;
        const order = circle < 0 ? visited : visited + circle;
        const key = n + '/' + order;
        if (!seen.has(key)) {
          queue.push([n, order, steps + 1]);
          seen.add(key);
        }
      }
    }
    return Infinity;
  }

  const minima = mines.map(m => distance(m, new Set([...fixed, ...free])));
  let area = Infinity, total = Infinity, shortestArea = Infinity;
  for (let mask = 0; mask < 2 ** free.length; mask++) {
    const allowed = new Set([...fixed, ...free.filter((_, i) => mask & (1 << i))]);
    const ds = mines.map(m => distance(m, allowed));
    if (ds.includes(Infinity)) continue;
    const sum = ds.reduce((a, b) => a + b, 0);
    if (allowed.size < area || (allowed.size === area && sum < total)) {
      area = allowed.size;
      total = sum;
    }
    if (ds.every((d, i) => d === minima[i])) shortestArea = Math.min(shortestArea, allowed.size);
  }
  return { area, total, shortestArea, minima };
}

const key = p => p.x + ',' + p.y;
const edge = ([a, b]) => [key(a), key(b)].sort().join('|');

function checkPaths(q, result, expected) {
  assert.equal(result.verified, true);
  assert.equal(result.mineRoutes.length, q.mines.length);
  const tiles = new Set(), edges = new Set();
  const circles = new Map(q.magicCircles.map(c => [key(c), c.id]));
  let total = 0;
  q.mines.forEach((mine, i) => {
    const route = result.mineRoutes.find(r => r.mineId === mine.id);
    const path = route.path;
    assert.equal(key(path[0]), key(mine));
    const order = [];
    path.forEach((p, j) => {
      assert.ok(Number.isInteger(p.x) && Number.isInteger(p.y) && p.x >= 0 && p.x < q.width && p.y >= 0 && p.y < q.height);
      assert.ok(!q.blocked.some(b => key(b) === key(p)));
      if (j) {
        const prev = path[j - 1];
        assert.equal(Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y), 1);
        edges.add(edge([prev, p]));
      }
      tiles.add(key(p));
      if (circles.has(key(p))) order.push(circles.get(key(p)));
    });
    assert.equal(order.length, circles.size);
    assert.deepEqual(new Set(order), new Set(circles.values()));
    assert.deepEqual(route.magicVisitOrder, order);
    assert.ok(circles.has(key(path.at(-1))));
    assert.equal(route.distance, path.length - 1);
    assert.equal(route.minimumDistance, expected.minima[i]);
    assert.equal(route.extraDistance, route.distance - route.minimumDistance);
    if (result.mode === 'min_distance') assert.equal(route.extraDistance, 0);
    total += route.distance;
  });
  assert.deepEqual(new Set(result.occupiedTiles.map(key)), tiles);
  assert.deepEqual(new Set(result.edges.map(edge)), edges);
  assert.equal(result.occupiedTileCount, tiles.size);
  assert.equal(result.roadTileCount, tiles.size - q.mines.length - q.magicCircles.length);
  assert.equal(result.physicalEdgeCount, edges.size);
  assert.equal(result.totalDistance, total);
  assert.equal(result.minimumPossibleDistance, expected.minima.reduce((a, b) => a + b, 0));
  assert.equal(result.distanceOverhead, total - result.minimumPossibleDistance);
}

async function compare(q) {
  const expected = oracle(q);
  const results = [];
  for (const mode of ['min_area', 'min_distance']) {
    const r = await optimize({ ...q, mode, settings: { timeLimitSeconds: 10, allowedExtraDistance: 0 } });
    assert.equal(r.mode, mode);
    if (expected.area === Infinity) {
      assert.equal(r.status, 'infeasible');
      continue;
    }
    assert.equal(r.status, 'optimal', r.message ?? mode);
    checkPaths(q, r, expected);
    if (mode === 'min_area') {
      assert.equal(r.solver.secondaryOptimal, true);
      assert.equal(r.occupiedTileCount, expected.area);
      assert.equal(r.totalDistance, expected.total);
    } else assert.equal(r.occupiedTileCount, expected.shortestArea);
    results.push(r);
  }
  if (results.length) {
    const [a, b] = results;
    assert.ok(a.occupiedTileCount <= b.occupiedTileCount);
    assert.ok(b.totalDistance <= a.totalDistance);
  }
  return results;
}

test('one mine stops at the circle without returning', async () => {
  const [a] = await compare(grid(3, 1, [[0,0]], [[2,0]]));
  assert.equal(a.totalDistance, 2);
});

test('shared roads can cross other mines', async () => {
  const [a] = await compare(grid(5, 1, [[0,0],[1,0]], [[4,0]]));
  assert.equal(a.roadTileCount, 2);
  assert.equal(a.physicalEdgeCount, 4);
});

test('visit order affects length, input order does not dictate traversal', async () => {
  const [, b] = await compare(grid(4, 2, [[0,0]], [[3,0],[0,1]]));
  assert.deepEqual(b.mineRoutes[0].magicVisitOrder, ['C2', 'C1']);
});

const fork = [[0,0],[2,0]];
test('a required second visit to a circle makes a connected map infeasible', () =>
  compare(grid(3, 2, [[1,0]], [[0,1],[1,1],[2,1]], fork)));
test('an ordinary junction can be revisited in the opposite direction', async () => {
  const [a] = await compare(grid(3, 2, [[1,0]], [[0,1],[2,1]], fork));
  assert.equal(a.totalDistance, 4);
  assert.equal(a.physicalEdgeCount, 3);
});
test('blocked cells can disconnect a goal', () => compare(grid(3, 1, [[0,0]], [[2,0]], [[1,0]])));
test('equally short routes share one tile instead of two', async () => {
  const [, b] = await compare(grid(3, 2, [[0,0],[2,0]], [[1,1]]));
  assert.equal(b.roadTileCount, 1);
});

const tradeoff = grid(3, 3, [[2,0],[0,2],[0,1]], [[2,1],[2,2]]);
test('one extra step saves a tile only in min_area', async () => {
  const [a, b] = await compare(tradeoff);
  assert.deepEqual([a.occupiedTileCount, a.totalDistance, b.occupiedTileCount, b.totalDistance], [6,9,7,8]);
});

test('expired deadline never reports optimal', async () => {
  for (const mode of ['min_area','min_distance']) {
    const r = await optimize({ ...tradeoff, mode, settings: { timeLimitSeconds: 0 } });
    assert.equal(r.status, 'timeout');
    if (r.verified) checkPaths(tradeoff, r, oracle(tradeoff));
  }
});

test('verification rejects corrupt paths and independently recomputes reported metrics', async () => {
  const request = { ...tradeoff, mode: 'min_distance' };
  const valid = await optimize(request);
  assert.equal(valid.status, 'optimal');
  assert.doesNotThrow(() => validateResult(request, valid));
  for (const mutate of [
    r => r.mineRoutes.pop(),
    r => r.mineRoutes[0].path.splice(1, 1),
    r => r.mineRoutes[0].path.push(...r.mineRoutes[0].path.slice(-2).reverse()),
    r => r.mineRoutes[0].minimumDistance++,
    r => r.totalDistance++,
    r => r.occupiedTileCount++,
    r => r.physicalEdgeCount++,
    r => r.edges.pop(),
  ]) {
    const broken = structuredClone(valid);
    mutate(broken);
    assert.throws(() => validateResult(request, broken));
  }
});
