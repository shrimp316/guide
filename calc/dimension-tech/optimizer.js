// Static-data recommendation model. This is not a full combat simulator.
const cache = new WeakMap();
const objectives = { damage: 'AllWeaponDmg', gold: 'Gold', energy: 'DStone' };
export const MODEL_NOTE = '선택 기술과 마일스톤의 해당 능력치만 비교하는 지표입니다. 각 +p%는 (1+p/100)배로 각각 곱하며 ×·÷ 효과도 반영합니다. 다른 성장 요소·공격 속도·치명타·현재 계정 보너스는 제외하며 실제 DPS나 전역 최적을 보장하지 않습니다.';

function graph(data) {
  if (cache.has(data)) return cache.get(data);
  const nodes = data.nodes.filter(n => n.circle > 0);
  const byId = new Map(nodes.map(n => [n.id, n]));
  const positions = new Map(nodes.map(n => [`${n.x},${n.y}`, n.id]));
  const edges = new Map(nodes.map(n => [n.id, [
    ['left', -1, 0], ['right', 1, 0], ['up', 0, -1], ['down', 0, 1],
  ].filter(([direction]) => n[direction]).map(([, dx, dy]) => positions.get(`${n.x + dx},${n.y + dy}`)).filter(Boolean)]));
  const result = { nodes, byId, edges, roots: nodes.filter(n => n.circle === 1 && n.number % 2 === 1).map(n => n.id), threshold: data.metadata.expansionThreshold ?? 24 };
  cache.set(data, result);
  return result;
}

function normalize(ids) { return [...new Set(Array.from(ids || [], Number))].filter(id => id !== 16001); }

function valid(g, ids, budget) {
  if (ids.size > budget || [...ids].some(id => !g.byId.has(id))) return false;
  const active = new Set();
  const pending = new Set(ids);
  const frontier = new Set(g.roots);
  let progress = true;
  while (progress) {
    progress = false;
    for (const id of pending) {
      if (!frontier.has(id) || (g.byId.get(id).expansion && active.size < g.threshold)) continue;
      pending.delete(id); active.add(id); progress = true;
      for (const next of g.edges.get(id)) frontier.add(next);
    }
  }
  return pending.size === 0;
}

export function evaluateSelection(data, ids, options = {}) {
  const mode = options.mode || 'main';
  const objective = options.objective || 'damage';
  if (!['main', 'dive'].includes(mode) || !objectives[objective]) throw new Error('지원하지 않는 최적화 목표입니다.');
  const g = graph(data);
  const selected = normalize(ids);
  if (selected.some(id => !g.byId.has(id))) throw new Error('알 수 없는 기술이 포함되어 있습니다.');
  const selectedNodes = selected.map(id => g.byId.get(id));
  const milestonePoints = selectedNodes.filter(n => n.expansion).length;
  const activeMilestones = (data.milestones || []).filter(m => m.level <= milestonePoints);
  const nextMilestone = (data.milestones || []).filter(m => m.level > milestonePoints).sort((a, b) => a.level - b.level)[0] || null;
  const effects = selectedNodes.filter(n => mode === 'dive' || !n.expansion).flatMap(n => n.effects || []);
  effects.push(...activeMilestones);
  const stats = {};
  for (const [key, type] of Object.entries(objectives)) {
    let percentSum = 0, logPercent = 0, logProduct = 0;
    for (const effect of effects) {
      if (effect.type !== type || (effect.targetId && effect.targetId !== 0)) continue;
      if (effect.valueType === 'Percent') { percentSum += effect.value; logPercent += Math.log(Math.max(1e-12, 1 + effect.value / 100)); }
      else if (effect.valueType === 'Multiply' && effect.value > 0) logProduct += Math.log(effect.value);
      else if (effect.valueType === 'Divide' && effect.value > 0) logProduct -= Math.log(effect.value);
    }
    const logScore = logPercent + logProduct;
    stats[key] = { type, percent: (Math.exp(logPercent) - 1) * 100, percentSum,
      percentMultiplier: Math.exp(logPercent), multiplier: Math.exp(logProduct), index: Math.exp(logScore), logScore };
  }
  return { score: stats[objective].index, logScore: stats[objective].logScore, selectedCount: selected.length,
    milestonePoints, activeMilestones, nextMilestone, stats, mode, objective, modelNote: MODEL_NOTE };
}

// Shortest added-node paths, directed by the existing node's connection flags.
function pathsFrom(g, selected, budget) {
  const paths = new Map([...selected].map(id => [id, []]));
  const queue = [...selected].map(id => ({ id, path: [] }));
  for (const id of g.roots) if (!selected.has(id)) { paths.set(id, [id]); queue.push({ id, path: [id] }); }
  while (queue.length) {
    queue.sort((a, b) => a.path.length - b.path.length);
    const current = queue.shift();
    if (paths.get(current.id) !== current.path && current.path.length) continue;
    for (const next of g.edges.get(current.id)) {
      if (selected.has(next) || current.path.includes(next)) continue;
      if (g.byId.get(next).expansion && selected.size + current.path.length < g.threshold) continue;
      const path = [...current.path, next];
      if (selected.size + path.length > budget || (paths.has(next) && paths.get(next).length <= path.length)) continue;
      paths.set(next, path); queue.push({ id: next, path });
    }
  }
  return paths;
}

export function optimizeSelection(data, options = {}) {
  const { mode = 'main', objective = 'damage' } = options;
  const budget = Number(options.budget ?? 100);
  if (!Number.isInteger(budget) || budget < 0 || budget > 100) throw new Error('포인트는 0~100 사이 정수여야 합니다.');
  const g = graph(data);
  const locked = new Set(normalize(options.lockedIds));
  if (locked.size > budget || [...locked].some(id => !g.byId.has(id))) throw new Error('고정 기술이 포인트를 초과하거나 존재하지 않습니다.');
  const seed = new Set(normalize(options.seedIds));
  const evaluate = ids => evaluateSelection(data, ids, { mode, objective });
  const baseline = evaluate(seed);
  const baselineValid = valid(g, seed, budget);
  let evaluations = 0;
  const score = ids => { evaluations++; return evaluate(ids).logScore; };
  const candidates = [];
  if (baselineValid && [...locked].every(id => seed.has(id))) candidates.push(new Set(seed));

  // Different path-cost preferences reduce greedy tie/order bias.
  for (let variant = 0; variant < 4; variant++) {
    const selected = new Set();
    while (selected.size < budget) {
      const currentScore = score(selected);
      const paths = pathsFrom(g, selected, budget);
      let best = null;
      for (const [id, path] of paths) {
        if (!path.length || selected.has(id)) continue;
        const proposal = new Set([...selected, ...path]);
        const unlocked = path.filter(x => locked.has(x)).length;
        const gain = score(proposal) - currentScore;
        const expansion = path.filter(x => g.byId.get(x).expansion).length;
        const rank = unlocked * 1e6 + gain / Math.pow(path.length, variant < 2 ? 1 : 0.5)
          + expansion * 1e-7 / path.length + ((id * (variant + 1) * 7919) % 121) * 1e-12;
        if (!best || rank > best.rank) best = { path, rank };
      }
      if (!best) break;
      for (const id of best.path) selected.add(id);
    }
    if ([...locked].every(id => selected.has(id)) && valid(g, selected, budget)) candidates.push(selected);
  }

  // Start from all nodes and remove the least costly removable node. This sees
  // milestone thresholds and distant valuable branches missed by forward growth.
  const pruned = new Set(g.nodes.map(n => n.id));
  while (pruned.size > budget) {
    let best = null;
    for (const id of pruned) {
      if (locked.has(id)) continue;
      const proposal = new Set(pruned); proposal.delete(id);
      if (!valid(g, proposal, 120)) continue;
      const value = score(proposal);
      if (!best || value > best.value) best = { proposal, value };
    }
    if (!best) break;
    pruned.clear(); for (const id of best.proposal) pruned.add(id);
  }
  if (valid(g, pruned, budget) && [...locked].every(id => pruned.has(id))) candidates.push(pruned);
  if (!candidates.length) throw new Error('고정 기술을 포함하는 유효한 배치를 이 탐색에서 찾지 못했습니다. 고정을 줄이거나 포인트를 늘리세요.');
  candidates.sort((a, b) => score(b) - score(a) || b.size - a.size);
  let best = candidates[0], bestScore = score(best);
  // Bounded one-for-one exchanges preserve points and validate real reachability.
  for (let pass = 0; pass < 3; pass++) {
    let improved = null, improvedScore = bestScore;
    for (const remove of best) {
      if (locked.has(remove)) continue;
      for (const node of g.nodes) {
        if (best.has(node.id)) continue;
        const proposal = new Set(best); proposal.delete(remove); proposal.add(node.id);
        const value = score(proposal);
        if (value <= improvedScore + 1e-10 || !valid(g, proposal, budget)) continue;
        improved = proposal; improvedScore = value;
      }
    }
    if (!improved) break;
    best = improved; bestScore = improvedScore;
  }
  const ids = [...best].sort((a, b) => a - b);
  const evaluation = evaluate(ids);
  return { ids, evaluation, baseline, baselineValid,
    improvement: baseline.score ? evaluation.score / baseline.score : null,
    method: '다중 경로 탐색·역방향 가지치기·제한 교환 탐색 (전역 최적 보장 없음)',
    valid: valid(g, best, budget), evaluations, modelNote: MODEL_NOTE };
}
