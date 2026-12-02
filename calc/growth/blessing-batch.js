// All skipped blessings beat the CURRENT competing score. The main-world gem
// builder guarantees that other candidates do not improve during these global
// blessings. Leave the boundary purchase for an ordinary complete rebuild.
export function blessingBatchCounts(blessings, competitor) {
  if (!competitor || !Number.isFinite(competitor.scoreLog)) return [];
  const counts = [];
  for (const row of blessings) {
    const q = row.blessing?.q;
    if (!(q > 0) || !Number.isFinite(q) || !Number.isFinite(row.costLog)) return [];
    const targetGain = 10 ** (competitor.scoreLog + row.costLog);
    const boundary = 1 / Math.expm1(targetGain * Math.LN10);
    // Round down and keep a small relative safety margin near score ties.
    const count = Math.max(0, Math.min(1e12, Math.floor(boundary - q - Math.max(1e-7, Math.abs(boundary) * 1e-12))));
    if (count) counts.push({ row, count });
  }
  return counts.reduce((sum, row) => sum + row.count, 0) >= 2 ? counts : [];
}
