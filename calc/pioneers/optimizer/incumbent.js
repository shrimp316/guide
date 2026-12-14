import { remainingDistances } from './bitmaskBfs.js';

// A feasible warm start only. No edges are removed from the MILP.
export function warmStart(g,mode,deadline) {
  const {n,sources,terminals,next,goals,reverse,D}=g;
  function routes(dist,allowed,order) {
    const used=new Set(terminals), paths=[];
    for (const i of order) {
      let s=sources[i];
      const path=[s];
      while (dist[s]>0) {
        let chosen;
        for (const t of next[s]) {
          if (dist[t]!==dist[s]-1 || (allowed && !allowed.has(t%n))) continue;
          chosen=t;
          if (used.has(t%n)) break;
        }
        if (chosen===undefined) return null;
        s=chosen;
        used.add(s%n);
        path.push(s%n);
      }
      paths[i]=path;
    }
    return {paths,used,length:paths.flat().length};
  }
  const order=sources.map((_,i)=>i);
  let best=routes(D,null,order);
  for (let i=0;i<sources.length && Date.now()<deadline;i++) {
    order.push(order.shift());
    const candidate=routes(D,null,order);
    if (candidate.used.size<best.used.size) best=candidate;
  }
  // Try different deletion orders over the entire grid. Restricting these
  // trials to shortest paths would miss detours that share a common trunk.
  const optional=Array.from({length:n},(_,i)=>i).filter(i=>!terminals.includes(i));
  // Grow a connected set from the nearest outstanding terminal. Deleting
  // off-tree cells first preserves useful shared paths and circle bypasses.
  const adjacent=Array.from({length:n},()=>new Set());
  if (mode==='min_area') next.forEach((edges,s)=>{
    for (const t of edges) {
      adjacent[s%n].add(t%n);
      adjacent[t%n].add(s%n);
    }
  });
  function backbone(start) {
    const tree=new Set([start]);
    while (terminals.some(v=>!tree.has(v))) {
      const queue=[...tree], parent=new Int32Array(n).fill(-1);
      for (const v of queue) parent[v]=v;
      for (let v of queue) {
        if (!tree.has(v) && terminals.includes(v)) {
          while (!tree.has(v)) { tree.add(v); v=parent[v]; }
          break;
        }
        for (const u of adjacent[v]) if (parent[u]===-1) {
          parent[u]=v;
          queue.push(u);
        }
      }
    }
    return tree;
  }
  let seed=12345;
  for (let trial=0;mode==='min_area' && trial<40 && Date.now()<deadline;trial++) {
    const allowed=new Set([...optional,...terminals]);
    for (let i=optional.length-1;i>0;i--) {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const j=seed%(i+1);
      [optional[i],optional[j]]=[optional[j],optional[i]];
    }
    const tree=backbone(terminals[trial%terminals.length]);
    optional.sort((a,b)=>Number(tree.has(a))-Number(tree.has(b)));
    let dist=D;
    for (const v of optional) {
      if (Date.now()>=deadline) break;
      allowed.delete(v);
      const d=remainingDistances(reverse,goals,n,allowed);
      if (sources.some(s=>d[s]<0)) allowed.add(v);
      else dist=d;
    }
    const candidate=routes(dist,allowed,order);
    if (candidate && (candidate.used.size<best.used.size ||
        (candidate.used.size===best.used.size && candidate.length<best.length))) best=candidate;
  }
  for (const cell of [...best.used]) {
    if (Date.now()>=deadline) break;
    if (terminals.includes(cell) || !best.used.has(cell)) continue;
    const allowed=new Set(best.used);
    allowed.delete(cell);
    const dist=remainingDistances(reverse,goals,n,allowed);
    if (sources.some(s=>dist[s]<0 || (mode==='min_distance' && dist[s]!==D[s]))) continue;
    const candidate=routes(dist,allowed,order);
    if (candidate) best=candidate;
  }
  return best.paths;
}
