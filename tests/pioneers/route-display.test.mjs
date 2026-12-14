import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateMaps } from '../../calc/pioneers/model.js';
import { renderMap } from '../../calc/pioneers/render-map.js';
import { labelPoint, mapRequest, routeOverlay } from '../../calc/pioneers/optimizer/routeRendererAdapter.js';

const json = name => JSON.parse(readFileSync(new URL('../../calc/' + name, import.meta.url)));
const maps = generateMaps(json('new-world/data.json'), json('pioneers/fallback.json').events[0]);

test('season controls retain map geometry and JSON when routes are generated', () => {
  for (const map of maps) {
    const saved = JSON.stringify(map);
    const request = mapRequest(map, 'min_area');
    const svg = renderMap(map, '시즌');
    assert.equal(request.mines.length, [6,10,12][map.Difficulty]);
    assert.equal(request.magicCircles.length, [2,5,6][map.Difficulty]);
    assert.ok(request.mines.some(p => p.y * map.Size + p.x === map.StartCell));
    assert.deepEqual(request.blocked, []);
    assert.equal(svg.match(/data-cell="/g).length, map.Size ** 2);
    assert.match(svg, /show-coordinates/);
    assert.match(svg, /show-fog/);
    assert.match(svg, /plain-label/);
    assert.equal(JSON.stringify(map), saved);
  }
});

test('overlay uses SVG tile centers and selected visit order even on a shared segment', () => {
  const a={x:0,y:12,id:'M01'}, b={x:1,y:12,id:'C01'}, c={x:1,y:11,id:'C02'};
  const request={mines:[a],magicCircles:[c,b]};
  const result={edges:[[a,b],[b,c]]};
  const route={mineId:a.id,path:[a,b,c],magicVisitOrder:['C01','C02']};
  const all = routeOverlay(request, result);
  const one = routeOverlay(request, result, route);
  assert.equal(labelPoint(a, 13), '(1, 1)');
  assert.match(all, /M55,727L111,727M111,727L111,671/);
  assert.match(all, /pointer-events="none"/);
  assert.match(one, /M55,727L111,727L111,671/);
  assert.match(one, /x="111" y="733"[^>]*>1<\/text>/);
  assert.match(one, /x="111" y="677"[^>]*>2<\/text>/);
});
