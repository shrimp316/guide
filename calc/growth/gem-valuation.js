import { GEM_PURCHASE_PRICES } from './gem-forging.js';
import { quoteForge } from './forge-model.js';

// Keep secondary comparisons on the same assumptions as the deployed planner.
export const GEM_PER_SPELL_BOOK = GEM_PURCHASE_PRICES['103:0'];
export const SPELL_BOOKS_PER_GEM = 1 / GEM_PER_SPELL_BOOK;
export const addGemLogs = (a, b) => a === -Infinity ? b : b === -Infinity ? a
  : Math.max(a, b) + Math.log1p(10 ** -Math.abs(a - b)) / Math.LN10;
export const gemDecimal = log => log === -Infinity ? '0' : log < 12 && log > -6
  ? String(Number((10 ** log).toPrecision(14))) : `${10 ** (log - Math.floor(log))}e${Math.floor(log)}`;

const aliases = { Gem: '1:0', gems: '1:0', SpellBook: '103:0', spellBook: '103:0', Rune: '14:0', Ether: '107:0' };
export function canonicalGemResource(resource, definitions = {}) {
  const name = definitions[resource]?.snapshotKey;
  if (Object.hasOwn(aliases, resource)) return aliases[resource];
  if (Object.hasOwn(aliases, name)) return aliases[name];
  if (Object.hasOwn(definitions, resource)) return resource;
  const matches = Object.entries(definitions).filter(([, definition]) => definition?.snapshotKey === resource).map(([key]) => key);
  return matches.length === 1 ? matches[0] : resource;
}

/** Standalone comparisons use full batches from the existing forge planner.
 * No reverse exchange, average fractional batch, or new primary planner is
 * introduced. Within one candidate, intermediate leftovers are shared; actual
 * account stock never discounts the full investment's valuation.
 */
export function createGemValuation({ recipes = [], forgeLevel = null, resources = {}, context = 'main' } = {}) {
  const prices = {}, excluded = {};
  for (const [resource, unit] of Object.entries(GEM_PURCHASE_PRICES)) {
    if (unit > 0) prices[resource] = { gemLog10: Math.log10(unit), gemValue: String(unit),
      source: resource === '103:0' ? `지정 환산비: 마법서 1개 = 보석 ${unit}개` : '고정 기준: 보석 1개' };
    else excluded[resource] = { source: '현재 계산 기준에서 가치 평가 제외', excludedResources: [resource] };
  }
  const canonical = key => canonicalGemResource(key, resources);
  const priceOf = resource => Object.hasOwn(prices, canonical(resource)) ? prices[canonical(resource)] : null;
  const exclusionOf = resource => Object.hasOwn(excluded, canonical(resource)) ? excluded[canonical(resource)] : null;
  const materials = { ...resources };
  for (const resource of Object.keys(GEM_PURCHASE_PRICES)) materials[resource] ||= { name: resource };
  // All additional names originate in known recipe inputs/outputs; adding a
  // label does not establish a price for an otherwise unpriced ingredient.
  for (const recipe of recipes) {
    if (recipe.output?.key) materials[recipe.output.key] ||= { name: recipe.output.key };
    for (const resource of Object.keys(recipe.inputs || {})) materials[resource] ||= { name: resource };
  }
  const catalog = { materials, recipes };
  function forge(requirements) {
    if (context !== 'main') return { ok: false, reason: '신세계에 메인 세계 제작 조건을 적용하지 않습니다.' };
    if (!Number.isSafeInteger(forgeLevel) || forgeLevel < 0) return { ok: false, reason: '제작 재료 환산에 필요한 제련 레벨이 확인되지 않았습니다.' };
    return quoteForge(requirements, catalog, { forgeLevel, resourcePrices: GEM_PURCHASE_PRICES });
  }
  function summarizeLeaves(leaves) {
    let gemCostLog10 = -Infinity;
    const excludedResources = [];
    for (const [resource, amount] of Object.entries(leaves)) {
      if (!(amount > 0)) continue;
      if (GEM_PURCHASE_PRICES[resource] > 0) gemCostLog10 = addGemLogs(gemCostLog10, Math.log10(amount) + Math.log10(GEM_PURCHASE_PRICES[resource]));
      else excludedResources.push(resource);
    }
    return { gemCostLog10, excludedResources };
  }
  function quoteCosts(costs) {
    let pricedGemCostLog10 = -Infinity;
    const unpricedCosts = [], excludedValuationCosts = [], valuationExclusions = new Set(), costDetails = new Map(), requirements = {};
    for (const cost of costs) {
      const { resource, amount, amountLog10 } = cost;
      const price = priceOf(resource), exclusion = exclusionOf(resource);
      const details = { gemUnitValue: price?.gemValue ?? null, valuationSource: price?.source || exclusion?.source || null, recipeIds: [], valuationExcludedResources: exclusion?.excludedResources || [] };
      costDetails.set(resource, details);
      if (amountLog10 === -Infinity) continue;
      if (price) { pricedGemCostLog10 = addGemLogs(pricedGemCostLog10, amountLog10 + price.gemLog10); continue; }
      if (exclusion) {
        excludedValuationCosts.push({ ...cost, reason: exclusion.source, excludedResources: exclusion.excludedResources });
        exclusion.excludedResources.forEach(key => valuationExclusions.add(key)); continue;
      }
      const quantity = Number(amount);
      let quote;
      if (!Number.isFinite(quantity) || quantity < 0 || quantity > Number.MAX_SAFE_INTEGER) quote = { ok: false, reason: '제작 재료 수량이 정확한 계산 범위를 넘었습니다.' };
      else quote = forge({ [resource]: quantity });
      if (!quote.ok) { unpricedCosts.push({ ...cost, reason: quote.reason }); continue; }
      requirements[resource] = quantity;
      const summary = summarizeLeaves(quote.leaves);
      details.valuationSource = '현재 제련식의 전체 배치 재료 비용';
      details.recipeIds = Object.keys(quote.crafts);
      details.valuationExcludedResources = summary.excludedResources;
      summary.excludedResources.forEach(key => valuationExclusions.add(key));
      if (summary.gemCostLog10 === -Infinity) excludedValuationCosts.push({ ...cost, reason: '제작 재료가 모두 현재 가치 평가 제외 대상입니다.', excludedResources: summary.excludedResources });
    }
    // Quote accepted crafted resources together so shared intermediates and
    // leftover batches are not charged independently more than once.
    let forgeQuote = null;
    if (Object.keys(requirements).length) {
      forgeQuote = forge(requirements);
      if (!forgeQuote.ok) throw new Error(forgeQuote.reason);
      const summary = summarizeLeaves(forgeQuote.leaves);
      pricedGemCostLog10 = addGemLogs(pricedGemCostLog10, summary.gemCostLog10);
    }
    return { pricedGemCostLog10, unpricedCosts, excludedValuationCosts, valuationExclusions: [...valuationExclusions], costDetails, forgeQuote };
  }
  return { prices, excluded, canonical, priceOf, exclusionOf, quoteCosts,
    basis: 'gem', gemsPerSpellBook: GEM_PER_SPELL_BOOK, spellBooksPerGem: SPELL_BOOKS_PER_GEM };
}
