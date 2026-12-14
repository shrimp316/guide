export function shortestPathDag(next,D) {
  return next.map((edges,s) => edges.filter(t => D[t] === D[s]-1));
}
