import { buildSpecEfficiency, specObjectives } from './spec-efficiency.js';
import { buildFullGrowthEfficiency } from './full-growth-adapters.js';
import { buildSupplementaryGrowth } from './supplementary-growth.js';
import { buildAdvancedGrowth } from './advanced-growth.js';
import { buildNewWorldGrowth } from './new-world-growth.js';
import { buildExistingEfficiency } from './spec-existing.js';
import { withSpecTransitions, withExistingTransitions } from './unified-growth.js';
import { applyStateInputs, knownStateValue, stateInputDefinitions } from './state-input-model.js';
import { logValue } from './engine.js';
import { PROFILE_RESOURCE_KEYS } from './profile-bonuses.js';
import { withGemForging } from './gem-forging.js';

function snapshotAmount(value) {
  if (value && typeof value === 'object' && Number.isFinite(value.c) && value.c >= 0 && Number.isSafeInteger(value.m ?? 0)) return `${value.c}e${3 * (value.m ?? 0)}`;
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return String(value);
  if (typeof value === 'string') { try { return logValue(value) === null ? '' : value; } catch { return ''; } }
  return '';
}
export function mergeResourceDefinitions(...maps) {
  const merged = {};
  for (const definitions of maps) for (const [key, definition] of Object.entries(definitions || {})) {
    const previous = merged[key] || {};
    merged[key] = { ...previous, ...definition,
      snapshotKey: definition.snapshotKey || previous.snapshotKey || null,
      incomeSnapshotKey: definition.incomeSnapshotKey || previous.incomeSnapshotKey || null,
      name: /[가-힣]/.test(definition.name || '') ? definition.name : /[가-힣]/.test(previous.name || '') ? previous.name : definition.name || previous.name || key,
    };
  }
  return merged;
}

export function createUnifiedCandidateBuilder({datasets, profile: account, objective = 'power', context = 'main', manual = null, forgePrices = null}) {
function buildCandidates(state, { includeSupport = true, objectiveOverride = null } = {}) {
  const options = { objective: objectiveOverride || objective, inputs: state.inputs, context };
  const legacyState = supplementLegacyState(state, options.context);
  state = { ...state, snapshot: legacyState.snapshot };
  const empty = { candidates: [], blocked: [], completed: [], inputDefinitions: [], resources: {}, objectives: [] };
  const full = options.context === 'main' ? buildFullGrowthEfficiency(state.snapshot, datasets.full, options) : empty;
  const supplementary = buildSupplementaryGrowth(state.snapshot, datasets.supplementary, options);
  const specGoals = specObjectives(datasets.spec);
  const spec = options.context === 'main' && specGoals.some(goal => goal.id === options.objective) ? buildSpecEfficiency(state.snapshot, datasets.spec, options) : { ...empty, objectives: options.context === 'main' ? specGoals : [] };
  const prices = options.context === 'main' ? forgePrices : null;
  const legacy = options.context === 'main' ? buildExistingEfficiency(state.snapshot, { ...datasets.sources, full: datasets.full }, options.objective, { inputs: state.inputs, sharedBonusModel: true, forgePrices: prices, craftedStock: state.craftedStock }) : empty;
  const advanced = options.context === 'main' ? buildAdvancedGrowth(state.snapshot, datasets.advanced, options) : empty;
  const newWorld = options.context === 'new-world' ? buildNewWorldGrowth(state.snapshot, datasets.newWorld, options) : empty;
  const all = [full, supplementary, advanced, newWorld, spec, legacy];
  const unique = rows => [...new Map(rows.map(row => [row.id, row])).values()];
  const automaticNames = new Set(all.flatMap(built => [...(built.candidates || []), ...(built.inputDefinitions || [])]).map(row => `${row.contentId}:${row.name}`));
  const definitions = mergeResourceDefinitions(...all.map(built => built.resources));
  const manualCandidates = [], manualBlocked = [];
  if (manual && manual.communityId === account?.communityId && manual.objective === options.objective) {
    for (const row of [...manual.ranked, ...manual.excluded]) {
      if ((row.context || 'main') !== options.context) continue;
      const id = `manual:${row.id}`;
      const base = { ...row, id, objective: options.objective, family: '게임 표시값으로 직접 확인', from: '현재', to: '1회 적용' };
      if (automaticNames.has(`${row.contentId}:${row.name}`)) { manualBlocked.push({ ...base, reason: '같은 이름의 공식 계산 항목이 있습니다. 통합 추천의 현재 상태 보충을 사용하세요.' }); continue; }
      if (row.reason) { manualBlocked.push(base); continue; }
      const costs = row.costs.map(cost => {
        const resource = Object.entries(definitions).find(([key, value]) => key === cost.resource || value.snapshotKey === cost.resource)?.[0] || cost.resource;
        definitions[resource] ||= { name: cost.resource, snapshotKey: Object.hasOwn(account.snapshot.c || {}, cost.resource) ? cost.resource : null };
        return { ...cost, resource };
      });
      const transition = { completed: [id] };
      const productionResource = { gold: '100:0', soul: '102:0', science: '105:0', ether: '107:0', dimension: '110:0', destiny: '124:0', quantum: '125:0', ash: '127:0' }[options.objective];
      if (row.scope === 'production' && productionResource && Number.isFinite(10 ** row.gainLog10)) transition.incomeMultipliers = { [productionResource]: 10 ** row.gainLog10 };
      manualCandidates.push({ ...base, costs, executionHours: row.executionHours || '0', transition,
        note: '게임에서 사용자가 확인한 비용·효과를 1회 적용한 시나리오입니다. 다음 단계의 자동 공식이 확인된 것은 아닙니다.' });
    }
  }
  const built = {
    candidates: unique([...full.candidates, ...supplementary.candidates, ...advanced.candidates, ...newWorld.candidates, ...withSpecTransitions(spec.candidates, datasets.spec, state), ...withExistingTransitions(legacy.candidates, datasets.sources, state, { forgePrices: prices }), ...manualCandidates]),
    blocked: unique([...all.flatMap(built => built.blocked || []), ...manualBlocked, ...legacyState.blocked]),
    completed: unique(all.flatMap(built => built.completed || [])),
    inputDefinitions: unique([...all.flatMap(built => built.inputDefinitions || []), ...legacyState.inputDefinitions]),
    resources: definitions,
    objectives: unique(all.flatMap(built => built.objectives || [])),
    coverage: all.map(built => built.coverage).filter(Boolean).join(' / '),
    contentCoverage: full.contentCoverage || full.families || [],
  };
  built.availableCurrencies = [...new Set(built.candidates.flatMap(row => (row.costs || []).map(cost => cost.resource)))];
  if (prices) {
    const converted = withGemForging(built.candidates, { ...datasets.sources.forge, materials: { ...datasets.sources.forge.materials, ...definitions } }, state, prices);
    built.candidates = converted.candidates;
    built.blocked = unique([...built.blocked, ...converted.blocked]);
  }
  if (includeSupport && options.context === 'main') {
    const goals = { '100:0': 'gold', '102:0': 'soul', '105:0': 'science', '107:0': 'ether', '110:0': 'dimension', '112:0': 'stat:343', '124:0': 'destiny', '125:0': 'quantum', '127:0': 'ash' };
    const used = new Set(built.candidates.flatMap(row => row.costs || []).map(cost => cost.resource));
    const support = [...new Set([...used].map(key => goals[key]).filter(goal => goal && goal !== options.objective))].map(objectiveOverride => buildCandidates(state, { includeSupport: false, objectiveOverride }));
    const existing = new Set(built.candidates.map(row => row.id));
    built.supportCandidates = unique(support.flatMap(row => row.candidates).filter(row => !existing.has(row.id) && Object.keys(row.transition?.incomeMultipliers || {}).some(key => used.has(key))));
    built.resources = mergeResourceDefinitions(built.resources, ...support.map(row => row.resources));
    const definitions = new Map(built.inputDefinitions.map(row => [row.id, row]));
    for (const definition of support.flatMap(row => row.inputDefinitions)) {
      const original = definitions.get(definition.id);
      definitions.set(definition.id, original ? { ...original, fields: [...new Map([...definition.fields, ...original.fields].map(field => [field.key, field])).values()] } : definition);
    }
    built.inputDefinitions = [...definitions.values()];
  }
  return built;
}
function supplementLegacyState(state, context) {
  if (context !== 'main') return { snapshot: state.snapshot, inputDefinitions: [], blocked: [] };
  const definitions = stateInputDefinitions(datasets.sources), inputDefinitions = [], blocked = [], changes = [];
  for (const definition of definitions) {
    const id = `legacy-state:${definition.id}`, entered = state.inputs[id] || {}, values = {};
    const fields = definition.fields.map(field => {
      const original = knownStateValue(account.snapshot, definition, field);
      const simulated = knownStateValue(state.snapshot, definition, field);
      const input = entered[field.key];
      if (simulated === null && original === null && input !== undefined && input !== '') values[field.key] = input;
      return { ...field, type: 'number', value: original ?? input ?? simulated, source: original !== null ? '공개통계' : input !== undefined && input !== '' ? '사용자입력' : '미제공' };
    });
    if (!fields.some(field => field.source !== '공개통계')) continue;
    inputDefinitions.push({ id, name: definition.name, family: definition.section, fields });
    if (Object.keys(values).length) changes.push({ id: definition.id, mode: 'missing', values });
  }
  let snapshot = state.snapshot;
  for (const change of changes) {
    try { snapshot = applyStateInputs({ snapshot }, definitions, [change]).snapshot; }
    catch (error) { const definition = definitions.find(row => row.id === change.id); blocked.push({ id: `legacy-state:${change.id}`, name: definition.name, family: definition.section, reason: error.message }); }
  }
  return { snapshot, inputDefinitions, blocked };
}

// In gem mode, fixed-rank Destiny blessings change only multiplicative global
// bonus totals. Other admitted adapters keep their gem cost and their marginal
// gain stays constant or decreases as these totals grow. This lets the engine
// use the current competing score as a conservative bound, then rebuild all
// candidates at each boundary. Time-mode production benefits are not covered.
if (context === 'main' && forgePrices) buildCandidates.blessingBatch = (state, id, count) => {
  const options = { objective, inputs: state.inputs, context, blessingCounts: { [id]: count } };
  const built = buildAdvancedGrowth(state.snapshot, datasets.advanced, options);
  const converted = withGemForging(built.candidates.filter(row => row.id === id), datasets.sources.forge, state, forgePrices);
  return converted.candidates[0] || null;
};
return buildCandidates;
}

export function automaticResourceValue(profile, context, key, field, definitions) {
  if (context === 'new-world') return '';
  const definition = definitions[key] || {};
  const snapshotKey = field === 'balance' ? PROFILE_RESOURCE_KEYS[key] || definition.snapshotKey || key : definition.incomeSnapshotKey;
  return snapshotKey ? snapshotAmount(profile?.snapshot?.c?.[snapshotKey]) : '';
}
export function unifiedResourceValues(profile, definitions, { context = 'main', objective = 'power', inputs = {}, manual = null } = {}) {
  const manualValues = {};
  if (manual && manual.communityId === profile?.communityId && manual.objective === objective) for (const row of manual.ranked.filter(row => (row.context || 'main') === context)) for (const cost of row.costs) {
    const key = Object.entries(definitions).find(([id, definition]) => id === cost.resource || definition.snapshotKey === cost.resource)?.[0];
    if (key) manualValues[key] = { balance: cost.balance, incomePerHour: cost.incomePerHour };
  }
  return Object.fromEntries(Object.entries(definitions).map(([key]) => [key, Object.fromEntries(['balance', 'incomePerHour'].map(field => {
    const automatic = automaticResourceValue(profile, context, key, field, definitions);
    return [field, automatic !== '' ? automatic : inputs[key]?.[field] ?? manualValues[key]?.[field] ?? ''];
  }))]));
}
