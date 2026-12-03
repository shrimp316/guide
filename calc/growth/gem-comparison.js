import { logValue } from './engine.js';
import { createGemValuation, addGemLogs, gemDecimal, GEM_PER_SPELL_BOOK } from './gem-valuation.js';

const prohibited = new Set(['__proto__', 'constructor', 'prototype']);
const subtractLog = (a, b) => b === -Infinity ? a : a <= b ? -Infinity
  : a + Math.log10(-Math.expm1((b - a) * Math.LN10));

function normalizedResources(resources, valuation) {
  const result = {};
  // Canonical profile balances win over older aliases of the same resource.
  for (const [key, values] of Object.entries(resources || {}).sort(([a], [b]) =>
    Number(a === valuation.canonical(a)) - Number(b === valuation.canonical(b)))) {
    const canonical = valuation.canonical(key);
    if (prohibited.has(canonical)) throw new Error('재화 식별자가 올바르지 않습니다.');
    result[canonical] = { balance: values?.balance };
  }
  return result;
}

// Quote one standalone investment. The deployed unified recommendation engine
// remains authoritative for route building, progression and crafted leftovers.
export function quoteGemCandidate(candidate, resources = {}, valuation = createGemValuation(), objective = 'power') {
  if (candidate.objective && candidate.objective !== objective) throw new Error('선택한 목표와 다른 효과입니다.');
  if (!(candidate.gainLog10 > 0) || !Number.isFinite(candidate.gainLog10)) throw new Error('목표 상승 효과를 확인할 수 없습니다.');
  if (!['current', 'production', undefined].includes(candidate.scope) && !candidate.normalizedToObjective) throw new Error('기간·환생·향후 보상은 선택 목표의 동일한 비교 기간으로 환산해야 합니다.');
  if (!Array.isArray(candidate.costs)) throw new Error('투자 비용이 확인되지 않았습니다.');
  const amounts = new Map();
  for (const cost of candidate.costs) {
    if (typeof cost.resource !== 'string' || !cost.resource || prohibited.has(cost.resource)) throw new Error('비용 재화를 확인하세요.');
    const resource = valuation.canonical(cost.resource), amount = logValue(cost.amount, '투자 비용');
    if (typeof resource !== 'string' || prohibited.has(resource)) throw new Error('재화 식별자가 올바르지 않습니다.');
    if (amount === null) throw new Error('투자 비용이 확인되지 않았습니다.');
    amounts.set(resource, addGemLogs(amounts.get(resource) ?? -Infinity, amount));
  }
  const executionLog = logValue(candidate.executionHours ?? '0', '실행 작업 시간');
  if (executionLog === null) throw new Error('실행 작업 시간을 확인하세요.');
  const stock = normalizedResources(resources, valuation), shortages = [], unknownResources = [];
  const costs = [...amounts].map(([resource, amountLog10]) => ({ resource, amount: gemDecimal(amountLog10), amountLog10 }));
  const quoted = valuation.quoteCosts(costs);
  for (const cost of costs) {
    Object.assign(cost, quoted.costDetails.get(cost.resource));
    if (cost.amountLog10 === -Infinity) continue;
    const balance = logValue(stock[cost.resource]?.balance, '현재 보유량');
    if (balance === null) unknownResources.push(cost.resource);
    else if (balance + 1e-12 < cost.amountLog10) {
      const amountLog10 = subtractLog(cost.amountLog10, balance);
      shortages.push({ resource: cost.resource, amount: gemDecimal(amountLog10), amountLog10 });
    }
  }
  const { pricedGemCostLog10, unpricedCosts, excludedValuationCosts, valuationExclusions, forgeQuote } = quoted;
  const excludedOnly = pricedGemCostLog10 === -Infinity && excludedValuationCosts.length > 0;
  // Match the deployed purchase assumptions: the five explicit zero-price
  // resources remain comparable, while genuinely unknown prices never do.
  const rankable = unpricedCosts.length === 0;
  return { ...candidate, costs, unpricedCosts, excludedValuationCosts, valuationExclusions, rankable,
    valuationStatus: unpricedCosts.length ? 'unpriced' : excludedOnly ? 'excluded-only' : 'complete',
    pricedGemCostLog10, pricedGemCostText: gemDecimal(pricedGemCostLog10),
    gemCostLog10: rankable ? pricedGemCostLog10 : null, gemCostText: rankable ? gemDecimal(pricedGemCostLog10) : null,
    bookCostText: rankable ? gemDecimal(pricedGemCostLog10 - Math.log10(GEM_PER_SPELL_BOOK)) : null,
    scoreLog: !rankable ? null : pricedGemCostLog10 === -Infinity ? Infinity : Math.log10(candidate.gainLog10) - pricedGemCostLog10,
    readiness: { status: shortages.length ? 'shortfall' : unknownResources.length ? 'unknown' : 'ready', shortages, unknownResources },
    // Primary withGemForging reserves forgeQuote for costs already expanded
    // into leaves. This standalone quote deliberately keeps original costs.
    executionHours: gemDecimal(executionLog), comparisonBasis: 'gem', valuationForgeQuote: forgeQuote,
  };
}
