import { searchLabels } from './search-labels.js';
import { getArchivePreparationRecipes } from './archive-upgrades.js';
import { formatGain, formatLog, logValue } from './engine.js';
import { renderRoadmap } from './upgrade-roadmap.js';
import { groupConsecutiveRoute, routePresentation, blessingBreakdown, blessingOrderPreview } from './route-display.js';
import { getManualUnifiedScenario } from './content-ui.js';
import { automaticResourceValue, unifiedResourceValues } from './unified-candidates.js';
import { formatTotalPowerGain, POWER_PER_GEM_NOTE } from './power-per-gem.js';
import { growthViewStore } from './shared-growth-view.js';
import { candidatePresentation, fieldPresentation } from './candidate-presentation.js';

const $ = id => document.getElementById(id);
const node = (tag, text = '', className = '') => Object.assign(document.createElement(tag), { textContent: text, className });
let account = null, inputs = {}, resourceInputs = {}, datasets, initial, result, version = 0;
let calculator = null, pendingCalculation = null, calculationId = 0;
const ready = Promise.all(['spec-efficiency-data', 'full-growth-data', 'supplementary-growth-data', 'advanced-growth-data', 'content-registry', 'forge-data', 'upgrade-data', 'additional-data', 'unlock-data', 'direct-data', 'archive-data', 'training-data', '../new-world/data'].map(async name => {
  const response = await fetch(new URL(`${name}.json`, import.meta.url));
  if (!response.ok) throw new Error('통합 추천 데이터를 불러오지 못했습니다. 새로고침 후 다시 시도하세요.');
  return response.json();
})).then(([spec, full, supplementary, advanced, registry, forge, upgrades, additional, unlocks, direct, archive, training, newWorld]) => {
  datasets = { spec, full, supplementary, advanced, registry, newWorld, sources: {
    forge: { ...forge, recipes: [...forge.recipes, ...getArchivePreparationRecipes(archive)], materials: { ...forge.materials, ...additional.materials, ...direct.materials, ...archive.materials, ...training.materials } },
    upgrades, additional, unlocks, direct, archive, training,
  } };
});
ready.catch(() => {});

function cancelCalculation() {
  if (pendingCalculation) { clearTimeout(pendingCalculation.timer); pendingCalculation.reject(new DOMException('이전 추천 계산이 취소되었습니다.', 'AbortError')); pendingCalculation = null; }
  calculator?.terminate(); calculator = null;
}
function calculate(request) {
  if (pendingCalculation) cancelCalculation();
  if (!calculator) {
    const worker = new Worker(new URL('unified-growth-worker.js', import.meta.url), { type: 'module' });
    calculator = worker;
    worker.onmessage = ({ data }) => {
      if (calculator !== worker || data.requestId !== pendingCalculation?.id) return;
      const current = pendingCalculation; pendingCalculation = null; clearTimeout(current.timer);
      if (data.error) current.reject(new Error(data.error)); else current.resolve(data);
    };
    worker.onerror = event => {
      if (calculator !== worker) return;
      const current = pendingCalculation; pendingCalculation = null;
      if (current) { clearTimeout(current.timer); current.reject(new Error(event.message || '통합 추천 계산 중 오류가 발생했습니다.')); }
      worker.terminate(); calculator = null;
    };
    worker.postMessage({ type: 'init', datasets });
  }
  const id = ++calculationId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (pendingCalculation?.id !== id) return;
      pendingCalculation = null; calculator?.terminate(); calculator = null;
      reject(new Error('계산이 120초를 넘었습니다. 추천 단계 수를 줄여 다시 시도하세요.'));
    }, 120000);
    pendingCalculation = { id, resolve, reject, timer };
    calculator.postMessage({ type: 'calculate', requestId: id, ...request });
  });
}

function automaticResource(key, field, definitions) {
  return automaticResourceValue(account, $('unified-context').value, key, field, definitions);
}
function resourceValues(definitions) {
  return unifiedResourceValues(account, definitions, {context: $('unified-context').value, objective: $('unified-objective').value || 'power', inputs: resourceInputs, manual: getManualUnifiedScenario()});
}
function resourceName(key) { return initial?.resources?.[key]?.name || key; }
function currencyMode() { return $('unified-mode').value === 'currency'; }
function gemForgeMode() { return currencyMode() && $('unified-currency').value === '1:0' && $('unified-context').value === 'main'; }
function drawComparisonControls() {
  const currency = $('unified-currency').value || '1:0';
  const used = new Set(['1:0', currency, ...(initial.availableCurrencies || initial.candidates.flatMap(row => (row.costs || []).map(cost => cost.resource)))]);
  $('unified-currency').replaceChildren(...[...used].sort((a, b) => a === '1:0' ? -1 : b === '1:0' ? 1 : resourceName(a).localeCompare(resourceName(b), 'ko-KR')).map(key => new Option(resourceName(key), key)));
  $('unified-currency').value = currency;
  $('unified-currency-label').hidden = !currencyMode();
  $('unified-acquisition').hidden = currencyMode();
  $('unified-basis-note').textContent = gemForgeMode()
    ? '보석 직접 강화와 마법서 구매 → 제련 → 스펙업을 함께 비교합니다. 마법서 1권 = 보석 0.4개, 룬·에테르·파멸의 조각·차원 파편·프리즘 결정 = 추가 보석 비용 0으로 계산합니다. 제련 시간과 시간당 수급량은 순위에 쓰지 않습니다.' : currencyMode()
    ? `${resourceName(currency)}만 소모하는 투자를 비용 대비 효과로 비교합니다. 수급량 입력은 필요 없습니다. 보유량을 넘는 다음 단계도 추천에 포함됩니다.`
    : '서로 다른 재화의 비용을 수급 시간으로 환산합니다. 이 기준을 사용할 때만 아래의 평균 수급량을 입력하세요.';
}
function matches(row) {
  const query = $('unified-search').value.trim().toLocaleLowerCase('ko-KR');
  return !query || searchLabels(row.name, row.family, row.category).includes(query);
}
function knownField(label, value, source = '프로필·원본 데이터로 자동 적용') {
  const output = node('div', '', 'unified-known');
  output.append(node('span', label, 'unified-known-label'), node('strong', typeof value === 'boolean' ? value ? '예' : '아니오' : String(value)), node('small', source));
  return output;
}
const isReadOnlyField = field => field.readOnly === true || field.source === '공개통계';
function missingDefinitions() {
  return (initial?.inputDefinitions || []).filter(row => row.fields?.some(field => !isReadOnlyField(field)) && matches(row));
}
function selectInput(id) {
  $('unified-missing').open = true;
  $('unified-search').value = '';
  drawDefinitions(id);
  $('unified-missing').scrollIntoView({ block: 'center', behavior: 'smooth' });
  $('unified-state-fields').querySelector('input,select')?.focus({ preventScroll: true });
}
export function focusUnifiedInput(id) {
  if(growthViewStore.get().status!=='ready'||!initial?.inputDefinitions.some(row=>row.id===id&&row.fields?.some(field=>!isReadOnlyField(field))))return false;
  selectInput(id);return true;
}
export function focusUnifiedResources(resource) {
  if(growthViewStore.get().status!=='ready'||currencyMode())return false;
  $('unified-acquisition').open=true;$('unified-acquisition').scrollIntoView({block:'center',behavior:'smooth'});
  [...$('unified-resources').children].find(row=>row.dataset.resource===resource)?.querySelector('input')?.focus({preventScroll:true});
  return true;
}
function drawFields() {
  const definition = initial?.inputDefinitions.find(row => row.id === $('unified-input-select').value);
  const target = $('unified-state-fields'); target.replaceChildren();
  if (!definition) { $('unified-input-note').textContent = '현재 선택한 목표에서 보충할 상태가 없습니다.'; return; }
  const automatic = (definition.fields || []).filter(isReadOnlyField);
  if (automatic.length) {
    const details = document.createElement('details'); details.className = 'unified-automatic-fields';
    details.append(node('summary', `자동으로 취합한 값 ${automatic.length}개 확인`));
    for (const field of automatic) details.append(knownField(field.label, field.value, field.sourceDetail || '프로필·확인된 공식으로 자동 적용'));
    target.append(details);
  }
  for (const field of definition.fields || []) {
    if (isReadOnlyField(field)) continue;
    const label = node('label', fieldPresentation(field).label);
    let input;
    if (field.options || field.type === 'boolean') {
      input = document.createElement('select'); input.append(new Option('확인 필요', ''));
      for (const option of field.options || [{ value: true, label: '예' }, { value: false, label: '아니오' }]) input.append(new Option(option.label, String(option.value)));
    } else {
      input = document.createElement('input'); input.type = 'text'; input.inputMode = ['number', 'decimal'].includes(field.type) ? 'decimal' : 'text'; input.maxLength = field.maxLength ?? (field.type === 'text' ? 4000 : 100);
      input.placeholder = field.placeholder || '게임에서 확인한 현재 값';
    }
    input.dataset.key = field.key; input.dataset.type = field.type || 'number';
    input.dataset.shared = field.shared ? 'true' : 'false';
    input.value = String((field.shared ? inputs.__shared?.[field.key] : inputs[definition.id]?.[field.key]) ?? field.value ?? '');
    label.append(input, node('small', field.shared ? '공통 상태 · 한 번 입력하면 관련 투자에 함께 적용' : field.source === '사용자입력' ? '직접 보충한 값' : '프로필에서 확인되지 않는 값'));
    target.append(label);
  }
  $('unified-input-note').textContent = initial.blocked.filter(row => row.id === definition.id).map(row => row.reason).join(' · ') || '입력한 상태로 비용·효과와 추천 순서를 다시 계산합니다.';
}
function drawDefinitions(selected = $('unified-input-select').value) {
  const rows = missingDefinitions();
  $('unified-input-select').replaceChildren(...rows.map(row => new Option(`${row.family ? `${row.family} · ` : ''}${row.name}`, row.id)));
  if (rows.some(row => row.id === selected)) $('unified-input-select').value = selected;
  const fields = (initial?.inputDefinitions || []).filter(matches).flatMap(row => row.fields || []);
  $('unified-missing-count').textContent = `보충 대상 ${rows.length}개 투자 · 자동 적용 ${fields.filter(isReadOnlyField).length}개 입력칸`;
  drawFields();
}
function drawResources() {
  if (currencyMode()) { $('unified-resources').replaceChildren(); $('unified-resource-count').textContent = ''; return; }
  const definitions = initial.resources, values = resourceValues(definitions);
  const used = new Set([...initial.candidates, ...(initial.supportCandidates || [])].flatMap(row => row.costs || []).map(cost => cost.resource));
  for (const entry of result?.missingResources || []) used.add(typeof entry === 'string' ? entry : entry.resource || entry.key);
  used.delete(undefined);
  const target = $('unified-resources'); target.replaceChildren();
  let missing = 0;
  for (const key of [...used].sort((a, b) => resourceName(a).localeCompare(resourceName(b), 'ko-KR'))) {
    const row = node('div', '', 'spec-resource-row'); row.dataset.resource = key;
    row.append(node('strong', resourceName(key)));
    for (const [field, title] of [['balance', '현재 보유량'], ['incomePerHour', '시간당 수급량']]) {
      const automatic = automaticResource(key, field, definitions);
      if (automatic !== '') { row.append(knownField(title, automatic, '공개 프로필 · 자동 적용')); continue; }
      const label = node('label', `${resourceName(key)} ${title}`);
      const input = document.createElement('input'); input.type = 'text'; input.inputMode = 'decimal'; input.maxLength = 100; input.dataset.field = field;
      input.placeholder = field === 'incomePerHour' ? '통합 순서 비교에 필요' : '미입력 시 준비 대기 미산정';
      input.value = values[key]?.[field] ?? '';
      label.append(input); row.append(label);
      if (field === 'incomePerHour' && !input.value) missing++;
    }
    target.append(row);
  }
  if (!used.size) target.append(node('p', '현재 상태를 보충해 투자 후보가 생기면 필요한 재화를 표시합니다.', 'fine'));
  $('unified-resource-count').textContent = `수급량 미입력 ${missing}종`;
}
function effectText(gain) {
  if (!Number.isFinite(gain)) return '효과 확인 필요';
  const objective = $('unified-objective').value;
  if (objective === 'power') return formatTotalPowerGain(gain);
  return ['rank', 'brick', 'stat:71', 'stat:200', 'stat:201', 'stat:202', 'stat:204'].includes(objective)
    ? `${(-Math.expm1(-gain * Math.LN10) * 100).toLocaleString('ko-KR', { maximumSignificantDigits: 5 })}% 감소`
    : formatGain(gain);
}
function drawRoute() {
  const route = result?.route || [], target = $('unified-route'); target.replaceChildren();
  const displayRoute = groupConsecutiveRoute(route);
  const tiles = [];
  displayRoute.forEach((step, index) => {
    const card = node('li', '', 'route-card'); card.id = `unified-route-detail-${index}`; card.tabIndex = -1;
    const heading = node('div', '', 'route-head');
    const presentation = routePresentation(step);
    heading.append(node('span', String(index + 1), 'route-order'), node('h3', `${step.name} · ${presentation.change}`));
    const visible=candidatePresentation(step,{objective:$('unified-objective').value,comparisonMode:$('unified-mode').value,currency:$('unified-currency').value,resources:initial.resources,status:'recommended',average:'구간 평균'});
    const metrics=node('div','','candidate-metrics');metrics.append(node('p',visible.effectText,'route-gain'),node('p',visible.costText,'candidate-cost'));
    if(visible.efficiencyText)metrics.append(node('p',visible.efficiencyText,'power-per-gem'));
    card.append(heading,metrics);
    const investmentCount = step.purchaseCount || step.displaySteps.length;
    if (step.table === 'Destiny') {
      if (investmentCount > 1) card.append(node('p', blessingBreakdown(step).map(row => `${row.name} ${row.count}회`).join(' · '), 'fine'));
      if (index === displayRoute.length - 1 && result.stopReason === 'calculation-limit') card.append(node('p', '계산 한도 내 축복만 표시했습니다. 다음 스펙업으로 넘어가는 시점은 아직 확인되지 않았습니다.', 'fine'));
    } else if (step.displaySteps.length > 1) card.append(node('p', `연속 강화 ${step.displaySteps.length}회 · 구간 전체의 비용과 효과`, 'fine'));
    const detail = document.createElement('details'); detail.append(node('summary', '비용·효과와 선행 투자'));
    detail.className='candidate-details';
    if(visible.totalEffectText)detail.append(node('p',visible.totalEffectText,'fine'));
    if(visible.efficiencyDetailText)detail.append(node('p',visible.efficiencyDetailText,'fine'));
    if (presentation.detail) detail.append(node('p', presentation.detail, 'fine'));
    detail.append(node('p', `소모 비용: ${(step.costs || []).map(cost => `${resourceName(cost.resource)} ${formatLog(cost.amountLog10 ?? cost.amountLog ?? logValue(cost.amount))}`).join(' · ') || '추가 소모 없음'}`, 'fine'));
    if (step.gemConversion) {
      const books = step.gemMaterials?.find(row => row.resource === '103:0');
      if (books) detail.append(node('p', `마법서 구매: ${formatLog(books.amountLog10)}권 × 보석 ${books.gemUnitPrice} = 보석 ${formatLog(books.amountLog10 + Math.log10(books.gemUnitPrice))}`, 'fine'));
      const free = (step.gemMaterials || []).filter(row => row.gemUnitPrice === 0);
      if (free.length) detail.append(node('p', `함께 소모하는 재료 (추가 보석 비용 0 가정): ${free.map(row => `${resourceName(row.resource)} ${formatLog(row.amountLog10)}`).join(' · ')}`, 'fine'));
      const crafted = new Map();
      for (const [id, batches] of Object.entries(step.forgeCrafts || {})) {
        const recipe = datasets.sources.forge.recipes.find(row => String(row.id) === id);
        const key = recipe?.output.key || id, previous = crafted.get(key);
        crafted.set(key, { name: recipe ? resourceName(key) : id, count: (previous?.count || 0) + (recipe ? recipe.output.count * batches : batches) });
      }
      const crafts = [...crafted.values()].map(row => `${row.name} ${formatLog(logValue(String(row.count)))}개`);
      if (crafts.length) detail.append(node('p', `제작 내역: ${crafts.join(' · ')}`, 'fine'));
    }
    if (step.effortHoursText != null) detail.append(node('p', `전체 비용의 수급 작업량 ${formatLog(logValue(step.effortHoursText), '시간')}`, 'fine'));
    if (step.waitHoursText !== null && step.waitHoursText !== undefined) detail.append(node('p', `보유량 반영 준비 대기 ${formatLog(logValue(step.waitHoursText), '시간')}`, 'fine'));
    else if (!currencyMode()) detail.append(node('p', '보유량이 확인되지 않아 준비 대기 시간은 산정하지 않았습니다.', 'fine'));
    if (step.note) detail.append(node('p', step.note, 'fine'));
    const actions = step.actions?.length ? step.actions : [step];
    if (step.table === 'Destiny' && investmentCount > 1) {
      const sequence = document.createElement('details'); sequence.append(node('summary', `실제 축복 순서 ${investmentCount.toLocaleString('ko-KR')}회`));
      const list = node('ol', '', 'blessing-sequence');
      const preview = blessingOrderPreview(step);
      for (const name of preview) list.append(node('li', name));
      if (investmentCount > preview.length) sequence.append(node('p', `앞 ${preview.length}회 순서를 표시합니다. 전체 횟수와 비용·효과는 위의 합계에 반영되어 있습니다.`, 'fine'));
      sequence.append(list); detail.append(sequence);
    } else if (actions.length > 1) detail.append(node('p', `선행 순서: ${actions.map(action => `${action.name} ${action.from}→${action.to}`).join(' → ')}`, 'fine'));
    card.append(detail); target.append(card);
    const action = actions.at(-1);
    tiles.push({ ...step, id: step.table === 'Destiny' ? step.id : action.id || step.id, number: tiles.length + 1, detailId: card.id,
      phase: step.table === 'Destiny' ? '운명 축복' : actions.length > 1 ? '선행 포함' : action.phase || '목표 강화' });
  });
  renderRoadmap($('unified-roadmap'), tiles);
  $('unified-roadmap-section').hidden = !tiles.length;
  const actionCount = route.reduce((count, step) => count + (step.purchaseCount || step.actions?.length || 1), 0);
  $('unified-route-count').textContent = `${tiles.length}개 구간 · 선행 포함 ${actionCount}회 투자`;
  $('unified-empty').hidden = route.length > 0;
  $('unified-empty').textContent = currencyMode() ? '현재 목표에서 선택한 재화만 쓰는 투자 후보가 없습니다. 비교 재화·목표를 바꾸거나 아래의 필요한 상태와 보류 사유를 확인하세요.' : result?.missingResources?.length ? '서로 다른 재화를 같은 기준으로 비교하려면 아래의 시간당 수급량을 보충하세요. 확인되지 않은 비용을 0으로 가정하지 않습니다.' : '현재 조건에서 비교 가능한 다음 투자가 없습니다. 아래의 필요한 상태와 보류 사유를 확인하세요.';
  $('unified-summary').replaceChildren(...[
    [String(displayRoute.length), '계산된 추천 구간'],
    [route.length ? effectText(result.totalGainLog10) : '—', '선택한 목표의 누적 효과'],
    ...(currencyMode() ? [[formatLog(logValue(result.totalCurrencyCost)), `총 ${resourceName(result.currency)} 비용`]] : []),
    [result.supportTruncated ? '생산 선행 일부 탐색' : result.completeComparison ? '확인한 후보 전체' : '입력 완료 후보만', '현재 비교 범위'],
  ].map(([value, label]) => { const box = node('div', '', 'stat-card'); box.append(node('span', label), node('strong', value)); return box; }));
}
function drawCoverage() {
  const contentRows = datasets.registry.contents.filter(matches), target = $('unified-contents'); target.replaceChildren();
  const blocked = [...new Map([...initial.blocked, ...(result.blocked || [])].map(row => [`${row.id}:${row.reason}`, row])).values()];
  for (const content of contentRows) {
    const candidates = initial.candidates.filter(row => row.contentId === content.id);
    const pending = blocked.filter(row => row.contentId === content.id);
    const completed = initial.completed.filter(row => row.contentId === content.id);
    const card = node('article', '', 'content-card');
    card.append(node('h4', content.name), node('p', content.category, 'fine'));
    const status = candidates.length ? `비용·효과 계산 ${candidates.length}개` : completed.length ? `완료 확인 ${completed.length}개` : pending.length ? '상태·조건 확인 필요' : '현재 목표의 계산 후보 없음';
    card.append(node('p', status, 'unified-content-status'));
    if (pending.length) card.append(node('p', pending[0].reason, 'fine'));
    const definition = initial.inputDefinitions.find(row => row.contentId === content.id && row.fields?.some(field => !isReadOnlyField(field)));
    if (definition) { const button = node('button', '부족한 상태 입력', 'secondary'); button.type = 'button'; button.addEventListener('click', () => selectInput(definition.id)); card.append(button); }
    const fallback = node('button', '다른 투자의 게임 표시값으로 비교', 'secondary'); fallback.type = 'button';
    fallback.addEventListener('click', () => {
      $('manual-panel').open = true; $('manual-content').value = content.id; $('manual-name').value = '';
      $('manual-name').placeholder = `${content.name} · 실제 투자 이름`;
      const objective = $('unified-objective').value;
      if (![...$('manual-objective').options].some(option => option.value === objective)) $('manual-objective').append(new Option($('unified-objective').selectedOptions[0].textContent, objective));
      if ($('manual-objective').value !== objective) { $('manual-objective').value = objective; $('manual-objective').dispatchEvent(new Event('change')); }
      $('manual-unified').checked = true;
      $('manual-panel').scrollIntoView({ block: 'start', behavior: 'smooth' }); $('manual-name').focus({ preventScroll: true });
    });
    card.append(fallback);
    target.append(card);
  }
  $('unified-content-count').textContent = `${contentRows.length} / ${datasets.registry.contents.length}개 분야`;
  const shown = blocked.filter(matches);
  $('unified-blocked-count').textContent = String(shown.length);
  $('unified-blocked').replaceChildren(...shown.map(row => {
    const card = node('article', '', 'spec-blocked-row'); card.append(node('h4', row.name || row.id), node('p', row.reason || '현재 상태를 확인하세요.', 'fine'));
    if (initial.inputDefinitions.some(definition => definition.id === row.id && definition.fields?.some(field => !isReadOnlyField(field)))) {
      const button = node('button', '부족한 상태 입력', 'secondary'); button.type = 'button'; button.addEventListener('click', () => selectInput(row.id)); card.append(button);
    }
    return card;
  }));
  $('unified-coverage').textContent = `전체 ${datasets.registry.contents.length}개 분야 · 현재 목표 비용·효과 후보 ${initial.candidates.length}개 · 완료 확인 ${initial.completed.length}개 · 상태·조건 확인 ${blocked.length}개`;
}
function clearResults() {
  result = null;
  for (const id of ['unified-roadmap', 'unified-route', 'unified-summary', 'unified-blocked']) $(id).replaceChildren();
  $('unified-roadmap-section').hidden = true;
}
function fail(error) {
  if (error.name === 'AbortError') return;
  const token=error.growthViewToken??growthViewStore.get().token;
  if(token!==growthViewStore.get().token)return;
  growthViewStore.fail(token,error);
  $('unified-panel').removeAttribute('aria-busy');
  clearResults(); $('unified-status').className = 'fine error'; $('unified-status').textContent = `통합 추천 계산을 완료하지 못했습니다: ${error.message}`;
}
async function rebuild({ focusContent = null } = {}) {
  if (!account || !datasets) return;
  const token = version, objective = $('unified-objective').value || 'power';
  const metadata={account:{communityId:account.communityId,snapshotAt:account.snapshotAt},objective,context:$('unified-context').value,comparisonMode:$('unified-mode').value,currency:$('unified-currency').value,
    inputs:structuredClone(inputs),resourceInputs:structuredClone(resourceInputs),dataVersion:datasets.full.dataVersion};
  const viewToken=growthViewStore.begin(metadata);
  clearResults();
  $('unified-empty').hidden = true;
  $('unified-panel').setAttribute('aria-busy', 'true');
  $('unified-status').className = 'fine';
  $('unified-status').textContent = '투자 후 상태와 다음 순서를 계산하고 있습니다… 화면을 이동하거나 조건을 바꿀 수 있습니다.';
  let response;
  try{response = await calculate({ profile: account, inputs, resourceInputs, steps: Number($('unified-steps').value), objective, context:metadata.context, comparisonMode:metadata.comparisonMode, currency:metadata.currency, manual: getManualUnifiedScenario(), focusContent });}
  catch(error){error.growthViewToken=viewToken;throw error;}
  if (token !== version || response.requestId !== calculationId) return;
  initial = response.initial; result = response.result;
  $('unified-objective').replaceChildren(...initial.objectives.map(row => new Option(row.label, row.id)));
  const calculatedObjective = response.objective || objective;
  $('unified-objective').value = initial.objectives.some(row => row.id === calculatedObjective) ? calculatedObjective : 'power';
  if ($('unified-objective').value !== calculatedObjective) { await rebuild(); return; }
  drawComparisonControls(); drawRoute(); drawDefinitions(); drawResources(); drawCoverage();
  $('unified-panel').removeAttribute('aria-busy');
  $('unified-status').className = 'fine';
  $('unified-status').textContent = gemForgeMode() ? '보석 기준으로 직접 강화와 마법서 구매·제련 경로를 함께 비교했습니다. 단가·제작식·현재 상태가 확인되지 않는 투자는 아래에 따로 표시합니다.' : currencyMode() ? `${resourceName(result.currency)} 기준으로 확인 가능한 투자를 비교했습니다. 다른 재화 비용이 포함되거나 상태가 미확인인 투자는 아래에 따로 표시합니다.` : result.completeComparison ? '비용과 효과를 확인한 후보들을 비교하고, 각 투자 후 다음 단계를 다시 계산했습니다.' : '누락값이나 조건 때문에 보류된 투자가 있습니다. 입력이 확인된 후보 범위의 결과이며, 보충하면 통합 순서를 다시 계산합니다.';
  if (result.stopReason === 'calculation-limit') $('unified-status').textContent += ` 계산 한도에 도달해 ${result.requestedSteps}개 요청 중 ${result.displayGroupCount}개 구간을 표시합니다. 마지막 구간은 일부만 계산되었을 수 있습니다.`;
  else if (result.stopReason === 'blessing-only') $('unified-status').textContent += ' 현재 비교 가능한 다른 스펙업이 없어 축복 다음 구간을 만들 수 없습니다. 아래의 보류 사유와 부족한 상태를 확인하세요.';
  else if (result.displayGroupCount < result.requestedSteps) $('unified-status').textContent += ` 추가로 계산 가능한 투자가 없어 ${result.requestedSteps}개 요청 중 ${result.displayGroupCount}개 구간을 표시합니다.`;
  $('unified-model-note').textContent = gemForgeMode() ? '효율 = log₁₀(강화 후/전 목표 배율) ÷ 필요한 보석 구매비. 보유 마법서·완제품을 차감하지 않는 신규 구매 기준이며, 추천 중 남은 제작품은 다음 투자에 재사용합니다. 해금된 확정 제작식의 배치·혼합 조합에서 보석 비용을 비교합니다. 부스터 포인트는 자동 소모하지 않으며 축복 추가 생산은 미반영입니다. 전체 게임의 전역 최적해나 실전 DPS를 의미하지 않습니다.' : currencyMode() ? '효율 = log₁₀(강화 후/전 목표 배율) ÷ 선택한 재화 비용. 투자마다 다음 비용과 효과를 다시 계산합니다. 다른 재화로의 환산과 수급 시간은 사용하지 않습니다. 전체 게임의 전역 최적해나 실전 DPS를 의미하지 않습니다.' : '같은 성장 목표의 효과를 전체 비용 수급 작업량으로 나누어 비교합니다. 자동 제작 비용은 부스터 포인트를 쓰지 않는 경로로 계산하며, 부스터 사용은 게임에서 직접 선택하세요. 수급량은 입력한 평균값을 사용하며, 확인된 수급 변화만 다음 단계에 반영합니다. 생산 투자 1개와 목표 투자 1개를 잇는 경로도 제한적으로 비교합니다. 전체 게임의 전역 최적해나 실전 DPS를 의미하지 않습니다.';
  const showAverage = $('unified-objective').value === 'power' && currencyMode() && $('unified-currency').value === '1:0';
  $('unified-model-note').classList.toggle('power-per-gem-note', showAverage);
  if (showAverage) $('unified-model-note').textContent += ` ${POWER_PER_GEM_NOTE}`;
  growthViewStore.complete(viewToken,{initial,result,objective:calculatedObjective,requestId:response.requestId});
}
export async function setUnifiedAccount(value, { preserveInputs = false } = {}) {
  cancelCalculation();
  const token = ++version; account = value;
  growthViewStore.clear();
  if (!preserveInputs) { inputs = {}; resourceInputs = {}; }
  initial = null; clearResults();
  for (const id of ['unified-state-fields', 'unified-input-select', 'unified-resources', 'unified-contents']) $(id).replaceChildren();
  $('unified-panel').hidden = !value;
  $('unified-panel').removeAttribute('aria-busy');
  if (!value) return;
  $('unified-status').textContent = '전체 콘텐츠의 비용·효과와 프로필 상태를 확인하고 있습니다…';
  try {
    await ready; if (token !== version) return;
    await rebuild();
  } catch (error) { if (token === version) fail(error); }
}
export function initUnifiedGrowth() {
  document.addEventListener('growth-focus-content', async event => {
    const id = event.detail?.contentId;
    if (!account || !id) { $('community-id').focus(); return; }
    try {
      await ready;
      const context = datasets.registry.contents.find(row => row.id === id)?.category === '신세계' ? 'new-world' : 'main';
      if ($('unified-context').value !== context) {
        $('unified-context').value = context;
        inputs = {}; resourceInputs = {}; $('unified-objective').value = 'power';
        document.dispatchEvent(new CustomEvent('growth-context-change'));
        await setUnifiedAccount(account);
      }
      if (!initial?.inputDefinitions.some(row => row.contentId === id)) await rebuild({ focusContent: id });
      const definition = initial?.inputDefinitions.find(row => row.contentId === id && row.fields?.some(field => !isReadOnlyField(field)));
      if (definition) selectInput(definition.id);
      else {
        $('unified-content-details').open = true; $('unified-search').value = datasets.registry.contents.find(row => row.id === id)?.name || '';
        if (initial && result) drawCoverage();
        $('unified-content-details').scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
    } catch (error) { fail(error); }
  });
  for (const id of ['unified-objective', 'unified-steps', 'unified-mode', 'unified-currency']) $(id).addEventListener('change', () => { void rebuild().catch(fail); });
  $('unified-context').addEventListener('change', () => { inputs = {}; resourceInputs = {}; $('unified-objective').value = 'power'; document.dispatchEvent(new CustomEvent('growth-context-change')); if (account) void setUnifiedAccount(account); });
  document.addEventListener('growth-manual-change', () => { if (account && datasets) void rebuild().catch(fail); });
  $('unified-search').addEventListener('input', () => { if (initial && result) { drawDefinitions(); drawCoverage(); } });
  $('unified-input-select').addEventListener('change', drawFields);
  $('unified-refresh').addEventListener('click', () => $('lookup-form').requestSubmit());
  $('unified-state-form').addEventListener('submit', async event => {
    event.preventDefault(); const id = $('unified-input-select').value; if (!id) return;
    const submittedVersion=version;
    const previous = inputs, values = { ...inputs[id] }, shared = { ...inputs.__shared }, sharedKeys = [];
    for (const control of $('unified-state-fields').querySelectorAll('input,select')) {
      const target = control.dataset.shared === 'true' ? shared : values;
      if (control.dataset.shared === 'true') sharedKeys.push(control.dataset.key);
      if (!control.value.trim()) delete target[control.dataset.key];
      else target[control.dataset.key] = control.dataset.type === 'boolean' ? control.value === 'true' : control.value.trim();
    }
    inputs = { ...inputs, [id]: values };
    if (sharedKeys.length) {
      inputs = Object.fromEntries(Object.entries(inputs).map(([actionId, actionInputs]) => [actionId, Object.fromEntries(Object.entries(actionInputs).filter(([key]) => !sharedKeys.includes(key)))]));
      inputs.__shared = shared;
    }
    try { await rebuild(); } catch (error) { if (error.name !== 'AbortError'&&submittedVersion===version&&error.growthViewToken===growthViewStore.get().token) inputs = previous; fail(error); }
  });
  $('unified-resource-form').addEventListener('submit', async event => {
    event.preventDefault(); const previous = resourceInputs, next = {};
    const submittedVersion=version;
    try {
      for (const row of $('unified-resources').children) {
        if (!row.dataset.resource) continue;
        const values = {};
        for (const input of row.querySelectorAll('input')) { logValue(input.value, `${resourceName(row.dataset.resource)} ${input.dataset.field === 'balance' ? '보유량' : '수급량'}`); values[input.dataset.field] = input.value.trim(); }
        next[row.dataset.resource] = values;
      }
      resourceInputs = { ...resourceInputs, ...next }; await rebuild();
    } catch (error) { if (error.name !== 'AbortError'&&submittedVersion===version&&(error.growthViewToken===undefined||error.growthViewToken===growthViewStore.get().token)) resourceInputs = previous; fail(error); }
  });
  $('unified-reset').addEventListener('click', () => { inputs = {}; resourceInputs = {}; void rebuild().catch(fail); });
}
