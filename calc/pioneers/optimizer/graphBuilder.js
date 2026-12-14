import { remainingDistances } from './bitmaskBfs.js';
import { shortestPathDag } from './shortestPathDag.js';

export function buildGraph({width,height,n,mines,circles,blocked,mode}) {
  const full = (1<<circles.length)-1;
  const bit = new Int32Array(n);
  circles.forEach(({cell},i)=>bit[cell]=1<<i);
  const sources = mines.map(t=>t.cell);
  const terminals = [...sources,...circles.map(t=>t.cell)];
  const size = n*(full+1);
  const next = Array.from({length:size},()=>[]);
  const reverse = Array.from({length:size},()=>[]);
  const queue = sources.slice(), seen = new Uint8Array(size), goals = [];
  for (const s of sources) seen[s]=1;
  for (let i=0;i<queue.length;i++) {
    const s = queue[i], v = s%n, mask = Math.floor(s/n);
    if (mask===full) { goals.push(s); continue; }
    const x=v%width, y=Math.floor(v/width);
    for (const u of [x>0?v-1:-1,x+1<width?v+1:-1,y>0?v-width:-1,y+1<height?v+width:-1]) {
      if (u<0 || blocked.has(u) || (mask&bit[u])) continue;
      const t = (mask|bit[u])*n+u;
      next[s].push(t);
      reverse[t].push(s);
      if (!seen[t]) { seen[t]=1; queue.push(t); }
    }
  }
  const D = remainingDistances(reverse,goals,n);
  const edges = mode==='min_distance' ? shortestPathDag(next,D) : next;
  const active = new Set(sources);
  for (const s of active) {
    edges[s] = edges[s].filter(t=>D[t]>=0);
    for (const t of edges[s]) active.add(t);
  }
  for (const s of queue) if (!active.has(s)) edges[s]=[];
  return {n,sources,terminals,next:edges,reverse,goals:goals.filter(s=>active.has(s)),D};
}
