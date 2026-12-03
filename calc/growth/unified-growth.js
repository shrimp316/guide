import { logValue } from './engine.js';
import { buildGrowthCatalog } from './growth-catalog.js';
import { quoteGrowthGoal } from './forge-model.js';
import { bigNumberLog10 } from './snapshot-view.js';
import { PROFILE_BONUS_KEYS as profileBonusKeys } from './profile-bonuses.js';
import { profileRecordNumber } from './profile-growth-state.js';
import { blessingBatchCounts } from './blessing-batch.js';
import { canCombineRouteSteps } from './route-display.js';

const clone = value => structuredClone(value);
const own = (object, key) => Object.hasOwn(object || {}, key);
const prohibited = new Set(['__proto__', 'constructor', 'prototype']);
const addLog = (a, b) => a === -Infinity ? b : b === -Infinity ? a
  : Math.max(a, b) + Math.log1p(10 ** -Math.abs(a - b)) / Math.LN10;
const subtractLog = (a, b) => b === -Infinity ? a : a <= b ? -Infinity
  : a + Math.log10(-Math.expm1((b - a) * Math.LN10));
const decimal = log => log === -Infinity ? '0' : log < 12 && log > -6
  ? String(Number((10 ** log).toPrecision(14))) : `${10 ** (log - Math.floor(log))}e${Math.floor(log)}`;
const finiteHours = log => log === -Infinity ? 0 : log > 308 ? null : 10 ** log;

function setPath(object, path, value) {
  if (!Array.isArray(path) || !path.length || path.some(key => prohibited.has(String(key)))) throw new Error('시뮬레이션 상태 경로가 올바르지 않습니다.');
  let target = object;
  for (const key of path.slice(0, -1)) {
    if (!target[key] || typeof target[key] !== 'object') target[key] = {};
    target = target[key];
  }
  target[path.at(-1)] = clone(value);
}

// Target-local changes reweight every overlapping investment, not only the
// chosen action. Aggregate shares cannot resolve a partial intersection: keep
// that input unknown unless an explicit per-target distribution is available.
function reweightTargetInputs(state, before, effects) {
  const grouped=new Map();
  for(const effect of effects||[]){
    if(!Array.isArray(effect.targetIds)||!(effect.localRatio>0)||!Number.isFinite(effect.localRatio)||!(effect.totalRatio>0)||!Number.isFinite(effect.totalRatio))throw Error('대상별 효과 전이 형식을 확인하세요.');
    const group=grouped.get(effect.type)||{ratios:new Map(),total:effect.totalRatio};
    if(Math.abs(group.total/effect.totalRatio-1)>1e-9)throw Error('동일 효과축의 전체 배율이 일치하지 않습니다.');
    for(const id of effect.targetIds){if(group.ratios.has(String(id)))throw Error('중복 대상의 효과 배율을 먼저 합쳐야 합니다.');group.ratios.set(String(id),effect.localRatio);}
    grouped.set(effect.type,group);
  }
  for(const [type,{ratios,total}]of grouped){
    const key=`contributionWeights:${type}`;
    const raw=before.__shared?.[key]??Object.values(before).find(v=>typeof v?.[key]==='string')?.[key];
    let weights=null;
    if(typeof raw==='string'){
      weights=new Map();
      for(const pair of raw.split(',')){const m=/^\s*(\d+)\s*:\s*(\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*$/i.exec(pair);if(!m||weights.has(m[1]))throw Error('대상별 기여비중을 확인하세요.');weights.set(m[1],Number(m[2]));}
      const sum=[...weights.values()].reduce((a,b)=>a+b,0);
      if(Math.abs(sum-1)>1e-8)throw Error('대상별 기여비중의 합계는 1이어야 합니다.');
      const computed=[...weights].reduce((v,[id,w])=>v+w*(ratios.get(id)??1),0);
      if(Math.abs(computed/total-1)>1e-7)throw Error('대상별 기여비중과 후보의 전체 배율이 일치하지 않습니다.');
      for(const [id,w]of weights)weights.set(id,w*(ratios.get(id)??1)/total);
      const text=[...weights].map(([id,w])=>`${id}:${w}`).join(',');
      (state.inputs.__shared||={})[key]=text;
      for(const [id,values]of Object.entries(before))if(own(values,key))(state.inputs[id]||={})[key]=text;
    }
    for(const [id,binding]of Object.entries(state.targetBindings||{})){
      if(binding.type!==type)continue;
      const inputKey=binding.key||'affectedShare',previous=before[id]?.[inputKey];
      if(previous===undefined||previous===null||previous==='')continue;
      const share=Number(previous),ids=binding.targetIds.map(String);
      if(!(share>=0&&share<=1)||!ids.length)continue;
      let next;
      if(weights){
        // The supplied vector is complete: omitted IDs have zero contribution.
        next=ids.reduce((sum,target)=>sum+(weights.get(target)||0),0);
      }else{
        const local=ids.map(target=>ratios.get(target)??1);
        next=local.every(r=>Math.abs(r-local[0])<1e-12)?share*local[0]/total:null;
      }
      (state.inputs[id]||={})[inputKey]=next===null?null:Math.min(1,Math.max(0,next));
    }
  }
}

function registerTargetBindings(state,built){
  state.targetBindings||={};
  for(const row of [...(built.inputDefinitions||[]),...(built.blocked||[]),...(built.candidates||[]),...(built.supportCandidates||[])]){
    const binding=row.targetBinding;
    if(binding&&row.id&&Array.isArray(binding.targetIds))state.targetBindings[row.id]=clone(binding);
  }
}

// Transitions change only the simulation copy. Profile statistics and the
// caller's input objects are never edited, including when an adapter fails.
export function applyGrowthTransition(state, transition) {
  if (!transition || typeof transition !== 'object') throw new Error('투자 후 상태 변화가 연결되지 않았습니다.');
  const previousInputs=transition.localTargetEffects?.length?clone(state.inputs):null;
  for (const patch of transition.snapshot || []) setPath(state.snapshot, patch.path, patch.value);
  for (const [id, values] of Object.entries(transition.inputs || {})) {
    if (prohibited.has(id)) throw new Error('입력 식별자가 올바르지 않습니다.');
    state.inputs[id] = { ...state.inputs[id], ...clone(values) };
  }
  for(const key of transition.invalidateInputKeys||[]){
    if(prohibited.has(key))throw Error('입력 식별자가 올바르지 않습니다.');
    for(const [id,values]of Object.entries(state.inputs))if(own(values,key)&&!own(transition.inputs?.[id],key))values[key]=null;
  }
  if(previousInputs)reweightTargetInputs(state,previousInputs,transition.localTargetEffects);
  for (const [key, value] of Object.entries(transition.levels || {})) {
    if (prohibited.has(key)) throw new Error('단계 식별자가 올바르지 않습니다.');
    state.levels[key] = value;
  }
  if (transition.craftedStock) state.craftedStock = clone(transition.craftedStock);
  for (const id of transition.completed || []) if (!state.completed.includes(id)) state.completed.push(id);
  for (const [resource, factor] of Object.entries(transition.incomeMultipliers || {})) {
    if (!(factor > 0) || !Number.isFinite(factor)) throw new Error('생산량 변화 배율을 확인하세요.');
    const values = state.resources[resource];
    const before = logValue(values?.incomePerHour);
    if (before !== null) values.incomePerHour = decimal(before + Math.log10(factor));
  }
  for (const [resource, credit] of Object.entries(transition.resourceCredits || {})) {
    const amount = logValue(credit, '투자 후 반환 재료');
    if (amount === null) throw new Error('반환 재료를 확인하세요.');
    const values = state.resources[resource] ||= {};
    const balance = logValue(values.balance);
    if (balance !== null) values.balance = decimal(addLog(balance, amount));
  }
  return state;
}

function quote(candidate, resources, objective, comparisonMode = 'time', currency = '1:0') {
  if (candidate.objective && candidate.objective !== objective) throw new Error('선택한 목표와 다른 효과입니다.');
  if (!(candidate.gainLog10 > 0) || !Number.isFinite(candidate.gainLog10)) throw new Error('목표 상승 효과를 확인할 수 없습니다.');
  if (!['current', 'production', undefined].includes(candidate.scope) && !candidate.normalizedToObjective) throw new Error('기간·환생·향후 보상은 선택 목표의 동일한 비교 기간으로 환산해야 합니다.');
  const costs = new Map();
  for (const cost of candidate.costs || []) {
    if (!cost.resource || prohibited.has(cost.resource)) throw new Error('비용 재화를 확인하세요.');
    const amount = logValue(cost.amount, '투자 비용');
    if (amount === null) throw new Error('투자 비용이 확인되지 않았습니다.');
    costs.set(cost.resource, addLog(costs.get(cost.resource) ?? -Infinity, amount));
  }
  if (!Array.isArray(candidate.costs)) throw new Error('투자 비용이 확인되지 않았습니다.');
  const execution = logValue(candidate.executionHours ?? '0', '실행 작업 시간');
  if (execution === null) throw new Error('실행 작업 시간을 확인하세요.');
  if (comparisonMode === 'currency') {
    if (execution !== -Infinity) throw new Error('별도 제작 시간이 있는 투자입니다. 시간 기준에서 비교할 수 있습니다.');
    if ([...costs].some(([key, amount]) => key !== currency && amount !== -Infinity)) {
      throw new Error('선택한 재화 외의 비용이 있어 이 재화의 순위에서 제외했습니다.');
    }
    const costLog = costs.get(currency) ?? -Infinity;
    return { ...candidate, costs: [...costs].map(([resource, amountLog10]) => ({ resource, amountLog10, amount: decimal(amountLog10) })),
      comparisonMode, currency, costLog, missingResources: [], effortLog: -Infinity, effortHours: null, effortHoursText: undefined,
      waitLog: null, waitHours: null, waitHoursText: null,
      scoreLog: costLog === -Infinity ? Infinity : Math.log10(candidate.gainLog10) - costLog };
  }
  let effort = execution, wait = -Infinity, unknownBalance = false;
  const missing = [], normalized = [];
  for (const [resource, amount] of costs) {
    const input = resources[resource] || {};
    const income = logValue(input.incomePerHour, '시간당 수급량');
    const balance = logValue(input.balance, '현재 보유량');
    if (amount !== -Infinity && (income === null || income === -Infinity)) missing.push(resource);
    else effort = addLog(effort, amount === -Infinity ? -Infinity : amount - income);
    if (balance === null && amount !== -Infinity) unknownBalance = true;
    else if (amount !== -Infinity && balance < amount) {
      if (income === null || income === -Infinity) unknownBalance = true;
      else wait = Math.max(wait, subtractLog(amount, balance) - income);
    }
    normalized.push({ resource, amount: decimal(amount), amountLog10: amount });
  }
  const waitLog = unknownBalance ? null : addLog(wait, execution);
  return { ...candidate, costs: normalized, missingResources: missing,
    effortLog: effort, effortHours: finiteHours(effort), effortHoursText: decimal(effort),
    waitLog, waitHours: waitLog === null ? null : finiteHours(waitLog),
    waitHoursText: waitLog === null ? null : decimal(waitLog),
    scoreLog: effort === -Infinity ? Infinity : Math.log10(candidate.gainLog10) - effort };
}

function spend(state, candidate) {
  // Resource waiting assumes independent simultaneous income at the explicitly
  // supplied rates. Efficiency uses full cost, never cost minus owned stock.
  if (candidate.waitLog !== null) {
    for (const values of Object.values(state.resources)) {
      const balance = logValue(values.balance), income = logValue(values.incomePerHour);
      if (balance !== null && income !== null) values.balance = decimal(addLog(balance, income + candidate.waitLog));
    }
  }
  for (const cost of candidate.costs) {
    const values = state.resources[cost.resource] ||= {};
    const balance = logValue(values.balance);
    // Unknown initial stock stays unknown; it is not silently made zero.
    if (balance !== null) values.balance = candidate.waitLog === null && balance < cost.amountLog10
      ? null : decimal(subtractLog(balance, cost.amountLog10));
  }
}

function commitCandidate(state, candidate, applyCandidate) {
  const next = clone(state);
  spend(next, candidate);
  const apply = applyCandidate || candidate.apply || ((value, row) => applyGrowthTransition(value, row.transition));
  const after = apply(next, candidate) || next;
  if (!after.snapshot || !after.inputs || !after.resources || !Array.isArray(after.completed)) throw new Error('투자 후 상태 형식이 올바르지 않습니다.');
  return after;
}
const signatureOf = candidate => candidate.stateKey || `${candidate.id}:${candidate.from}:${candidate.to}`;
const actionRows = candidate => candidate.actions?.length ? candidate.actions : [{
  id: candidate.targetId || candidate.id, name: candidate.name, from: candidate.from, to: candidate.to,
  contentId: candidate.contentId, family: candidate.family,
}];

/** Greedy marginal cost efficiency, rebuilding every candidate after purchase.
 * buildCandidates receives {snapshot, inputs, resources, levels, completed, step}.
 * Each candidate supplies a transition, apply(state), or caller applyCandidate.
 * This is a bounded recommendation, not a global optimum or real combat DPS.
 */
export function recommendUnifiedGrowth({ snapshot, inputs = {}, resources = {}, objective = 'power',
  steps = 6, maxHours = Infinity, buildCandidates, applyCandidate, maxSupportCandidates = 12,
  comparisonMode = 'time', currency = '1:0', stepBasis = 'purchase', maxPurchases = 2000, maxCalculationMs = Infinity } = {}) {
  if (!['purchase', 'group'].includes(stepBasis)) throw new Error('추천 단계 기준을 확인하세요.');
  if (!Number.isSafeInteger(maxPurchases) || maxPurchases < 1 || maxPurchases > 10000) throw new Error('최대 계산 횟수는 1~10000이어야 합니다.');
  if (!(maxCalculationMs > 0)) throw new Error('계산 시간 한도를 확인하세요.');
  if (!['currency', 'time'].includes(comparisonMode)) throw new Error('비교 기준을 확인하세요.');
  if (comparisonMode === 'currency' && (!currency || prohibited.has(currency))) throw new Error('비교 재화를 선택하세요.');
  if (comparisonMode === 'currency' && maxHours !== Infinity) throw new Error('시간 예산은 시간 기준에서만 사용할 수 있습니다.');
  if (typeof buildCandidates !== 'function') throw new Error('통합 후보 생성기가 필요합니다.');
  if (!Number.isSafeInteger(steps) || steps < 1 || steps > 100) throw new Error('추천 단계는 1~100이어야 합니다.');
  if (!(maxHours >= 0)) throw new Error('시간 예산을 확인하세요.');
  if (!Number.isSafeInteger(maxSupportCandidates) || maxSupportCandidates < 0 || maxSupportCandidates > 100) throw new Error('생산 선행 탐색 수는 0~100이어야 합니다.');
  let state = { snapshot: clone(snapshot || {}), inputs: clone(inputs), resources: clone(resources), levels: {}, craftedStock: {}, completed: [], targetBindings:{}, step: 0 };
  const route = [], blocked = new Map(), missing = new Map(), visited = new Set();
  let initialRanking = [], initialBlocked = [], initial = {}, totalEffortLog = -Infinity, totalWaitLog = -Infinity, totalGainLog10 = 0;
  let comparisonIncomplete = false;
  let supportEvaluated = 0, supportTruncated = false;
  let purchaseCount = 0;
  let displayGroupCount = 0, stopReason = stepBasis === 'group' ? 'calculation-limit' : 'purchase-count';
  const calculationStarted = Date.now();
  const budgetLog = maxHours === Infinity ? Infinity : maxHours === 0 ? -Infinity : Math.log10(maxHours);
  for (let step = 0; step < (stepBasis === 'group' ? maxPurchases : steps); step++) {
    if (Date.now() - calculationStarted >= maxCalculationMs) { stopReason = 'calculation-limit'; break; }
    state.step = purchaseCount;
    const built = buildCandidates(state, { includeSupport: comparisonMode === 'time' });
    if (!built || !Array.isArray(built.candidates)) throw new Error('통합 후보 형식이 올바르지 않습니다.');
    registerTargetBindings(state,built);
    if (!step) initial = built;
    for (const row of built.blocked || []) {
      blocked.set(row.id || row.name, row);
      comparisonIncomplete = true;
    }
    const ranked = [], directQuotes = new Map(), preparedStates = new Map();
    for (const candidate of built.candidates) {
      if (!candidate.id || state.completed.includes(candidate.id)) continue;
      const signature = signatureOf(candidate);
      if (visited.has(signature)) continue;
      try {
        if (!candidate.transition && typeof candidate.apply !== 'function' && !applyCandidate) throw new Error('투자 후 상태 재계산이 연결되지 않았습니다.');
        const item = quote(candidate, state.resources, objective, comparisonMode, currency);
        if (item.missingResources.length) {
          for (const resource of item.missingResources) {
            if (!missing.has(resource)) missing.set(resource, { resource, key: resource, field: 'incomePerHour', candidateIds: [], reason: '재화 간 비용 비교에 필요한 시간당 수급량' });
            if (!missing.get(resource).candidateIds.includes(candidate.id)) missing.get(resource).candidateIds.push(candidate.id);
          }
          comparisonIncomplete = true;
          blocked.set(candidate.id, { ...candidate, reason: '비용을 공통 시간 기준으로 환산할 수급량을 입력하세요.', missingResources: item.missingResources });
          continue;
        }
        blocked.delete(candidate.id);
        directQuotes.set(signature, item);
        if (addLog(totalEffortLog, item.effortLog) <= budgetLog) ranked.push({ ...item, signature });
      } catch (error) {
        blocked.set(candidate.id, { ...candidate, reason: error.message });
        comparisonIncomplete = true;
      }
    }
    // A production investment has no invented immediate power gain. It enters
    // only as preparation for the SAME target purchase when the two-purchase
    // cost is better than buying that target directly at the current rates.
    const neededResources = new Set([...directQuotes.values()].flatMap(row => row.costs.map(cost => cost.resource)));
    const directIds = new Set((built.candidates || []).map(row => row.id));
    const supports = [];
    for (const candidate of comparisonMode === 'time' ? built.supportCandidates || [] : []) {
      if (directIds.has(candidate.id) || state.completed.includes(candidate.id) || visited.has(signatureOf(candidate))) continue;
      if (!['current', 'production', undefined].includes(candidate.scope) && !candidate.normalizedToObjective) continue;
      const improvements = Object.entries(candidate.transition?.incomeMultipliers || {}).filter(([key, factor]) => neededResources.has(key) && factor > 1 && Number.isFinite(factor));
      if (!improvements.length) continue;
      try {
        const quoted = quote({ ...candidate, objective, gainLog10: 1, scope: 'current' }, state.resources, objective);
        if (quoted.missingResources.length) {
          for (const resource of quoted.missingResources) {
            if (!missing.has(resource)) missing.set(resource, { resource, key: resource, field: 'incomePerHour', candidateIds: [], reason: '생산 선행 투자 비용의 시간당 수급량' });
            if (!missing.get(resource).candidateIds.includes(candidate.id)) missing.get(resource).candidateIds.push(candidate.id);
          }
          comparisonIncomplete = true;
          continue;
        }
        const improvement = Math.max(...improvements.map(([, factor]) => Math.log10(factor)));
        supports.push({ ...quoted, objective: candidate.objective, supportScore: quoted.effortLog === -Infinity ? Infinity : Math.log10(improvement) - quoted.effortLog });
      } catch { comparisonIncomplete = true; }
    }
    supports.sort((a, b) => b.supportScore - a.supportScore || a.id.localeCompare(b.id));
    if (supports.length > maxSupportCandidates) supportTruncated = true;
    for (const support of supports.slice(0, maxSupportCandidates)) {
      supportEvaluated++;
      try {
        const intermediate = commitCandidate(state, support, applyCandidate);
        const future = buildCandidates(intermediate, { includeSupport: false });
        registerTargetBindings(intermediate,future);
        let bestPreparation = null;
        for (const target of future.candidates || []) {
          const targetSignature = signatureOf(target), direct = directQuotes.get(targetSignature);
          if (!direct || target.id === support.id || intermediate.completed.includes(target.id) || visited.has(targetSignature)) continue;
          const targetQuote = quote(target, intermediate.resources, objective);
          if (targetQuote.missingResources.length || !target.transition && !target.apply && !applyCandidate) continue;
          const effortLog = addLog(support.effortLog, targetQuote.effortLog);
          const scoreLog = effortLog === -Infinity ? Infinity : Math.log10(targetQuote.gainLog10) - effortLog;
          if (!(scoreLog > direct.scoreLog + 1e-12) || addLog(totalEffortLog, effortLog) > budgetLog) continue;
          const waitLog = support.waitLog === null || targetQuote.waitLog === null ? null : addLog(support.waitLog, targetQuote.waitLog);
          const costs = new Map();
          for (const cost of [...support.costs, ...targetQuote.costs]) costs.set(cost.resource, addLog(costs.get(cost.resource) ?? -Infinity, cost.amountLog10));
          const candidate = { ...targetQuote, id: `prepared:${support.id}:${target.id}`, targetId: target.targetId || target.id,
            name: `${support.name} → ${target.name}`, from: target.from, to: target.to, preparation: support.name,
            costs: [...costs].map(([resource, amountLog10]) => ({ resource, amountLog10, amount: decimal(amountLog10) })),
            actions: [...actionRows(support).map(row => ({ ...row, phase: '생산 선행', gainLog10: 0 })), ...actionRows(target)],
            effortLog, effortHours: finiteHours(effortLog), effortHoursText: decimal(effortLog),
            waitLog, waitHours: waitLog === null ? null : finiteHours(waitLog), waitHoursText: waitLog === null ? null : decimal(waitLog), scoreLog,
            signature: `prepared:${signatureOf(support)}:${targetSignature}`,
            note: `생산 투자 1개 후 목표 투자 1개를 비교한 묶음입니다. 생산 투자의 즉시 목표 효과는 0으로 두고, 갱신된 수급량에서 목표 투자 비용이 줄어드는 경우만 포함합니다. ${target.note || ''}` };
          if (!bestPreparation || scoreLog > bestPreparation.candidate.scoreLog
            || scoreLog === bestPreparation.candidate.scoreLog && candidate.id.localeCompare(bestPreparation.candidate.id) < 0) {
            bestPreparation = { candidate, targetQuote, targetSignature };
          }
        }
        if (bestPreparation) {
          const { candidate, targetQuote, targetSignature } = bestPreparation;
          const finalState = commitCandidate(intermediate, targetQuote, applyCandidate);
          preparedStates.set(candidate, { state: finalState, signatures: [signatureOf(support), targetSignature] });
          ranked.push(candidate);
        }
      } catch { comparisonIncomplete = true; }
    }
    ranked.sort((a, b) => (a.scoreLog === b.scoreLog ? 0 : a.scoreLog > b.scoreLog ? -1 : 1)
      || b.gainLog10 - a.gainLog10 || a.id.localeCompare(b.id) || (a.to || 0) - (b.to || 0));
    if (!step) { initialRanking = ranked; initialBlocked = [...blocked.values()]; }
    const best = ranked[0];
    if (stepBasis === 'group' && comparisonMode === 'currency' && currency === '1:0' && !applyCandidate
      && typeof buildCandidates.blessingBatch === 'function' && best?.table === 'Destiny' && best.blessing) {
      const startsGroup = !route.length || !canCombineRouteSteps(route.at(-1), best);
      if (startsGroup && displayGroupCount >= steps) { stopReason = 'group-count'; break; }
      const competitor = ranked.find(row => row.table !== 'Destiny');
      // No finite next alternative exists in the confirmed candidate set. Do
      // not invent thousands of purchases merely to fill a requested count.
      if (!competitor && route.at(-1)?.table === 'Destiny') { stopReason = 'blessing-only'; break; }
      const counts = blessingBatchCounts(ranked.filter(row => row.table === 'Destiny'), competitor);
      if (counts.length) try {
        let next = clone(state);
        const purchases = [];
        for (const { row, count } of counts) {
          const bulk = buildCandidates.blessingBatch(next, row.id, count);
          if (!bulk) throw Error('축복 묶음 재계산 불가');
          const item = quote(bulk, next.resources, objective, comparisonMode, currency);
          const expectedGain = Math.log1p(count / row.blessing.q) / Math.LN10;
          if (Math.abs(item.costLog - row.costLog - Math.log10(count)) > 1e-8
            || Math.abs(item.gainLog10 - expectedGain) > Math.max(1e-10, expectedGain * 1e-9)) throw Error('축복 묶음 비용·효과 불일치');
          next = commitCandidate(next, item);
          purchases.push({ ...item, purchaseCount: count, sequenceSkip: true });
        }
        // Verify the builder's non-increasing bound against the resulting
        // state. A new candidate or cheaper/stronger alternative disables this
        // jump and falls back to the ordinary one-purchase path.
        next.step = purchaseCount + counts.reduce((sum, entry) => sum + entry.count, 0);
        const afterBatch = buildCandidates(next, { includeSupport: false });
        for (const row of afterBatch.candidates || []) {
          if (row.table === 'Destiny') continue;
          let quoted;
          try { quoted = quote(row, next.resources, objective, comparisonMode, currency); } catch { continue; }
          const previous = ranked.find(candidate => candidate.id === row.id && candidate.from === row.from && candidate.to === row.to);
          if (!previous || quoted.scoreLog > previous.scoreLog + 1e-10) throw Error('축복 후 다른 후보의 효율이 증가했습니다.');
        }
        purchases[0].sequenceBatch = counts.map(({ row, count }) => ({ id: row.id, name: row.name, q: row.blessing.q, costLog: row.costLog, count }));
        if (startsGroup) displayGroupCount++;
        for (const item of purchases) {
          purchaseCount += item.purchaseCount;
          totalGainLog10 += item.gainLog10;
          route.push({ ...item, order: route.length + 1, totalGainLog10, totalEffortHours: null, totalWaitHours: null });
        }
        state = next;
        continue;
      } catch { /* A changing recipe/unsupported effect uses ordinary simulation. */ }
    }
    let selected = null, groupBoundary = false;
    for (const candidate of ranked) {
      try {
        const prepared = preparedStates.get(candidate);
        const nextState = prepared ? clone(prepared.state) : commitCandidate(state, candidate, applyCandidate);
        const startsGroup = !route.length || !canCombineRouteSteps(route.at(-1), candidate);
        // Finish the last requested run, but do not spend or apply the next one.
        if (stepBasis === 'group' && startsGroup && displayGroupCount >= steps) { groupBoundary = true; break; }
        state = nextState;
        if (startsGroup) displayGroupCount++;
        if (prepared) for (const signature of prepared.signatures) visited.add(signature);
        selected = candidate; break;
      } catch (error) {
        blocked.set(candidate.id, { ...candidate, reason: `투자 후 상태 확인: ${error.message}` }); comparisonIncomplete = true;
        if (!step) { initialRanking = initialRanking.filter(row => row !== candidate); initialBlocked = [...blocked.values()]; }
      }
    }
    if (!selected) { stopReason = groupBoundary ? 'group-count' : 'exhausted'; break; }
    purchaseCount += selected.purchaseCount || 1;
    visited.add(selected.signature);
    totalEffortLog = addLog(totalEffortLog, selected.effortLog);
    totalWaitLog = totalWaitLog === null || selected.waitLog === null ? null : addLog(totalWaitLog, selected.waitLog);
    totalGainLog10 += selected.gainLog10;
    route.push({ ...selected, order: route.length + 1, totalGainLog10,
      totalEffortHours: comparisonMode === 'time' ? finiteHours(totalEffortLog) : null,
      totalWaitHours: totalWaitLog === null ? null : finiteHours(totalWaitLog) });
  }
  return { route, initialRanking, initialBlocked, comparisonMode, currency, stepBasis, purchaseCount, displayGroupCount, requestedSteps: steps, stopReason,
    totalCurrencyCost: comparisonMode === 'currency' ? decimal(route.reduce((sum, row) => addLog(sum, row.costLog), -Infinity)) : null,
    blocked: [...blocked.values()], missingResources: [...missing.values()],
    inputDefinitions: initial.inputDefinitions || [], resources: initial.resources || {}, coverage: initial.coverage || '',
    state, totalGainLog10, totalEffortLog: comparisonMode === 'time' ? totalEffortLog : null,
    totalWaitLog: comparisonMode === 'time' ? totalWaitLog : null,
    totalEffortHours: comparisonMode === 'time' ? finiteHours(totalEffortLog) : null,
    totalWaitHours: comparisonMode === 'currency' || totalWaitLog === null ? null : finiteHours(totalWaitLog), completeComparison: !comparisonIncomplete,
    supportEvaluated, supportTruncated,
    assumptions: initial.candidates?.some(row => row.gemConversion) ? ['보석 직접 강화와 마법서 구매·제련 경로를 목표의 로그 상승량 ÷ 보석 비용으로 비교합니다.',
      '마법서 1권은 보석 0.4개, 룬·에테르·파멸의 조각·차원 파편·프리즘 결정은 추가 보석 비용 0으로 가정합니다. 다른 미확인 재료는 제외합니다.',
      '제작 시간은 순위에서 제외하며, 추천 경로 안의 제작 잔여물을 재사용합니다. 초기 보유 마법서·완제품은 차감하지 않습니다.'] : comparisonMode === 'currency' ? ['같은 목표의 로그 상승량을 선택한 재화의 전체 비용으로 나누어 비교합니다.',
      '다른 재화 비용이나 별도 제작 시간이 있는 투자는 제외하며, 수급량과 대기 시간은 사용하지 않습니다.',
      '보유량으로 제한한 구매 목록이 아니라 매 투자 후 다음 비용과 효과를 다시 계산한 추천 순서입니다.'] : ['같은 목표의 로그 상승량을 전체 재료 비용의 수급 작업량과 비교합니다.',
      '수급량은 입력한 속도로 독립·동시에 생산된다고 가정합니다. 확인된 생산 효과는 이후 수급량에 반영합니다.',
      '매 투자 후 상태와 후보를 재계산하는 제한된 탐색이며 전역 최적 순서나 실전 DPS를 의미하지 않습니다.',
      `생산 선행 투자는 단계마다 최대 ${maxSupportCandidates}개 준비 후보와 후속 목표 투자 1개를 묶어 직접 투자보다 유리한 경우만 비교합니다.`] };
}

const productionResource = { 1: '100:0', 300: '102:0', 320: '105:0', 340: '107:0', 343: '112:0',
  345: '120:0', 350: '110:0', 528: '124:0', 530: '125:0', 542: '127:0' };
const profileLog = value => value && typeof value === 'object' ? bigNumberLog10(value) : logValue(value);
function adjustedLog(before, delta, multiplier) {
  if (before === null) return null;
  if(delta&&typeof delta==='object')return delta.sign<0?subtractLog(before,delta.log10):addLog(before,delta.log10);
  if (delta !== undefined) return delta >= 0 ? addLog(before, delta === 0 ? -Infinity : Math.log10(delta))
    : subtractLog(before, Math.log10(-delta));
  return multiplier > 0 && Number.isFinite(multiplier) ? before + Math.log10(multiplier) : null;
}

// Reuse the verified candidate formulas while adding explicit state changes.
export function withSpecTransitions(candidates, data, state) {
  const actions = new Map(data.actions.map(action => [action.id, action]));
  return candidates.map(candidate => {
    if (candidate.transition) return candidate;
    const action = actions.get(candidate.id);
    if (!action) return candidate;
    const { kind, row } = action;
    const transition = { snapshot: [], inputs: {}, incomeMultipliers: {}, completed: [] };
    const setInput = (id, key, value) => { (transition.inputs[id] ||= {})[key] = value; };
    if (kind === 'eternity') {
      transition.snapshot.push({ path: ['g', action.group, String(row.Id), 'd'], value: true });
      setInput(action.id, 'completed', true); transition.completed.push(action.id);
    } else if (kind === 'merge') {
      const values = state.inputs[action.id] || {};
      const replacement = Number(values.replacementGrade);
      const group = row.Id < 20000 ? 'mystic_items' : 'system_items';
      const slots = state.snapshot.g?.[group]?.[row.Id]?.g;
      if (Array.isArray(slots)) {
        const grades = [...slots], index = grades.indexOf(replacement);
        if (index >= 0) { grades[index] = candidate.to; transition.snapshot.push({ path: ['g', group, String(row.Id), 'g'], value: grades }); }
      }
      const config = values.equippedGrades || (Array.isArray(slots) ? [...new Set(slots.filter(n => n > 0))].map(n => `${n}:${slots.filter(g => g === n).length}`).join(',') || '0' : null);
      if (config !== null) {
        const grades = new Map(config === '0' ? [] : config.split(',').map(pair => pair.split(':').map(Number)));
        if (replacement > 0) grades.set(replacement, (grades.get(replacement) || 0) - 1);
        grades.set(candidate.to, (grades.get(candidate.to) || 0) + 1);
        const nextConfig = [...grades].filter(([, count]) => count > 0).map(([grade, count]) => `${grade}:${count}`).join(',');
        for (const target of data.actions.filter(item => item.row.Id === row.Id && ['ash', 'merge'].includes(item.kind))) setInput(target.id, 'equippedGrades', nextConfig);
      }
      // The chosen replacement plan applies once; another slot is a new choice.
      transition.completed.push(action.id);
      if (replacement > 0) transition.resourceCredits = { [`${row.Id < 20000 ? 'artifact' : 'gear'}:${row.Id}:${replacement}`]: '1' };
    } else {
      transition.snapshot.push({ path: ['g', action.group, String(row.Id), 'n'], value: candidate.to });
      setInput(action.id, 'level', candidate.to);
      if (kind === 'ash') {
        const factor = (1 + row.Bonus * candidate.to / 100) / (1 + row.Bonus * candidate.from / 100);
        for (const target of data.actions.filter(item => item.row.Id === row.Id && ['ash', 'merge'].includes(item.kind))) {
          const old = state.inputs[target.id]?.targetMultiplier;
          if (old !== undefined) setInput(target.id, 'targetMultiplier', Number(old) * factor);
        }
      }
    }
    const profileUpdates = new Map();
    for (const effect of candidate.effects || []) {
      if(effect.type===70)transition.invalidateInputKeys=['affectedShare:70'];
      const share = Number(transition.inputs[action.id]?.['affectedShare:70'] ?? state.inputs[action.id]?.['affectedShare:70']);
      const layerRatio = effect.before > 0 ? effect.after / effect.before : null;
      const effectiveRatio = effect.type === 70 && Number.isFinite(share) && layerRatio > 0
        ? 1 + (layerRatio - 1) * share : layerRatio;
      if (effect.type === 70 && Number.isFinite(share) && share >= 0 && share <= 1 && effectiveRatio > 0) {
        setInput(action.id, 'affectedShare:70', share * layerRatio / effectiveRatio);
      }
      // Additive effects carry the fully propagated change of the whole stat.
      // A layer-share correction is needed only for multiplicative layers.
      const delta = effect.deltaLog10!==undefined?{log10:effect.deltaLog10,sign:effect.deltaSign}:effect.delta;
      const profileKey=profileBonusKeys[effect.type];
      const authoritative=profileUpdates.has(profileKey)?profileUpdates.get(profileKey):profileKey?profileLog(state.snapshot.b?.[profileKey]):null;
      for (const [id, values] of Object.entries(state.inputs)) {
        const key = `currentStat:${effect.type}`;
        if(!own(values,key)&&!own(transition.inputs[id],key))continue;
        const before = authoritative??logValue(transition.inputs[id]?.[key] ?? values[key]);
        if (before === null || before === -Infinity) continue;
        const after = adjustedLog(before, delta, effectiveRatio);
        if (after !== null && after !== -Infinity && Number.isFinite(after)) setInput(id, key, decimal(after));
      }
      const key = profileBonusKeys[effect.type];
      if (key) {
        const before = profileUpdates.has(key) ? profileUpdates.get(key) : profileLog(state.snapshot.b?.[key]);
        const after = adjustedLog(before, delta, effectiveRatio);
        if (after !== null && after !== -Infinity && Number.isFinite(after)) profileUpdates.set(key, after);
      }
      const resource = productionResource[effect.type];
      const productionRatio=Number.isFinite(effect.statGainLog10)?10**effect.statGainLog10:effectiveRatio;
      if (resource && productionRatio>0) transition.incomeMultipliers[resource] = (transition.incomeMultipliers[resource] || 1) * productionRatio;
    }
    for (const [key, log] of profileUpdates) {
      const magnitude = Math.floor(log / 3);
      transition.snapshot.push({ path: ['b', key], value: { c: 10 ** (log - magnitude * 3), m: magnitude } });
    }
    return { ...candidate, transition };
  });
}

export function withExistingTransitions(candidates, sources, state, { forgePrices = null } = {}) {
  // Carry intermediate leftovers across purchases rather than buying the same
  // forge batch again when a later goal can consume the previous surplus.
  const catalogs = new Map();
  return candidates.map(candidate => {
    if (candidate.transition) return candidate;
    const targetId = candidate.id.startsWith('existing:') ? candidate.id.slice('existing:'.length, candidate.id.lastIndexOf(':')) : candidate.id;
    const contentId = { beast: 'beast_stages', forbidden: 'forbidden_books', 'library-fill': 'library_bonus',
      'cosmic-library': 'time_bureau_library', archive: 'codex' }[targetId.split(':')[0]] || candidate.contentId;
    const transition = { snapshot: [], levels: {}, inputs: clone(candidate.bonusInputPatches||{}) };
    if (sources.upgrades && sources.forge && candidate.id.startsWith('existing:')) {
      if (!catalogs.has(candidate.objective)) catalogs.set(candidate.objective, buildGrowthCatalog(state.snapshot, sources, candidate.objective));
      const built = catalogs.get(candidate.objective);
      const levels = Object.fromEntries(built.tracks.map(track => [track.id, track.current]));
      const id = candidate.id.slice('existing:'.length, candidate.id.lastIndexOf(':'));
      const quote = quoteGrowthGoal(built.tracks, sources.forge, { id, to: candidate.to, levels,
        stock: state.craftedStock || {}, forgeLevel: profileRecordNumber(state.snapshot, 'forge_level'), resourcePrices: forgePrices });
      if (quote.ok) {
        transition.craftedStock = quote.quote.stock;
        candidate = { ...candidate, gainLog10: candidate.bonusEffects ? candidate.gainLog10 : quote.logGain,
          ...(forgePrices ? { forgeQuote: quote.quote } : {}),
          costs: Object.entries(quote.quote.leaves).map(([resource, amount]) => ({ resource, amount: String(amount) })),
          executionHours: String((quote.quote.seconds + quote.quote.productionSeconds) / 3600),
          actions: quote.actions.map(action => ({ id: action.id, name: action.name, from: action.from, to: action.to })) };
      }
    }
    const resource = { gold: '100:0', soul: '102:0', science: '105:0', ether: '107:0',
      dimension: '110:0', destiny: '124:0', quantum: '125:0', ash: '127:0' }[candidate.objective];
    if (resource && Number.isFinite(10 ** candidate.gainLog10)) transition.incomeMultipliers = { [resource]: 10 ** candidate.gainLog10 };
    for (const action of candidate.actions || []) {
      transition.levels[action.id] = action.to;
      const parts = action.id.split(':');
      let path;
      if (parts[0] === 'beast') {
        path = ['g', 'beast_list', parts[1], parts[2] === 'awakening' ? 'a' : 'b'];
        const row = sources.upgrades?.beasts?.find(value => String(value.Id) === parts[1]);
        const curve = row?.[parts[2] === 'awakening' ? 'ExBonus' : 'SurgeBonus'];
        const before = action.from === 0 ? 1 : curve?.[action.from - 1], after = action.to === 0 ? 1 : curve?.[action.to - 1];
        if (before > 0 && after > 0) for (const [id, values] of Object.entries(state.inputs)) {
          for (const key of Object.keys(values).filter(key => key.startsWith(`target:DivineBeast:${parts[1]}:`))) {
            const current = Number(transition.inputs[id]?.[key] ?? values[key]);
            if (current >= 0 && Number.isFinite(current)) (transition.inputs[id] ||= {})[key] = current * after / before;
          }
        }
      }
      else if (parts[0] === 'forbidden') path = ['g', 'forbidden_books', parts[1], 'd'];
      else if (parts[0] === 'cosmic-library') path = ['g', 'cosmic_lab_levels', parts[1], 'n'];
      else if (parts[0] === 'archive' && parts[1] === 'codex') path = ['r', 'codex_level', 'n'];
      else if (parts[0] === 'library-fill') {
        path = ['g', 'book_levels', parts[1], 'n'];
        const row = sources.additional?.libraries?.find(value => String(value.Id) === parts[1]);
        const capacity = state.snapshot.g?.book_levels?.[parts[1]]?.c;
        if (row?.AddCount > 0 && action.to > capacity) transition.snapshot.push({ path: ['g', 'book_levels', parts[1], 'c'], value: Math.ceil(action.to / row.AddCount) * row.AddCount });
      }
      if (!path) return { ...candidate, transition: null, note: `${candidate.note || ''} 투자 후 상태 연결이 필요합니다.` };
      transition.snapshot.push({ path, value: parts[0] === 'forbidden' ? true : action.to });
    }
    if(candidate.bonusEffects){
      const gains=new Map();
      for(const effect of candidate.bonusEffects){
        if(!Number.isInteger(effect.type)||!Number.isFinite(effect.gainLog10))throw Error('기존 콘텐츠의 실제 효과축 배율을 확인하세요.');
        gains.set(effect.type,(gains.get(effect.type)||0)+effect.gainLog10);
      }
      transition.incomeMultipliers={};
      for(const [type,gain]of gains){
        const bonusKey=profileBonusKeys[type],before=bonusKey?profileLog(state.snapshot.b?.[bonusKey]):null;
        if(before!==null&&before!==-Infinity){const log=before+gain,magnitude=Math.floor(log/3);transition.snapshot.push({path:['b',bonusKey],value:{c:10**(log-3*magnitude),m:magnitude}});}
        for(const [id,values]of Object.entries(state.inputs)){
          const key=`currentStat:${type}`;if(!own(values,key))continue;const old=before??logValue(values[key]);
          if(old!==null&&old!==-Infinity)(transition.inputs[id]||={})[key]=decimal(old+gain);
        }
        const resource=productionResource[type];
        if(resource){const ratio=10**gain;if(!(ratio>0)||!Number.isFinite(ratio))throw Error('수급량 변화 범위를 확인하세요.');transition.incomeMultipliers[resource]=ratio;}
        if(type===70)transition.invalidateInputKeys=['affectedShare:70'];
      }
    }
    return { ...candidate, targetId, contentId, comparisonBasis: 'shared-bonus-model', transition,
      note: `${candidate.note || ''} ${forgePrices ? '현재 대상 효과·공유 보너스와 제작 재료 비용을 반영한 비교입니다.' : candidate.bonusEffects?'현재 대상 효과·공유 보너스와 제련 작업량을 반영한 비교입니다.':'기존 신수 보정과 제련 작업량의 가정이 적용된 공통 목표 배율 비교입니다.'}` };
  });
}
