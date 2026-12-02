import { formatLog, logValue } from './engine.js';

function addLogs(a, b) {
  if (a === -Infinity) return b;
  if (b === -Infinity) return a;
  const hi = Math.max(a, b);
  return hi + Math.log1p(10 ** (Math.min(a, b) - hi)) / Math.LN10;
}
function sumTimes(steps, key) {
  if (steps.every(step => step[key] === undefined)) return undefined;
  const logs = steps.map(step => logValue(step[key]));
  if (logs.some(value => value === null)) return null;
  const total = logs.reduce(addLogs, -Infinity);
  if (total === -Infinity) return '0';
  const exponent = Math.floor(total);
  return `${10 ** (total - exponent)}e${exponent}`;
}
function singleAction(step) {
  if (step.actions?.length > 1) return null;
  return step.actions?.[0] || step;
}
export function canCombineRouteSteps(previous, next) {
  const a = singleAction(previous), b = singleAction(next);
  const aId = previous.actions?.length ? a?.id : previous.targetId || a?.id;
  const bId = next.actions?.length ? b?.id : next.targetId || b?.id;
  if (!a || !b || !aId || aId !== bId) return false;
  if (![previous.from, previous.to, next.from, next.to].every(Number.isFinite)
    || previous.to !== next.from || previous.from >= previous.to || next.from >= next.to) return false;
  return ['name', 'contentId', 'family', 'objective', 'context', 'scope', 'comparisonBasis', 'currency', 'note'].every(key => previous[key] === next[key])
    && a.phase === b.phase;
}

// Display only: preserve the simulated purchases, their order and their totals.
// Prerequisite bundles stay separate because their actions may interleave targets.
export function groupConsecutiveRoute(route = []) {
  const groups = [];
  for (const step of route) {
    const last = groups.at(-1);
    if (last && canCombineRouteSteps(last.at(-1), step)) last.push(step);
    else groups.push([step]);
  }
  return groups.map(steps => {
    const first = steps[0], last = steps.at(-1);
    if (steps.length === 1) return { ...first, displaySteps: steps };
    const costs = new Map();
    for (const step of steps) for (const cost of step.costs || []) {
      const value = cost.amountLog10 ?? cost.amountLog ?? logValue(cost.amount);
      const previous = costs.get(cost.resource);
      const total = value === null || previous?.amountLog10 === null ? null : addLogs(previous?.amountLog10 ?? -Infinity, value);
      costs.set(cost.resource, { resource: cost.resource, amountLog10: total });
    }
    const action = singleAction(first);
    const gemMaterials = new Map(), forgeCrafts = {}, forgeRequirements = {};
    for (const step of steps) {
      for (const material of step.gemMaterials || []) {
        const previous = gemMaterials.get(material.resource);
        gemMaterials.set(material.resource, { ...material, amountLog10: addLogs(previous?.amountLog10 ?? -Infinity, material.amountLog10) });
      }
      for (const [id, count] of Object.entries(step.forgeCrafts || {})) forgeCrafts[id] = (forgeCrafts[id] || 0) + count;
      for (const [key, count] of Object.entries(step.forgeRequirements || {})) forgeRequirements[key] = (forgeRequirements[key] || 0) + count;
    }
    const merged = { ...first, from: first.from, to: last.to, displaySteps: steps,
      gainLog10: steps.reduce((sum, step) => sum + (step.gainLog10 ?? step.logGain), 0),
      costs: [...costs.values()],
      effortHoursText: sumTimes(steps, 'effortHoursText'), waitHoursText: sumTimes(steps, 'waitHoursText'),
      actions: [{ ...action, from: first.from, to: last.to }],
      gemMaterials: [...gemMaterials.values()], forgeCrafts, forgeRequirements,
    };
    // A single merged action must show the whole interval's effect as well.
    merged.actions[0].gainLog10 = merged.gainLog10;
    return merged;
  });
}

// Vault totals are effects, not levels. Keep their numeric values in the
// simulation and show the number of blessings in this recommended interval.
export function routePresentation(step) {
  if (step.table === 'Destiny') {
    const count = step.displaySteps?.length || 1;
    return { change: `축복 ${count}회`, target: `${count}회`,
      detail: `저장고 누적 효과: ${formatLog(logValue(step.from))} → ${formatLog(logValue(step.to))}` };
  }
  return { change: `${step.from ?? '현재'} → ${step.to ?? '다음'}`, target: `→ ${step.to ?? '다음'}` };
}
