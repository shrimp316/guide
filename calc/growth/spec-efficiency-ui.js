import { buildSpecEfficiency, compareSpecEfficiency } from './spec-efficiency.js';
import { formatGain, formatLog, logValue } from './engine.js';
import { rankingTileGroups, renderRoadmap } from './upgrade-roadmap.js';
import { createGemValuation } from './gem-valuation.js';
import { profileRecordNumber } from './profile-growth-state.js';
import { getArchivePreparationRecipes } from './archive-upgrades.js';
import { formatPowerPerGem, formatTotalPowerGain, showsPowerPerGem, POWER_PER_GEM_NOTE } from './power-per-gem.js';

const $ = id => document.getElementById(id);
const node = (tag, text = '', className = '') => Object.assign(document.createElement(tag), { textContent: text, className });
let profile = null, data = null, built = null, comparison = null, forgeData = null;
let inputs = {}, resourceInputs = {}, legacy = [], legacyResources = {};
let version = 0;
const loaded = Promise.all(['spec-efficiency-data.json', 'forge-data.json', 'archive-data.json'].map(name => fetch(new URL(name, import.meta.url)).then(async response => {
  if (!response.ok) throw new Error('비용 효율 데이터를 불러오지 못했습니다.');
  return response.json();
}))).then(([spec, forge, archive]) => {
  data = spec; forgeData = { ...forge, recipes: [...forge.recipes, ...getArchivePreparationRecipes(archive)], materials: { ...forge.materials, ...archive.materials } };
  return data;
});
loaded.catch(() => {});

function amount(value) {
  if (value && typeof value === 'object' && Number.isFinite(value.c) && value.c >= 0 && Number.isSafeInteger(value.m ?? 0)) return `${value.c}e${3 * (value.m ?? 0)}`;
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return String(value);
  if (typeof value === 'string') { try { return logValue(value) === null ? '' : value; } catch { return ''; } }
  return '';
}
function resources() { return { ...legacyResources, ...(built?.resources || data?.resources || {}) }; }
function resourceValues() {
  return Object.fromEntries(Object.entries(resources()).map(([key, resource]) => [key, {
    balance: amount(profile?.snapshot?.c?.[resource.snapshotKey || key]),
    ...resourceInputs[key],
  }]));
}
function resourceName(key) { return resources()[key]?.name || key; }
function effectText(gain) {
  const objective = $('spec-objective').value;
  if (objective === 'power') return formatTotalPowerGain(gain);
  if (['rank', 'brick', 'stat:71', 'stat:200', 'stat:201', 'stat:202', 'stat:204'].includes(objective)) {
    const decrease = -Math.expm1(-gain * Math.LN10) * 100;
    return `${decrease.toLocaleString('ko-KR', { maximumSignificantDigits: 5 })}% 감소 · 역수 효율 ×${formatLog(gain)}`;
  }
  return formatGain(gain);
}
function fail(error) { $('spec-status').className = 'fine error'; $('spec-status').textContent = error.message; $('spec-results').replaceChildren(); }
function matches(row) {
  const query = $('spec-search').value.trim().toLocaleLowerCase('ko-KR');
  return (!$('spec-family').value || row.family === $('spec-family').value)
    && `${row.name} ${row.family || ''}`.toLocaleLowerCase('ko-KR').includes(query);
}
function drawFields() {
  const definition = built?.inputDefinitions?.find(row => row.id === $('spec-input-select').value);
  $('spec-state-fields').replaceChildren();
  if (!definition) return;
  for (const field of definition.fields || []) {
    const label = node('label', field.label);
    let control;
    if (field.options || field.type === 'boolean') {
      control = document.createElement('select');
      control.append(new Option('확인 필요', ''));
      for (const option of field.options || [{ value: true, label: '예' }, { value: false, label: '아니오' }]) control.append(new Option(option.label, String(option.value)));
    } else {
      control = document.createElement('input'); control.type = 'text'; control.inputMode = field.type === 'number' ? 'decimal' : 'text'; control.maxLength = 100;
      control.placeholder = '게임에서 확인한 현재 값';
    }
    control.dataset.key = field.key; control.dataset.type = field.type;
    const current = inputs[definition.id]?.[field.key] ?? field.value;
    control.value = current === null || current === undefined ? '' : String(current);
    control.disabled = field.source === '공개통계' && !$('spec-allow-override').checked;
    control.required = Boolean(field.required);
    const range = field.max === Number.MAX_VALUE ? ' · 0보다 큰 배수'
      : field.min !== undefined || field.max !== undefined ? ` · 범위 ${field.min ?? '제한 없음'}~${field.max ?? '제한 없음'}` : '';
    label.append(control, node('small', `${field.source || '미제공'}${range}`));
    $('spec-state-fields').append(label);
  }
  const reasons = built.blocked.filter(row => row.id === definition.id).map(row => row.reason);
  $('spec-input-note').textContent = reasons.join(' · ') || '현재 단계와 보유·장착 상태를 보충하면 비용과 효과를 다시 계산합니다.';
}
function selectInput(id) {
  if (!built?.inputDefinitions?.some(row => row.id === id)) return;
  $('spec-inputs').open = true; $('spec-input-select').value = id; drawFields();
  $('spec-inputs').scrollIntoView({ behavior: 'smooth', block: 'center' });
  $('spec-state-fields').querySelector('input:not(:disabled),select:not(:disabled)')?.focus({ preventScroll: true });
}
function drawDefinitions() {
  const selected = $('spec-input-select').value;
  $('spec-input-select').replaceChildren();
  const definitions = (built.inputDefinitions || []).filter(matches);
  for (const family of [...new Set(definitions.map(row => row.family))]) {
    const group = document.createElement('optgroup'); group.label = family || '현재 상태';
    for (const row of definitions.filter(row => row.family === family)) group.append(new Option(row.name, row.id));
    $('spec-input-select').append(group);
  }
  if (definitions.some(row => row.id === selected)) $('spec-input-select').value = selected;
  drawFields();
}
function drawResources() {
  const values = resourceValues();
  const used = new Set([...built.candidates, ...legacy].flatMap(row => row.costs || []).map(cost => cost.resource));
  $('spec-resources').replaceChildren();
  for (const key of [...used].sort((a, b) => resourceName(a).localeCompare(resourceName(b), 'ko-KR'))) {
    const row = node('div', '', 'spec-resource-row'); row.dataset.resource = key;
    row.append(node('strong', resourceName(key)));
    for (const [field, title] of [['balance', '현재 보유량']]) {
      const label = node('label', `${resourceName(key)} ${title}`);
      const input = document.createElement('input'); input.type = 'text'; input.inputMode = 'decimal'; input.maxLength = 100; input.dataset.field = field;
      input.placeholder = '모르면 비워 두세요'; input.value = values[key]?.[field] ?? '';
      label.append(input); row.append(label);
    }
    const automatic = amount(profile?.snapshot?.c?.[resources()[key]?.snapshotKey || key]);
    row.append(node('small', Object.hasOwn(resourceInputs[key] || {}, 'balance') ? '보유량: 사용자 입력' : automatic ? '보유량: 공개 통계' : '보유량: 미제공'));
    $('spec-resources').append(row);
  }
  if (!used.size) $('spec-resources').append(node('p', '현재 상태를 보충해 계산 가능한 후보가 생기면 필요한 재화를 표시합니다.', 'fine'));
}
function drawResults() {
  if (!profile || !built) return;
  const valuation = createGemValuation({ recipes: forgeData?.recipes || [], forgeLevel: profileRecordNumber(profile.snapshot, 'forge_level'), resources: resources() });
  comparison = compareSpecEfficiency([...built.candidates, ...legacy], { resources: resourceValues(), mode: $('spec-mode').value, valuation });
  const rows = [...comparison.ranked, ...comparison.unranked].filter(matches);
  const target = $('spec-results'); target.replaceChildren();
  const showAverage = $('spec-objective').value === 'power' && $('spec-mode').value === 'gem';
  if (showAverage) target.append(node('p', POWER_PER_GEM_NOTE, 'fine power-per-gem-note'));
  const limit = $('spec-limit').value === 'all' ? rows.length : Number($('spec-limit').value);
  const visibleRows = rows.slice(0, limit);
  const tileGroups = rankingTileGroups(visibleRows);
  let previous = null, ordinal = 0;
  for (const [rowIndex, row] of visibleRows.entries()) {
    const group = row.group || 'unranked';
    if (group !== previous) {
      ordinal = 0; previous = group;
      const title = group === 'unranked' ? '비용·효과 확인 — 환산 근거 확인 필요'
        : group.endsWith(':gem') ? '보석 환산 비용 대비 효율'
        : group.includes('time') ? '전체 비용의 수급 작업량 대비 효율'
        : `${resourceName(row.costs?.filter(cost => cost.amountLog10 !== -Infinity && cost.amountLog !== -Infinity)[0]?.resource || '')} 비용 대비 효율`;
      const basis = row.comparisonBasis === 'legacy-power' ? '기존 5종 기본 보정 모델 (별도 순위)' : row.scope === 'production' ? '생산량' : '현재 스펙';
      target.append(node('h3', `${basis} · ${title}`, 'spec-result-heading'));
      if (tileGroups.has(group)) {
        const overview = node('div', '', 'ugr-overview ugr-ranking');
        overview.append(node('p', '효율 순위 · 각 후보를 현재 상태에서 따로 비교한 순위입니다. 차례대로 구매하는 경로는 아닙니다.', 'ugr-caption'));
        const tiles = node('div'); renderRoadmap(tiles, tileGroups.get(group), { mode: 'ranking' }); overview.append(tiles);
        target.append(overview);
      }
    }
    const card = node('article', '', 'spec-result');
    card.id = `spec-result-detail-${rowIndex}`; card.tabIndex = -1;
    const head = node('div', '', 'section-head');
    const ranked = row.scoreLog !== null && row.scoreLog !== undefined;
    head.append(node('h4', `${ranked ? `${++ordinal}. ` : ''}${row.name}`), node('span', `${row.from ?? '현재'} → ${row.to ?? '다음'}`, 'goal-tag'));
    card.append(head, node('p', `${$('spec-objective').value === 'power' ? '전체 파워 상승률: ' : ''}${effectText(row.gainLog10)} · ${row.family || ''}`, 'route-gain'));
    if (showsPowerPerGem({ objective: $('spec-objective').value, basis: $('spec-mode').value, scope: row.scope })) {
      card.append(node('p', formatPowerPerGem(row.gainLog10, row.gemCostLog10), 'fine power-per-gem'));
    }
    const costText = row.costs.map(cost => `${resourceName(cost.resource)} ${formatLog(cost.amountLog10 ?? cost.amountLog ?? logValue(cost.amount))}`).join(' · ');
    card.append(node('p', `비용: ${costText || '추가 소모 없음'}`, 'fine'));
    card.append(node('p', row.affordable === true ? '입력된 보유량으로 구매 가능' : row.affordable === false ? '현재 보유량 부족' : '보유량 확인 필요', row.affordable ? 'fine ready' : 'fine'));
    if (row.gemCostLog10 !== undefined && row.gemCostLog10 !== null) card.append(node('p', `환산 비용: 보석 ${formatLog(row.gemCostLog10)}개 · 마법서 ${row.bookCostText}개 상당`, 'fine'));
    if (row.unpricedCosts?.length) card.append(node('p', `확인된 비용: 보석 ${row.pricedGemCostText}개 상당 + 미환산 재료 ${row.unpricedCosts.map(cost => `${resourceName(cost.resource)} ${cost.amount}`).join(' · ')}`, 'fine'));
    if (row.excludedValuationCosts?.length) card.append(node('p', `환산 비용 제외: ${row.excludedValuationCosts.map(cost => `${resourceName(cost.resource)} ${cost.amount}`).join(' · ')} · 실제 필요 재료는 유지`, 'fine'));
    if (Number(row.executionHours) > 0) card.append(node('p', `별도 기본 제작·실행 작업량 ${row.executionHours}시간 · 보석 비용에는 합산하지 않음`, 'fine'));
    if (!ranked) card.append(node('p', row.reason || '환산 근거가 없는 재료는 통합 효율 순위에 포함하지 않습니다.', 'fine'));
    if (row.note) card.append(node('p', row.note, 'fine'));
    if (built.inputDefinitions.some(definition => definition.id === row.id)) {
      const edit = node('button', '현재 상태 확인·보충', 'secondary'); edit.type = 'button'; edit.addEventListener('click', () => selectInput(row.id)); card.append(edit);
    }
    target.append(card);
  }
  if (!rows.length) target.append(node('p', '현재 목표·조건에서 계산 가능한 후보가 없습니다. 아래에서 필요한 상태를 확인하세요.', 'empty'));
  const blocked = [...built.blocked, ...(comparison.excluded || [])].filter(matches);
  $('spec-blocked-count').textContent = String(blocked.length);
  $('spec-blocked').replaceChildren(...blocked.map(row => {
    const item = node('article', '', 'spec-blocked-row'); item.append(node('h4', row.name), node('p', row.reason, 'fine'));
    if (built.inputDefinitions.some(definition => definition.id === row.id)) {
      const edit = node('button', '부족한 상태 입력', 'secondary'); edit.type = 'button'; edit.addEventListener('click', () => selectInput(row.id)); item.append(edit);
    }
    return item;
  }));
  $('spec-count').textContent = `후보 ${rows.length}개 · 표시 ${Math.min(rows.length, limit)}개 · 확인 필요 ${blocked.length}개`;
  $('spec-export').disabled = false;
}
function rebuild({ fields = true } = {}) {
  if (!profile || !data) return;
  built = buildSpecEfficiency(profile.snapshot, data, { objective: $('spec-objective').value || 'power', inputs });
  const selected = $('spec-family').value;
  const families = [...new Set([...built.candidates, ...built.blocked, ...legacy].map(row => row.family).filter(Boolean))];
  $('spec-family').replaceChildren(new Option('전체 콘텐츠', ''), ...families.map(family => new Option(family, family)));
  if (families.includes(selected)) $('spec-family').value = selected;
  $('spec-coverage').textContent = built.coverage;
  if (fields) { drawDefinitions(); drawResources(); }
  drawResults();
  $('spec-status').className = 'fine';
  $('spec-status').textContent = `공식으로 다음 투자 비용·효과를 계산했습니다. 보충한 상태 ${Object.keys(inputs).length}개 · 보충한 재화 ${Object.keys(resourceInputs).length}종.`;
}

export function setLegacyEfficiency(candidates, materialDefinitions = {}) {
  legacy = candidates || []; legacyResources = materialDefinitions;
  if (profile && data) { try { rebuild(); } catch (error) { fail(error); } }
}
export function getSpecObjective() { return $('spec-objective')?.value || 'power'; }
export function focusSpecContent(contentId) {
  $('spec-panel').open = true;
  if (!profile || !built) { document.querySelector('#community-id')?.focus(); return; }
  const actions = data.actions.filter(row => row.contentId === contentId);
  if (!actions.some(row => built.inputDefinitions.some(definition => definition.id === row.id))) {
    const types = new Set(actions.flatMap(row => row.kind === 'epicWeapon' ? [30]
      : row.equipment ? [row.equipment.Type, row.equipment.LegendType, row.equipment.MysticType].flat() : row.row.TypeList));
    const objective = built.objectives.find(row => row.types.some(type => types.has(type)));
    if (objective) { $('spec-objective').value = objective.id; $('spec-objective').dispatchEvent(new Event('change')); }
  }
  const family = actions[0]?.family;
  if (family && [...$('spec-family').options].some(option => option.value === family)) $('spec-family').value = family;
  else $('spec-family').value = '';
  $('spec-search').value = '';
  drawDefinitions(); drawResults();
  $('spec-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
export async function setSpecAccount(value, { preserveInputs = false } = {}) {
  const token = ++version; profile = value;
  if (!preserveInputs) { inputs = {}; resourceInputs = {}; legacy = []; legacyResources = {}; $('spec-allow-override').checked = false; }
  built = null; comparison = null;
  $('spec-results').replaceChildren(); $('spec-blocked').replaceChildren();
  $('spec-panel').hidden = !value; $('spec-export').disabled = true;
  if (!value) { $('spec-results').replaceChildren(); $('spec-blocked').replaceChildren(); return; }
  $('spec-status').textContent = '비용 효율 데이터를 불러오는 중입니다…';
  try {
    await loaded; if (token !== version) return;
    const preview = buildSpecEfficiency(profile.snapshot, data, { objective: 'power', inputs });
    const selected = $('spec-objective').value;
    $('spec-objective').replaceChildren(...preview.objectives.map(row => new Option(row.label, row.id)));
    if (preview.objectives.some(row => row.id === selected)) $('spec-objective').value = selected;
    else $('spec-objective').value = 'power';
    rebuild();
  } catch (error) { if (token === version) fail(error); }
}
export function initSpecEfficiency(onObjective) {
  $('spec-objective').addEventListener('change', () => {
    legacy = []; try { rebuild(); onObjective?.($('spec-objective').value); } catch (error) { fail(error); }
  });
  for (const id of ['spec-mode', 'spec-limit']) $(id).addEventListener('change', () => { try { drawResults(); } catch (error) { fail(error); } });
  for (const id of ['spec-family', 'spec-search']) $(id).addEventListener(id === 'spec-search' ? 'input' : 'change', () => { drawDefinitions(); drawResults(); });
  $('spec-input-select').addEventListener('change', drawFields);
  $('spec-allow-override').addEventListener('change', drawFields);
  $('spec-state-form').addEventListener('submit', event => {
    event.preventDefault(); const id = $('spec-input-select').value; if (!id) return;
    const values = { ...inputs[id] };
    for (const control of $('spec-state-fields').querySelectorAll('input,select')) {
      if (control.disabled) continue;
      if (!control.value.trim()) { delete values[control.dataset.key]; continue; }
      values[control.dataset.key] = control.dataset.type === 'boolean' ? control.value === 'true' : control.value.trim();
    }
    const previous = inputs; inputs = { ...inputs, [id]: values };
    try { rebuild(); } catch (error) { inputs = previous; fail(error); }
  });
  $('spec-resource-form').addEventListener('submit', event => {
    event.preventDefault(); const next = {};
    try {
      for (const row of $('spec-resources').children) {
        const key = row.dataset.resource; if (!key) continue;
        const values = {};
        for (const control of row.querySelectorAll('input')) { logValue(control.value, `${resourceName(key)} ${control.dataset.field === 'balance' ? '보유량' : '수급량'}`); values[control.dataset.field] = control.value.trim(); }
        next[key] = values;
      }
      resourceInputs = { ...resourceInputs, ...next }; drawResources(); drawResults();
      $('spec-status').className = 'fine'; $('spec-status').textContent = '보유량을 반영했습니다. 비용 효율은 전체 투자 비용으로 비교합니다.';
    } catch (error) { fail(error); }
  });
  $('spec-reset').addEventListener('click', () => { inputs = {}; resourceInputs = {}; $('spec-allow-override').checked = false; try { rebuild(); } catch (error) { fail(error); } });
  $('spec-export').addEventListener('click', () => {
    if (!profile || !built || !comparison) return;
    const exported = { communityId: profile.communityId, snapshotAt: profile.snapshotAt, dataVersion: data.dataVersion, objective: $('spec-objective').value, comparisonMode: $('spec-mode').value, inputs, resourceInputs, coverage: built.coverage, candidates: [...built.candidates, ...legacy], comparison, blocked: built.blocked };
    const url = URL.createObjectURL(new Blob([JSON.stringify(exported, (key, value) => typeof value === 'number' && !Number.isFinite(value) ? String(value) : value, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = `brick-efficiency-${profile.communityId}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}
