import { tileSize, mapPadding } from '../render-map.js';

export function mapRequest(map, mode) {
  const points = (terrain, prefix) => map.Tiles.filter(t => t.Terrain === terrain)
    .map(({ X, Y }, i) => ({ x: X, y: Y, id: prefix + String(i+1).padStart(2, '0') }));
  return {
    mode, width: map.Size, height: map.Size,
    mines: points(1, 'M'), magicCircles: points(3, 'C'),
    // The season generator has no impassable terrain. Forests can be cleared.
    blocked: [],
    settings: { exactMagicVisit: true, allowBidirectional: true, allowMineTraversal: true,
      returnRequired: false, considerTreeRemovalCost: false, allowedExtraDistance: 0, timeLimitSeconds: 60 },
  };
}

export const labelPoint = (p, height) => `(${p.x+1}, ${height-p.y})`;
const center = n => mapPadding + (Number(n) + 0.5) * tileSize;
const point = p => `${center(p.x)},${center(p.y)}`;

export function routeOverlay(request, result, route) {
  const lines = result.edges.map(([a, b]) => `M${point(a)}L${point(b)}`).join('');
  const strokes = d => `<path d="${d}" stroke="#342c17" stroke-width="11"/><path d="${d}" stroke="#ffdb35" stroke-width="7"/>`;
  const circle = (p, color, radius) => `<circle cx="${center(p.x)}" cy="${center(p.y)}" r="${radius}" stroke="${color}" stroke-width="5" fill="#12282099"/>`;
  const mines = request.mines.map(p => circle(p, '#82dcff', route?.mineId === p.id ? 23 : 14)).join('');
  const magic = request.magicCircles.map(p => {
    const num = route ? route.magicVisitOrder.indexOf(p.id) + 1 : '';
    return circle(p, '#ff93c7', 15) + (num ? `<text x="${center(p.x)}" y="${center(p.y)+6}" text-anchor="middle" font-size="18" font-weight="bold" fill="white">${num}</text>` : '');
  }).join('');
  const path = route ? strokes('M' + route.path.map(point).join('L')) : '';
  return `<g class="route-overlay" pointer-events="none" aria-hidden="true" fill="none" stroke-linecap="round" stroke-linejoin="round"><g opacity="${route ? .2 : 1}">${strokes(lines)}</g>${path}${mines}${magic}</g>`;
}
