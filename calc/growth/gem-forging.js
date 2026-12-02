import { logValue } from './engine.js';
import { quoteForge } from './forge-model.js';
import { profileRecordNumber } from './profile-growth-state.js';

// User-selected purchase assumptions, not a claim about current shop inventory.
export const GEM_PURCHASE_PRICES = Object.freeze({
  '1:0': 1, '103:0': 0.4, '14:0': 0, '107:0': 0, '22:0': 0, '26:0': 0, '109:0': 0,
});
const addLogs = (a, b) => a === -Infinity ? b : b === -Infinity ? a
  : Math.max(a, b) + Math.log1p(10 ** -Math.abs(a - b)) / Math.LN10;
const decimal = log => log === -Infinity ? '0' : log < 12 && log > -6
  ? String(Number((10 ** log).toPrecision(14))) : `${10 ** (log - Math.floor(log))}e${Math.floor(log)}`;

export function withGemForging(candidates, catalog, state, prices = GEM_PURCHASE_PRICES) {
  const ready = [], blocked = [];
  for (const candidate of candidates) {
    try {
      if (!Array.isArray(candidate.costs)) throw new Error('투자 재료 비용이 확인되지 않았습니다.');
      let materialCosts = candidate.costs, forgeQuote = candidate.forgeQuote;
      // Existing prerequisite routes already carry a priced forge quote and its
      // simulated leftovers. Other adapters can enter through their raw costs.
      if (!forgeQuote && materialCosts.some(cost => !Object.hasOwn(prices, cost.resource) && logValue(cost.amount) !== -Infinity)) {
        const requirements = {};
        for (const cost of materialCosts) {
          const log = logValue(cost.amount, '제작 재료 수량');
          if (log === null) throw new Error('투자 재료 수량이 확인되지 않았습니다.');
          const amount = log === -Infinity ? 0 : Number(cost.amount);
          if (!Number.isFinite(amount) || amount < 0 || amount > Number.MAX_SAFE_INTEGER) throw new Error('제작 재료 수량이 정확한 계산 범위를 넘었습니다.');
          requirements[cost.resource] = (requirements[cost.resource] || 0) + amount;
          if (requirements[cost.resource] > Number.MAX_SAFE_INTEGER) throw new Error('제작 재료 합계가 정확한 계산 범위를 넘었습니다.');
        }
        const unknown = Object.keys(requirements).find(key => requirements[key] > 0 && !Object.hasOwn(prices, key) && !catalog.recipes.some(recipe => recipe.output.key === key));
        if (unknown) throw new Error(`${catalog.materials[unknown]?.name || unknown}: 보석 환산 단가 또는 제작식이 없습니다.`);
        forgeQuote = quoteForge(requirements, catalog, {
          forgeLevel: profileRecordNumber(state.snapshot, 'forge_level'), stock: state.craftedStock || {}, resourcePrices: prices,
        });
        if (!forgeQuote.ok) throw new Error(forgeQuote.reason);
        materialCosts = Object.entries(forgeQuote.leaves).map(([resource, amount]) => ({ resource, amount: String(amount) }));
      }
      const materials = new Map();
      let total = -Infinity;
      for (const cost of materialCosts) {
        const amountLog10 = logValue(cost.amount, '재료 비용');
        if (amountLog10 === null) throw new Error('투자 재료 비용이 확인되지 않았습니다.');
        if (amountLog10 === -Infinity) continue;
        const unit = prices[cost.resource];
        if (!Object.hasOwn(prices, cost.resource) || !(unit >= 0) || !Number.isFinite(unit)) throw new Error(`${catalog.materials[cost.resource]?.name || cost.resource}: 보석 환산 단가가 없습니다.`);
        const previous = materials.get(cost.resource);
        materials.set(cost.resource, { resource: cost.resource, amountLog10: addLogs(previous?.amountLog10 ?? -Infinity, amountLog10), gemUnitPrice: unit });
        if (unit > 0) total = addLogs(total, amountLog10 + Math.log10(unit));
      }
      const transition = forgeQuote && candidate.transition ? { ...candidate.transition, craftedStock: forgeQuote.stock } : candidate.transition;
      ready.push({ ...candidate, transition,
        costs: [{ resource: '1:0', amount: decimal(total) }], executionHours: '0',
        gemMaterials: [...materials.values()], forgeCrafts: forgeQuote?.crafts || {},
        forgeRequirements: forgeQuote?.requirements || {},
        // Reference workload only; never included in gem-efficiency ranking.
        baseForgeHours: forgeQuote ? (forgeQuote.seconds + forgeQuote.productionSeconds) / 3600 : null,
        gemConversion: true,
      });
    } catch (error) { blocked.push({ ...candidate, reason: error.message }); }
  }
  return { candidates: ready, blocked };
}
