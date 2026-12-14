export function remainingDistances(reverse, goals, n, allowed) {
  const D = new Int32Array(reverse.length).fill(-1);
  const queue = goals.slice();
  for (const s of goals) D[s] = 0;
  for (let i=0;i<queue.length;i++) {
    const s = queue[i];
    for (const p of reverse[s]) {
      if (D[p] >= 0 || (allowed && !allowed.has(p%n))) continue;
      D[p] = D[s]+1;
      queue.push(p);
    }
  }
  return D;
}
