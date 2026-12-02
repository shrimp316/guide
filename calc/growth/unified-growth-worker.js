import { createUnifiedCandidateBuilder, unifiedResourceValues } from './unified-candidates.js';
import { recommendUnifiedGrowth } from './unified-growth.js';
import { GEM_PURCHASE_PRICES } from './gem-forging.js';

let datasets;
self.onmessage = ({ data }) => {
  if (data.type === 'init') { datasets = data.datasets; return; }
  if (data.type !== 'calculate') return;
  const { requestId, profile, inputs, resourceInputs, context, steps, manual, focusContent } = data;
  const comparisonMode = data.comparisonMode || 'currency', currency = data.currency || '1:0';
  const buildOptions = { includeSupport: comparisonMode === 'time' };
  const forgePrices = comparisonMode === 'currency' && currency === '1:0' && context === 'main' ? GEM_PURCHASE_PRICES : null;
  let objective = data.objective;
  try {
    if (!datasets) throw new Error('계산용 원본 데이터가 준비되지 않았습니다.');
    let build = createUnifiedCandidateBuilder({ datasets, profile, objective, context, manual, forgePrices });
    const seed = { snapshot: profile.snapshot, inputs, resources: {}, levels: {}, craftedStock: {}, completed: [], step: 0 };
    let initial = build(seed, buildOptions);
    const contains = value => [...value.candidates, ...value.inputDefinitions, ...value.completed].some(row => row.contentId === focusContent);
    if (focusContent && !contains(initial)) for (const goal of initial.objectives) {
      if (goal.id === objective) continue;
      const alternative = build(seed, { includeSupport: false, objectiveOverride: goal.id });
      if (!contains(alternative)) continue;
      objective = goal.id;
      build = createUnifiedCandidateBuilder({ datasets, profile, objective, context, manual, forgePrices });
      initial = build(seed, buildOptions); break;
    }
    const resources = unifiedResourceValues(profile, initial.resources, { inputs: resourceInputs, objective, context, manual });
    let first = true;
    const result = recommendUnifiedGrowth({ snapshot: profile.snapshot, inputs, resources, objective, steps, comparisonMode, currency,
      stepBasis: 'group', maxCalculationMs: 90000,
      buildCandidates: (state, options) => { if (first) { first = false; return initial; } return build(state, options); },
    });
    // The simulation copy can be large; the screen only needs its resulting route.
    const { state: simulationState, ...displayResult } = result;
    self.postMessage({ requestId, objective, initial, result: displayResult });
  } catch (error) { self.postMessage({ requestId, error: error.message || String(error) }); }
};
