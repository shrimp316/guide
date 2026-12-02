// Quotes start with the caller's simulated crafted stock. Unknown real inventory
// is never silently claimed to be available. Times are base, serial forge seconds.
const clone = value => ({ ...value });
const add = (map, key, value) => { map[key] = (map[key] || 0) + value; };

export function quoteForge(requirements, catalog, { forgeLevel, stock = {}, resourcePrices = null } = {}) {
  if (!Number.isSafeInteger(forgeLevel) || forgeLevel < 0) return { ok: false, reason: '제련 레벨을 확인할 수 없습니다.' };
  const byOutput = new Map();
  const price = state => resourcePrices ? Object.entries(state.leaves).reduce((sum, [key, amount]) => sum + amount * resourcePrices[key], 0) : state.seconds;
  for (const recipe of catalog.recipes) {
    const key = recipe.output.key;
    if (!byOutput.has(key)) byOutput.set(key, []);
    byOutput.get(key).push(recipe);
  }
  function consume(key, quantity, state, path) {
    if (!Number.isFinite(quantity) || quantity < 0) throw new Error('재료 수량이 올바르지 않습니다.');
    if (!quantity) return state;
    if (!Object.hasOwn(catalog.materials, key)) throw new Error(`${key}: 확인되지 않은 재료입니다.`);
    const used = Math.min(state.stock[key] || 0, quantity);
    state.stock[key] = (state.stock[key] || 0) - used;
    quantity -= used;
    if (quantity <= 1e-9) return state;
    // Explicit purchase/owned-resource assumptions are terminal inputs. In
    // particular, purchased spellbooks must not become free rune-forged books.
    if (resourcePrices && Object.hasOwn(resourcePrices, key)) {
      if (!(resourcePrices[key] >= 0) || !Number.isFinite(resourcePrices[key])) throw new Error('재료의 보석 환산 단가를 확인하세요.');
      add(state.leaves, key, quantity); return state;
    }
    const recipes = byOutput.get(key);
    if (!recipes) {
      if (resourcePrices) throw new Error(`${catalog.materials[key]?.name || key}: 보석 환산 단가가 없습니다.`);
      add(state.leaves, key, quantity); return state;
    }
    if (path.has(key)) throw new Error('제련 제작식에 순환 참조가 있습니다.');
    const nextPath = new Set(path); nextPath.add(key);
    let best = null, lastFailure = null;
    // Reserve booster points for discretionary in-game spending, even if owned.
    const eligible = recipes.filter(recipe => !(recipe.inputs['10:0'] > 0) && recipe.deterministic !== false && !recipe.unique && recipe.unlockLevel <= forgeLevel && recipe.output.count > 0 && Number.isFinite(recipe.output.count) && recipe.seconds >= 0 && Number.isFinite(recipe.seconds));
    const plans = eligible.map(recipe => [[recipe, Math.ceil(quantity / recipe.output.count - 1e-12)]]);
    // Compare pure batches and bulk + small-batch remainders. This is a bounded
    // recipe search, not an integer-programming claim of global optimality.
    for (const bulk of eligible) {
      const full = Math.floor(quantity / bulk.output.count);
      if (!full) continue;
      const remaining = quantity - full * bulk.output.count;
      if (remaining <= 1e-9) continue;
      for (const small of eligible) if (small !== bulk) plans.push([[bulk, full], [small, Math.ceil(remaining / small.output.count - 1e-12)]]);
    }
    for (const plan of plans) {
      let trial = { stock: clone(state.stock), leaves: clone(state.leaves), crafts: clone(state.crafts), seconds: state.seconds, productionSeconds: state.productionSeconds };
      const inputs = {}; let produced = 0;
      for (const [recipe, batches] of plan) {
        for (const [input, amount] of Object.entries(recipe.inputs)) add(inputs, input, amount * batches);
        trial.seconds += recipe.seconds * batches; produced += recipe.output.count * batches;
        trial.productionSeconds += (recipe.productionSeconds || 0) * batches;
        add(trial.crafts, recipe.id, batches);
      }
      try {
        for (const [input, amount] of Object.entries(inputs)) trial = consume(input, amount, trial, nextPath);
      } catch (error) { lastFailure = error; continue; }
      add(trial.stock, key, produced - quantity);
      const score = price(trial);
      if (Number.isFinite(trial.seconds) && Number.isFinite(score)
        && (!best || score < price(best) || score === price(best) && trial.seconds < best.seconds)) best = trial;
    }
    if (!best) throw new Error(lastFailure?.message || `${catalog.materials[key]?.name || key}: 사용 가능한 제작식이 없습니다.`);
    return best;
  }
  try {
    let state = { stock: clone(stock), leaves: {}, crafts: {}, seconds: 0, productionSeconds: 0 };
    for (const [key, amount] of Object.entries(requirements)) state = consume(key, amount, state, new Set());
    return { ok: true, ...state, requirements: clone(requirements) };
  } catch (error) { return { ok: false, reason: error.message }; }
}

// Evaluate a goal together with its known prerequisites. Preparatory actions
// may have no immediate gain; their cost still belongs to the eventual reward.
export function quoteGrowthGoal(tracks, catalog, { id, to, levels, stock = {}, forgeLevel, resourcePrices = null }) {
  const index = new Map(tracks.map(track => [track.id, track]));
  const simulated = { ...levels }; let workingStock = { ...stock };
  const actions = []; const visiting = new Set();
  function apply(trackId, target) {
    const track = index.get(trackId);
    if (!track) throw new Error('선행 투자 비용을 확인할 수 없습니다.');
    const from = simulated[trackId];
    if (!Number.isSafeInteger(from) || from < 0 || !Number.isSafeInteger(target) || target < 0 || target > track.cap) throw new Error('선행 투자 단계가 지원 범위와 맞지 않습니다.');
    if (from >= target) return;
    if (visiting.has(trackId) || actions.length >= 64 || visiting.size >= 32) throw new Error('선행 조건이 순환하거나 지원하는 경로 길이를 초과했습니다.');
    visiting.add(trackId);
    const needs = track.prerequisites?.(target, simulated) || [];
    if (!Array.isArray(needs)) throw new Error('선행 조건을 확인할 수 없습니다.');
    for (const need of needs) apply(need.id, need.to);
    const available = track.available?.(simulated);
    if (available === false || typeof available === 'string') throw new Error(typeof available === 'string' ? available : '선행 조건이 충족되지 않았습니다.');
    const logGain = track.gain(from, target, simulated);
    if (!Number.isFinite(logGain)) throw new Error('상승 배율을 계산할 수 없습니다.');
    const quote = quoteForge(track.cost(from, target), catalog, { forgeLevel, stock: workingStock, resourcePrices });
    if (!quote.ok) throw new Error(quote.reason);
    const rewards = (track.rewardMilestones || []).filter(reward => reward.level > from && reward.level <= target).map(reward => reward.label);
    const unlocks = track.unlocks?.(from, target, simulated) || [];
    actions.push({ id: trackId, name: track.name, family: track.family, from, to: target, logGain, quote, rewards, unlocks, note: track.note || '', kind: track.kind || 'upgrade' });
    simulated[trackId] = target; workingStock = quote.stock; visiting.delete(trackId);
  }
  try {
    apply(id, to);
    const target = index.get(id);
    const quote = { ok: true, seconds: 0, productionSeconds: 0, stock: workingStock, requirements: {}, leaves: {}, crafts: {} };
    let logGain = 0;
    for (const action of actions) {
      quote.seconds += action.quote.seconds; logGain += action.logGain;
      quote.productionSeconds += action.quote.productionSeconds;
      for (const field of ['requirements', 'leaves', 'crafts']) for (const [key, amount] of Object.entries(action.quote[field])) add(quote[field], key, amount);
    }
    if (!(logGain > 0) || !Number.isFinite(logGain)) return { ok: false, reason: '선택한 목표의 상승 효과가 없습니다.' };
    const hasPrerequisites = actions.some(action => action.id !== id);
    // Raw currencies have no forge recipe, but are not free investments. Keep
    // them out of forge-time ranking. Crafted leftovers still count as a forge
    // investment with zero additional workload.
    const forgeOutputs = new Set(catalog.recipes.map(recipe => recipe.output.key));
    const comparison = Object.entries(quote.requirements).some(([key, amount]) => amount > 0 && forgeOutputs.has(key)) ? 'forge' : 'parallel';
    return { ok: true, id, name: target.name, family: target.family, from: levels[id], to, quote, logGain, comparison,
      score: comparison === 'parallel' ? null : quote.seconds === 0 ? Infinity : logGain / quote.seconds, levels: simulated, actions, hasPrerequisites,
      rewards: actions.flatMap(action => action.rewards), unlocks: actions.flatMap(action => action.unlocks),
      kind: hasPrerequisites ? 'unlock' : target.kind || 'upgrade', note: target.note || '' };
  } catch (error) { return { ok: false, reason: error.message }; }
}

// Bounded greedy search over next levels, named milestones and their full
// prerequisite paths. No claim of global optimality or arbitrary depth search.
export function recommendGrowth(tracks, catalog, { forgeLevel, steps = 6, maxSeconds = Infinity } = {}) {
  const levels = Object.fromEntries(tracks.map(track => [track.id, track.current]));
  let stock = {}; let totalSeconds = 0; let totalLogGain = 0; let totalProductionSeconds = 0;
  const route = []; const excluded = new Map(); const leaves = {};
  let initialRanking = []; let initialCandidates = [];
  for (let step = 0; step < Math.min(Math.max(steps, 1), 20); step++) {
    const ranked = [];
    for (const track of tracks) {
      if (track.prerequisiteOnly) continue;
      const from = levels[track.id];
      if (!Number.isSafeInteger(from) || from < 0) { excluded.set(track.id, { name: track.name, reason: '현재 단계를 확인할 수 없습니다.' }); continue; }
      if (from >= track.cap) { excluded.delete(track.id); continue; }
      const rankedBefore = ranked.length;
      let validCandidate = false;
      const targets = [...new Set([from + 1, ...(track.milestones || []).filter(n => n > from)])].filter(n => n <= track.cap);
      for (const to of targets) {
        const candidate = quoteGrowthGoal(tracks, catalog, { id: track.id, to, levels, stock, forgeLevel });
        if (!candidate.ok) { excluded.set(track.id, { name: track.name, reason: candidate.reason }); continue; }
        validCandidate = true;
        candidate.withinBudget = totalSeconds + candidate.quote.seconds <= maxSeconds;
        if (!step) initialCandidates.push(candidate);
        if (candidate.withinBudget && candidate.comparison === 'forge') ranked.push(candidate);
      }
      if (validCandidate || ranked.length > rankedBefore) excluded.delete(track.id);
    }
    ranked.sort((a, b) => (b.score === a.score ? 0 : b.score > a.score ? 1 : -1) || b.logGain - a.logGain || a.id.localeCompare(b.id) || a.to - b.to);
    if (!step) initialRanking = ranked;
    const best = ranked[0];
    if (!best) break;
    Object.assign(levels, best.levels); stock = best.quote.stock;
    totalSeconds += best.quote.seconds; totalLogGain += best.logGain;
    totalProductionSeconds += best.quote.productionSeconds;
    for (const [key, quantity] of Object.entries(best.quote.leaves)) add(leaves, key, quantity);
    route.push({ ...best, order: step + 1, totalSeconds, totalLogGain, totalProductionSeconds });
  }
  return { route, initialRanking, initialCandidates, excluded: [...excluded.values()], totalSeconds, totalLogGain, totalProductionSeconds, leaves, stock, levels };
}
