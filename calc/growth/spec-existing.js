import { buildGrowthCatalog } from './growth-catalog.js';
import { quoteGrowthGoal } from './forge-model.js';
import { GROWTH_OBJECTIVES } from './objectives.js';
import { CURRENCY_LABELS } from './stat-labels.js';
import { resolveLegacyBonuses } from './legacy-bonus-model.js';
import { profileRecordNumber } from './profile-growth-state.js';

// Bridge existing prerequisite-aware routes into resource-cost comparison.
// quote.requirements includes internal intermediate goods; only leaves are
// acquired externally. Base serial work is kept separate from resource farming.
export function buildExistingEfficiency(snapshot, sources, objective = 'power', { inputs = {}, sharedBonusModel = false, forgePrices = null, craftedStock = {} } = {}) {
  if (!GROWTH_OBJECTIVES.some(row => row.id === objective)) return { candidates: [], resources: {} };
  const built = buildGrowthCatalog(snapshot, sources, objective);
  const forge = sources.forge;
  const levels = Object.fromEntries(built.tracks.map(track => [track.id, track.current]));
  const outputs = new Set(forge.recipes.map(recipe => recipe.output.key));
  const candidates = [], pricingBlocked = [];
  const scope = ['gold', 'science', 'quantum', 'dimension', 'ether', 'soul', 'destiny', 'ash'].includes(objective) ? 'production' : 'current';
  for (const track of built.tracks) {
    if (track.prerequisiteOnly || !(track.current < track.cap)) continue;
    const targets = [...new Set([track.current + 1, ...(track.milestones || []).filter(level => level > track.current && level <= track.cap)])];
    for (const to of targets) {
      const quote = quoteGrowthGoal(built.tracks, forge, { id: track.id, to, levels, forgeLevel: profileRecordNumber(snapshot, 'forge_level'), resourcePrices: forgePrices, stock: craftedStock });
      if (forgePrices && !quote.ok) pricingBlocked.push({ id: `existing:${track.id}:${to}`, name: track.name, family: track.family, contentId: track.id.split(':')[0], reason: quote.reason });
      let costs, gainLog10, workSeconds = 0, actions;
      if (quote.ok) {
        costs = quote.quote.leaves;
        gainLog10 = quote.logGain;
        workSeconds = quote.quote.seconds + quote.quote.productionSeconds;
        actions = quote.actions.map(action => ({ id: action.id, name: action.name, from: action.from, to: action.to }));
      } else {
        // A pure currency action needs no forge state. Never bypass unresolved
        // prerequisites or treat unknown recipes as free inputs.
        try {
          const prerequisites = track.prerequisites?.(to, levels) || [];
          if (prerequisites.some(need => !Number.isSafeInteger(levels[need.id]) || levels[need.id] < need.to)) continue;
          const available = track.available?.(levels);
          if (available === false || typeof available === 'string') continue;
          costs = track.cost(track.current, to);
          if (Object.keys(costs).some(key => outputs.has(key) || !forge.materials[key])) continue;
          gainLog10 = track.gain(track.current, to, levels);
          actions = [{ id: track.id, name: track.name, from: track.current, to }];
        } catch { continue; }
      }
      if (!(gainLog10 > 0) || !Number.isFinite(gainLog10) || !Number.isFinite(workSeconds)) continue;
      const entries = Object.entries(costs);
      if (entries.some(([, amount]) => !Number.isFinite(amount) || amount < 0)) continue;
      candidates.push({
        id: `existing:${track.id}:${to}`, name: track.name, family: track.family,
        contentId: track.id.split(':')[0], objective, from: track.current, to, gainLog10, scope,
        comparisonBasis: objective === 'power' ? 'legacy-power' : 'stat',
        costs: entries.map(([resource, amount]) => ({ resource, amount: String(amount), amountLog10: amount ? Math.log10(amount) : -Infinity })),
        executionHours: String(workSeconds / 3600),
        source: '기존 성장 경로의 검증된 비용·효과 어댑터',
        stateProvenance: '조회 상태 및 기존 현재 상태 보충', actions,
        note: [track.note, forgePrices ? '마법서 구매 후 제작하는 경로이며 제련 시간은 효율 순위에서 제외합니다.' : workSeconds ? '원재료 수급 + 속도 보정 전의 기본 직렬 제련·서적 작업량으로 비교합니다. 완제품 재고 0 기준이며 실제 완료 시간은 아닙니다.' : '', actions.length > 1 ? `선행 투자 포함: ${actions.map(action => `${action.name} ${action.from}→${action.to}`).join(' → ')}` : ''].filter(Boolean).join(' '),
      });
    }
  }
  const resources = Object.fromEntries(Object.entries(forge.materials).map(([key, material]) => [key, {
    name: material.name,
    snapshotKey: Object.entries(CURRENCY_LABELS).find(([, name]) => name === material.name)?.[0] || null,
  }]));
  const costBlocked = pricingBlocked.filter(row => !candidates.some(candidate => candidate.id === row.id));
  if (!sharedBonusModel) return { candidates, resources, blocked: costBlocked };
  const contentIds = { beast:'beast_stages', forbidden:'forbidden_books', 'library-fill':'library_bonus', 'cosmic-library':'time_bureau_library', archive:'codex' };
  const ready = [], blocked = costBlocked.map(row => ({ ...row, contentId: contentIds[row.contentId] || row.contentId })), definitions = new Map();
  for (const row of candidates) {
    const candidate = { ...row, contentId: contentIds[row.contentId] || row.contentId };
    const resolved = resolveLegacyBonuses(candidate, snapshot, sources, inputs);
    for (const definition of resolved.inputDefinitions) definitions.set(definition.id, definition);
    if (resolved.error) { blocked.push({ ...candidate, reason: resolved.error }); continue; }
    if (!(resolved.gainLog10 > 0)) continue;
    ready.push({ ...candidate, gainLog10: resolved.gainLog10, bonusEffects: resolved.bonusEffects, bonusInputPatches: resolved.bonusInputPatches, stateProvenance: resolved.stateProvenance,
      note: `${candidate.note} 효과는 현재 대상의 실제 보정값 및 독립 추가 보너스를 기준으로 계산합니다.` });
  }
  return { candidates: ready, blocked, inputDefinitions: [...definitions.values()], resources };
}
