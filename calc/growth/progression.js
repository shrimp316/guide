// Classification is separate from ranking: a large gain need not be efficient.
export function classifyGoal(goal, spikeMultiplier = 10) {
  if (!Number.isFinite(spikeMultiplier) || spikeMultiplier <= 1) throw new Error('큰 상승 기준은 1배보다 커야 합니다.');
  return {
    unlock: Boolean(goal.hasPrerequisites || goal.unlocks?.length),
    spike: goal.logGain + 1e-12 >= Math.log10(spikeMultiplier),
    milestone: Boolean(goal.rewards?.length),
    withinBudget: goal.withinBudget !== false,
  };
}
const unique = rows => [...new Map(rows.map(row => [row.id, rows.find(first => first.id === row.id)])).values()];
const scoreOrder = (a,b) => (a.score === b.score ? 0 : a.score > b.score ? -1 : 1) || b.logGain - a.logGain || a.id.localeCompare(b.id);

export function buildProgressionBoard(result, spikeMultiplier = 10) {
  const all = (result.initialCandidates || result.initialRanking).map(goal => ({ ...goal, classification: classifyGoal(goal, spikeMultiplier) }));
  const comparable = all.filter(goal => goal.comparison !== 'parallel');
  const parallel = unique(all.filter(goal => goal.comparison === 'parallel').sort((a,b) => a.id.localeCompare(b.id) || a.to - b.to));
  const efficient = [...comparable].sort(scoreOrder);
  const ready = unique(efficient.filter(goal => goal.classification.withinBudget && !goal.hasPrerequisites)).slice(0,3);
  const unlock = unique(efficient.filter(goal => goal.classification.unlock));
  const spikes = unique(comparable.filter(goal => goal.classification.spike).sort((a,b) => b.logGain - a.logGain || scoreOrder(a,b)));
  const readyIds = new Set(ready.map(goal => goal.id));
  const later = unique(efficient.filter(goal => !goal.classification.withinBudget || (!readyIds.has(goal.id) && !goal.classification.unlock)));
  return { ready, unlock, spikes, later, parallel, threshold: spikeMultiplier, totalCandidates: all.length };
}
