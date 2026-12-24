import { CALCULATION_LABELS, contentCoverage, filterContentCoverage } from './content-coverage.js';
import { compareManualInvestments, createManualScenario } from './manual-investments.js';
import { GROWTH_OBJECTIVES } from './objectives.js';
import { formatGain, formatLog, logValue } from './engine.js';
import { CURRENCY_LABELS } from './stat-labels.js';
import { PROFILE_BONUS_KEYS } from './profile-bonuses.js';
import { createGemValuation } from './gem-valuation.js';
import { profileRecordNumber } from './profile-growth-state.js';
import { getArchivePreparationRecipes } from './archive-upgrades.js';
import { formatPowerPerGem, formatTotalPowerGain, showsPowerPerGem, POWER_PER_GEM_NOTE } from './power-per-gem.js';

const displayName = value => globalThis.translateEnglish?.(value) ?? value;
const $ = id => document.getElementById(id);
const node = (tag, text = '', className = '') => Object.assign(document.createElement(tag), { textContent: text, className });
const scenario = createManualScenario();
const scopeLabels = { current: '현재 스펙', production: '생산량', future: '향후 보상 1회', reset: '초기화·환생', temporary: '기간 한정 효과' };
let registry = null, account = null, started = false, forgeData = null, resourceDefinitions = {};

export function manualEffectText(logGain, direction = 'increase') {
  if (direction !== 'decrease') return formatGain(logGain);
  const decrease = -Math.expm1(-logGain * Math.LN10) * 100;
  return `${decrease.toLocaleString('ko-KR', { maximumSignificantDigits: 4 })}% 감소 · 역수 효율 ${formatLog(logGain)}배`;
}

function canonicalResource(value) {
  const key = String(value).trim();
  if (Object.hasOwn(resourceDefinitions, key)) return key;
  const matches = Object.entries(resourceDefinitions).filter(([id, row]) => displayName(row.name) === key || displayName(forgeData?.materials?.[id]?.name) === key || row.name === key || row.snapshotKey === key || forgeData?.materials?.[id]?.name === key);
  if (matches.length === 1) return matches[0][0];
  return Object.entries(CURRENCY_LABELS).find(([id, name]) => id === key || name === key || displayName(name) === key)?.[0] || key;
}
function resourceLabel(key) {
  return forgeData?.materials?.[key]?.name || CURRENCY_LABELS[resourceDefinitions[key]?.snapshotKey || key] || resourceDefinitions[key]?.name || key;
}
function snapshotAmount(key) {
  if (document.getElementById('unified-context')?.value === 'new-world') return '';
  const value = account?.snapshot?.c?.[resourceDefinitions[key]?.snapshotKey || key];
  if (value && typeof value === 'object' && Number.isFinite(value.c) && value.c >= 0 && Number.isSafeInteger(value.m ?? 0)) return `${value.c}e${3 * (value.m ?? 0)}`;
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return String(value);
  return typeof value === 'string' && /^\d+(\.\d+)?(e[+-]?\d+)?$/i.test(value) ? value : '';
}
const manualBonusKeys = { gold: 'Gold', rank: 'RankPowerDown', brick: 'BlockHpDown', science: 'SciencePoint', quantum: 'QuantumPoint', dimension: 'DStone', ether: 'Ether', soul: 'PrestigeBonus', destiny: 'DestinyEnergy', ash: 'Ash',
  'stat:1': 'Gold', 'stat:2': 'Power', 'stat:30': 'AllWeaponDmg', 'stat:51': 'CriDmg', 'stat:53': 'SuperCriDmg', 'stat:70': 'WeaponEnhanceBonus', 'stat:71': 'WeaponEnhanceCostDown', 'stat:200': 'BlockHpDown', 'stat:201': 'ResearchCostDown', 'stat:202': 'RankPowerDown', 'stat:300': 'PrestigeBonus', 'stat:320': 'SciencePoint', 'stat:340': 'Ether', 'stat:343': 'Tachyon', 'stat:345': 'DFuel', 'stat:350': 'DStone', 'stat:528': 'DestinyEnergy', 'stat:530': 'QuantumPoint' };
function syncManualBaseline() {
  const objective = $('manual-objective').value, key = /^stat:\d+$/.test(objective) ? PROFILE_BONUS_KEYS[Number(objective.slice(5))] : manualBonusKeys[objective];
  const raw = document.getElementById('unified-context')?.value === 'new-world' ? null : account?.snapshot?.b?.[key];
  let value = '';
  if (raw && typeof raw === 'object' && Number.isFinite(raw.c) && raw.c > 0 && Number.isSafeInteger(raw.m ?? 0)) value = `${raw.c}e${3 * (raw.m ?? 0)}`;
  else if ((typeof raw === 'number' || typeof raw === 'string') && String(raw).trim()) { try { const log = logValue(raw); if (log !== null && log !== -Infinity) value = String(raw); } catch {} }
  $('manual-baseline').value = value || '1'; $('manual-baseline').readOnly = true;
  $('manual-baseline-note').textContent = value
    ? `공개 프로필의 ${key} 원값 ${value}를 자동 적용했습니다. 투자 후 값도 이 서버 값과 같은 단위로 입력하세요. 원값 단위와 게임 표시 단위가 다르면 그대로 비교하지 마세요.`
    : `${objective === 'power' ? '5종 통합 파워는 프로필의 단일 Power 값과 같은 지표가 아닙니다. ' : ''}현재를 1로 정규화한 상대 비교입니다. 투자 후 20% 상승은 1.2, 10% 감소는 0.9로 입력하세요. 공개 통계의 실제 현재 수치로 추정한 값이 아닙니다.`;
}
function renderCoverage() {
  if (!registry) return;
  const all = contentCoverage(registry, account?.snapshot || null);
  const rows = filterContentCoverage(all, { search: $('content-search').value, calculation: $('content-filter').value });
  $('content-count').textContent = `${rows.length} / ${all.length}개 분야 · 데이터 ${registry.dataVersion}`;
  const counts = Object.entries(CALCULATION_LABELS).map(([key, label]) => `${label} ${all.filter(row => row.calculation === key).length}개`);
  $('content-summary').textContent = counts.join(' · ');
  const body = document.createDocumentFragment();
  for (const row of rows) {
    const article = node('article', '', 'content-card');
    const heading = node('div', '', 'content-card-heading');
    heading.append(node('h3', row.name), node('span', row.calculationLabel, `content-state content-state-${row.calculation}`));
    article.append(heading, node('p', row.category, 'fine'), node('p', row.scopeNote || '', 'fine'));
    const stats = !row.hasSnapshot ? '스펙 조회 전' : row.hasRelatedStatistics ? `관련 통계: ${row.itemCount}개 항목 · ${row.suppliedRecords.length}개 기록 제공` : '관련 통계 미제공';
    article.append(node('p', `${stats} — 통계 제공 여부와 계산 가능 여부는 다릅니다.`, 'fine'));
    if (row.missingInputs?.length) article.append(node('p', `추가 확인: ${row.missingInputs.join(' · ')}`, 'fine'));
    const button = node('button', '직접 비교에 추가', 'secondary'); button.type = 'button';
    button.addEventListener('click', () => { $('manual-content').value = row.id; $('manual-name').value = displayName(row.name); $('manual-panel').open = true; $('manual-name').focus(); $('manual-panel').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    if (row.calculation === 'conditional') {
      const automatic = node('button', account ? '비용 효율 계산 보기' : '계정 조회 후 비용 효율 계산', 'secondary'); automatic.type = 'button';
      automatic.addEventListener('click', () => document.dispatchEvent(new CustomEvent('growth-focus-content', { detail: { contentId: row.id } }))); article.append(automatic);
    }
    article.append(button); body.append(article);
  }
  $('content-cards').replaceChildren(rows.length ? body : node('p', '검색 조건에 맞는 콘텐츠가 없습니다.', 'empty'));
}

function addCostRow() {
  const row = node('div', '', 'manual-cost-row');
  for (const [field, label, placeholder] of [
    ['resource', '재화·재료', '예: Gold 또는 재료 이름'], ['amount', '필요 수량', '무료는 0'],
    ['balance', '현재 보유량', '모르면 비워 두세요'],
  ]) {
    const wrapper = node('label', label); const input = document.createElement('input');
    input.type = 'text'; input.dataset.field = field; input.placeholder = placeholder; input.autocomplete = 'off';
    input.maxLength = field === 'resource' ? 80 : 100;
    if (field === 'resource') {
      input.setAttribute('list', 'manual-currency-list');
      input.addEventListener('change', () => {
        const balance = row.querySelector('[data-field="balance"]');
        balance.value = snapshotAmount(canonicalResource(input.value));
        balance.readOnly = balance.value !== '';
        balance.title = balance.value !== '' ? '공개 프로필의 보유량을 자동 적용합니다.' : '';
      });
    }
    wrapper.append(input); row.append(wrapper);
  }
  const remove = node('button', '삭제', 'secondary'); remove.type = 'button'; remove.setAttribute('aria-label', '재료 행 삭제');
  remove.addEventListener('click', () => row.remove()); row.append(remove);
  $('manual-costs').append(row);
}
function inputsCandidate() {
  return {
    id: String(Date.now()), contentId: $('manual-content').value,
    name: $('manual-name').value.trim(), after: $('manual-after').value.trim(), scope: $('manual-scope').value,
    executionHours: $('manual-execution').value.trim(),
    costs: [...$('manual-costs').children].map(row => {
      const cost = Object.fromEntries([...row.querySelectorAll('input')].map(input => [input.dataset.field, input.value.trim()]));
      cost.resource = canonicalResource(cost.resource); return cost;
    }),
  };
}
function comparison(candidates) {
  const objective = $('manual-objective').value;
  const valuation = createGemValuation({ recipes: forgeData?.recipes || [], forgeLevel: profileRecordNumber(account?.snapshot, 'forge_level'), resources: resourceDefinitions, context: document.getElementById('unified-context')?.value || 'main' });
  const normalized = candidates.map(row => ({ ...row, costs: row.costs?.map(cost => ({ ...cost, resource: canonicalResource(cost.resource) })) }));
  return compareManualInvestments({ baseline: $('manual-baseline').value, direction: ['rank', 'brick', 'stat:71', 'stat:200', 'stat:201', 'stat:202', 'stat:204'].includes(objective) ? 'decrease' : 'increase', candidates: normalized, costBasis: 'gem', valuation });
}
function renderComparisons() {
  document.dispatchEvent(new CustomEvent('growth-manual-change'));
  const candidates = scenario.candidates;
  const target = $('manual-results'); target.replaceChildren();
  if (!candidates.length) { target.append(node('p', '콘텐츠를 골라 실제 비용과 투자 후 값을 입력하면 이곳에서 비교합니다.', 'fine')); return; }
  try {
    const result = comparison(candidates);
    if ($('manual-objective').value === 'power') target.append(node('p', POWER_PER_GEM_NOTE, 'fine power-per-gem-note'));
    let previous = '';
    for (const row of [...result.ranked, ...result.excluded]) {
      const group = row.reason ? 'excluded' : row.group;
      if (previous !== group) {
        let title = '조건 부족·별도 검토 (순위 없음)';
        if (group === 'excluded') title = '입력 확인 필요';
        else if (group.endsWith(':gem')) title = `${scopeLabels[row.scope]} · 보석 환산 비용 기준`;
        else if (group.includes(':currency:')) title = `${scopeLabels[row.scope]} · ${CURRENCY_LABELS[group.split(':currency:')[1]] || group.split(':currency:')[1]} 비용 기준`;
        target.append(node('h3', title)); previous = group;
      }
      const card = node('article', '', 'manual-result'); card.append(node('strong', row.name));
      if (row.reason) card.append(node('p', row.reason, 'error'));
      else {
        const totalEffect = $('manual-objective').value === 'power' ? `전체 파워 상승률: ${formatTotalPowerGain(row.gainLog10)}` : manualEffectText(row.gainLog10, row.direction);
        card.append(node('p', `${scopeLabels[row.scope]} · 입력값 기준 ${totalEffect}`));
        if (showsPowerPerGem({ objective: $('manual-objective').value, basis: 'gem', scope: row.scope })) {
          card.append(node('p', formatPowerPerGem(row.gainLog10, row.gemCostLog10), 'fine power-per-gem'));
        }
        card.append(node('p', row.costs.map(cost => `${resourceLabel(cost.resource)} ${formatLog(cost.amountLog)}`).join(' + '), 'fine'));
        if (row.gemCostLog10 !== undefined && row.gemCostLog10 !== null) card.append(node('p', `환산 비용: 보석 ${formatLog(row.gemCostLog10)}개 · 마법서 ${row.bookCostText}개 상당`, 'fine'));
        if (row.unpricedCosts?.length) card.append(node('p', `확인된 비용: 보석 ${row.pricedGemCostText}개 상당 + 미환산 재료 ${row.unpricedCosts.map(cost => `${resourceLabel(cost.resource)} ${cost.amount}`).join(' · ')}`, 'fine'));
        if (row.excludedValuationCosts?.length) card.append(node('p', `환산 비용 제외: ${row.excludedValuationCosts.map(cost => `${resourceLabel(cost.resource)} ${cost.amount}`).join(' · ')} · 실제 필요 재료는 유지`, 'fine'));
        card.append(node('p', `재료 보유: ${row.affordable === null ? '확인 필요' : row.affordable ? '입력 기준 충족' : '부족'}${row.executionSpecified ? '' : ' · 별도 실행 시간 미반영'}`, 'fine'));
        if (group === 'unranked') card.append(node('p', row.valuationReason || '재료의 환산 근거 또는 보상 발생·초기화·지속 시간에 대한 모델이 필요해 통합 순위에 포함하지 않습니다.', 'fine'));
      }
      const remove = node('button', '비교에서 삭제', 'secondary'); remove.type = 'button';
      remove.addEventListener('click', () => { scenario.remove(scenario.candidates.findIndex(candidate => candidate.id === row.id)); renderComparisons(); });
      card.append(remove); target.append(card);
    }
  } catch (error) { target.append(node('p', error.message, 'error')); }
}

export function setContentAccount(next) {
  account = next || null; const changed = scenario.setAccount(account?.communityId);
  if (!started) return;
  if (changed) {
    $('manual-baseline').value = '1'; $('manual-after').value = ''; $('manual-execution').value = '';
    $('manual-name').value = ''; $('manual-content').value = ''; $('manual-scope').value = 'current';
    $('manual-objective').value = 'power'; $('manual-status').textContent = '';
  }
  $('manual-context').textContent = account ? `${account.communityId} · 조회 가능한 보유량은 자동 적용합니다. 실제 비용과 투자 후 값만 보충하세요.` : '계정 조회 없이도 직접 비교할 수 있습니다. 계정을 바꾸면 직접 입력한 비교는 초기화됩니다.';
  syncManualBaseline();
  $('manual-costs').replaceChildren(); addCostRow();
  renderCoverage(); renderComparisons();
}

export function initContentUI() {
  if (started) return; started = true;
  $('content-filter').replaceChildren(new Option('전체 계산 상태', 'all'), ...Object.entries(CALCULATION_LABELS).map(([key, label]) => new Option(label, key)));
  $('manual-objective').replaceChildren(...GROWTH_OBJECTIVES.map(row => new Option(row.label, row.id)));
  $('manual-scope').replaceChildren(...Object.entries(scopeLabels).map(([id, label]) => new Option(label, id)));
  $('manual-currency-list').replaceChildren(...Object.entries(CURRENCY_LABELS).map(([id, label]) => { const option = document.createElement('option'); option.value = id; option.label = label; return option; }));
  $('content-search').addEventListener('input', renderCoverage); $('content-filter').addEventListener('change', renderCoverage);
  $('manual-add-cost').addEventListener('click', addCostRow);
  $('manual-unified').addEventListener('change', renderComparisons);
  $('manual-clear').addEventListener('click', () => { scenario.clear(); renderComparisons(); });
  $('manual-baseline').addEventListener('input', renderComparisons);
  $('manual-objective').addEventListener('change', () => { scenario.clear(); syncManualBaseline(); $('manual-status').textContent = '목표를 변경해 이전 비교를 초기화했습니다. 같은 목표의 투자만 비교하세요.'; renderComparisons(); });
  document.addEventListener('growth-context-change', () => { scenario.clear(); syncManualBaseline(); $('manual-costs').replaceChildren(); addCostRow(); renderComparisons(); });
  $('manual-content').addEventListener('change', () => { $('manual-name').value = displayName(registry?.contents.find(row => row.id === $('manual-content').value)?.name || ''); });
  $('manual-form').addEventListener('submit', event => {
    event.preventDefault();
    try {
      const candidate = inputsCandidate(); candidate.id += `-${scenario.candidates.length}`;
      candidate.context = document.getElementById('unified-context')?.value || 'main';
      const result = comparison([candidate]);
      if (result.excluded.length) throw new Error(result.excluded[0].reason);
      scenario.add(candidate); $('manual-status').textContent = $('manual-unified').checked ? '입력한 가정으로 비교에 추가했습니다. 통합 추천에서 목표·범위와 조건을 확인합니다.' : '입력한 가정으로 별도 비교에 추가했습니다.'; renderComparisons();
    } catch (error) { $('manual-status').textContent = error.message; }
  });
  setContentAccount(account);
  Promise.all(['forge-data.json', 'full-growth-data.json', 'archive-data.json', 'additional-data.json'].map(name => fetch(`./${name}`).then(response => { if (!response.ok) throw new Error('제작 환산 데이터를 불러오지 못했습니다.'); return response.json(); }))).then(([forge, full, archive, additional]) => {
    forgeData = { ...forge, recipes: [...forge.recipes, ...getArchivePreparationRecipes(archive)], materials: { ...forge.materials, ...additional.materials, ...archive.materials } }; resourceDefinitions = full.resources;
    const choices = new Map(Object.entries(CURRENCY_LABELS));
    for (const [id, row] of Object.entries(resourceDefinitions)) choices.set(id, forgeData.materials[id]?.name || row.name);
    function refreshChoices() {
      const aliases = new Map([...$('manual-currency-list').options].map(option => [option.value, option.dataset.resourceId]));
      for (const input of $('manual-costs').querySelectorAll('input[data-field="resource"]')) {
        const id = aliases.get(input.value);
        if (choices.has(id)) input.value = displayName(choices.get(id));
      }
      $('manual-currency-list').replaceChildren(...[...choices].map(([id, label]) => {
        const option = document.createElement('option');
        option.value = option.label = displayName(label);
        option.dataset.resourceId = id;
        return option;
      }));
    }
    refreshChoices();
    window.addEventListener('languagechange', refreshChoices);
    // Rows entered before metadata arrived can now use the public balance too.
    for (const input of $('manual-costs').querySelectorAll('input[data-field="resource"]')) if (input.value.trim()) {
      const automatic = snapshotAmount(canonicalResource(input.value));
      if (automatic !== '') { const balance = input.closest('.manual-cost-row').querySelector('[data-field="balance"]'); balance.value = automatic; balance.readOnly = true; }
    }
    renderComparisons();
  }).catch(() => { /* Direct gems/books still compare; other material values remain unknown. */ });
  fetch('./content-registry.json').then(response => { if (!response.ok) throw new Error('콘텐츠 목록을 불러오지 못했습니다.'); return response.json(); }).then(data => {
    contentCoverage(data); registry = data;
    $('manual-content').replaceChildren(new Option('직접 입력한 콘텐츠', ''), ...data.contents.map(row => new Option(row.name, row.id)));
    renderCoverage();
  }).catch(error => { $('content-summary').textContent = error.message; });
}

export function getManualUnifiedScenario() {
  if (!$('manual-unified')?.checked || !account) return null;
  return { communityId: account.communityId, objective: $('manual-objective').value, ...comparison(scenario.candidates) };
}
