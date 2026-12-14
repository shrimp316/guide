import { normalize } from './types.js';
import { buildGraph } from './graphBuilder.js';
import { measure } from './resultMetrics.js';

function check(value) {
  if (!value) throw Error('경로 또는 집계 검증에 실패했습니다.');
}
export function validateResult(request,result) {
  const m = normalize(request);
  const {mines,circles,width,height,blocked,mode} = m;
  check(result.mode===mode && ['optimal','feasible','timeout'].includes(result.status));
  check(result.mineRoutes.length===mines.length);
  const magic = new Set(circles.map(c=>c.cell));
  const {D} = buildGraph(m);
  const minima = mines.map(t=>D[t.cell]);
  const paths = result.mineRoutes.map(({path,mineId},i)=>{
    check(mineId===mines[i].id && minima[i]>=0);
    const visited = new Set();
    const cells = path.map(({x,y},j)=>{
      check(Number.isInteger(x) && Number.isInteger(y) && x>=0 && y>=0 && x<width && y<height);
      const v=y*width+x;
      check(!blocked.has(v));
      check(j ? Math.abs(x-path[j-1].x)+Math.abs(y-path[j-1].y)===1 : v===mines[i].cell);
      if (magic.has(v)) {
        check(!visited.has(v));
        visited.add(v);
      }
      return v;
    });
    check(visited.size===magic.size && magic.has(cells.at(-1)));
    if (mode==='min_distance') check(cells.length-1===minima[i]);
    return cells;
  });
  for (const [key,value] of Object.entries(measure(m,paths,minima)))
    check(JSON.stringify(value)===JSON.stringify(result[key]));
  if (result.primaryArea != null) check(result.primaryArea===result.occupiedTileCount);
  if (result.status==='optimal') {
    check(result.solver.objective===(mode==='min_area' ? result.totalDistance : result.occupiedTileCount));
    if (mode==='min_area') check(result.solver.secondaryOptimal && result.primaryArea===result.occupiedTileCount);
  }
  return true;
}
