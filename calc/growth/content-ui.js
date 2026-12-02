import { CALCULATION_LABELS, contentCoverage, filterContentCoverage } from './content-coverage.js';
import { compareManualInvestments, createManualScenario } from './manual-investments.js';
import { GROWTH_OBJECTIVES } from './objectives.js';
import { formatGain, formatLog } from './engine.js';
import { CURRENCY_LABELS } from './stat-labels.js';
import { focusSpecContent } from './spec-efficiency-ui.js';

const $ = id => document.getElementById(id);
const node = (tag, text = '', className = '') => Object.assign(document.createElement(tag), { textContent: text, className });
const scenario = createManualScenario();
const scopeLabels = { current: '현재 스펙', production: '생산량', future: '향후 보상 1회', reset: '초기화·환생', temporary: '기간 한정 효과' };
let registry = null, account = null, started = false;

export function manualEffectText(logGain, direction = 'increase') {
  if (direction !== 'decrease') return formatGain(logGain);
  const decrease = -Math.expm1(-logGain * Math.LN10) * 100;
  return `${decrease.toLocaleString('ko-KR', { maximumSignificantDigits: 4 })}% 감소 · 역수 효율 ${formatLog(logGain)}배`;
}

function canonicalResource(value) {
  const key = String(value).trim();
  return Object.entries(CURRENCY_LABELS).find(([id, name]) => id === key || name === key)?.[0] || key;
}
function snapshotAmount(key) {
  const value = account?.snapshot?.c?.[key];
  if (value && typeof value === 'object' && Number.isFinite(value.c) && value.c >= 0 && Number.isSafeInteger(value.m ?? 0)) return `${value.c}e${3 * (value.m ?? 0)}`;
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return String(value);
  return typeof value === 'string' && /^\d+(\.\d+)?(e[+-]?\d+)?$/i.test(value) ? value : '';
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
    button.addEventListener('click', () => { $('manual-content').value = row.id; $('manual-name').value = row.name; $('manual-panel').open = true; $('manual-name').focus(); $('manual-panel').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    if (row.calculation === 'conditional') {
      const automatic = node('button', account ? '비용 효율 계산 보기' : '계정 조회 후 비용 효율 계산', 'secondary'); automatic.type = 'button';
      automatic.addEventListener('click', () => focusSpecContent(row.id)); article.append(automatic);
    }
    article.append(button); body.append(article);
  }
  $('content-cards').replaceChildren(rows.length ? body : node('p', '검색 조건에 맞는 콘텐츠가 없습니다.', 'empty'));
}

function addCostRow() {
  const row = node('div', '', 'manual-cost-row');
  for (const [field, label, placeholder] of [
    ['resource', '재화·재료', '예: Gold 또는 재료 이름'], ['amount', '필요 수량', '무료는 0'],
    ['balance', '현재 보유량', '모르면 비워 두세요'], ['incomePerHour', '시간당 수급량', '모르면 비워 두세요'],
  ]) {
    const wrapper = node('label', label); const input = document.createElement('input');
    input.type = 'text'; input.dataset.field = field; input.placeholder = placeholder; input.autocomplete = 'off';
    input.maxLength = field === 'resource' ? 80 : 100;
    if (field === 'resource') {
      input.setAttribute('list', 'manual-currency-list');
      input.addEventListener('change', () => {
        const balance = row.querySelector('[data-field="balance"]');
        balance.value = snapshotAmount(canonicalResource(input.value));
        balance.title = balance.value ? '불러온 통계 시점의 보유량입니다. 수정할 수 있습니다.' : '';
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
  return compareManualInvestments({ baseline: $('manual-baseline').value, direction: ['rank', 'brick'].includes(objective) ? 'decrease' : 'increase', candidates });
}
function renderComparisons() {
  const candidates = scenario.candidates;
  const target = $('manual-results'); target.replaceChildren();
  if (!candidates.length) { target.append(node('p', '콘텐츠를 골라 실제 비용과 투자 후 값을 입력하면 이곳에서 비교합니다.', 'fine')); return; }
  try {
    const result = comparison(candidates);
    let previous = '';
    for (const row of [...result.ranked, ...result.excluded]) {
      const group = row.reason ? 'excluded' : row.group;
      if (previous !== group) {
        let title = '조건 부족·별도 검토 (순위 없음)';
        if (group === 'excluded') title = '입력 확인 필요';
        else if (group.endsWith(':time')) title = `${scopeLabels[row.scope]} · 전체 비용 수급 시간 기준`;
        else if (group.includes(':currency:')) title = `${scopeLabels[row.scope]} · ${CURRENCY_LABELS[group.split(':currency:')[1]] || group.split(':currency:')[1]} 비용 기준`;
        target.append(node('h3', title)); previous = group;
      }
      const card = node('article', '', 'manual-result'); card.append(node('strong', row.name));
      if (row.reason) card.append(node('p', row.reason, 'error'));
      else {
        card.append(node('p', `${scopeLabels[row.scope]} · 입력값 기준 ${manualEffectText(row.gainLog10, row.direction)}`));
        card.append(node('p', row.costs.map(cost => `${CURRENCY_LABELS[cost.resource] || cost.resource} ${formatLog(cost.amountLog)}`).join(' + '), 'fine'));
        card.append(node('p', `전체 비용 수급 작업량: ${row.effortLog === null ? '수급량 미입력으로 미확정' : formatLog(row.effortLog, '시간')} · 보유량 반영 예상 대기: ${row.waitLog === null ? '보유량·수급량 미입력으로 미확정' : formatLog(row.waitLog, '시간')}`, 'fine'));
        card.append(node('p', `재료 보유: ${row.affordable === null ? '확인 필요' : row.affordable ? '입력 기준 충족' : '부족'}${row.executionSpecified ? '' : ' · 별도 실행 시간 미반영'}`, 'fine'));
        if (group === 'unranked') card.append(node('p', '수급 조건 또는 보상 발생·초기화·지속 시간에 대한 모델이 필요해 다른 투자와 순위를 매기지 않습니다.', 'fine'));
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
  $('manual-context').textContent = account ? `${account.communityId} · 통계 재화는 입력 행에서 선택하면 자동 채워집니다. 수급량과 투자 후 값은 직접 입력하세요.` : '계정 조회 없이도 직접 비교할 수 있습니다. 계정을 바꾸면 직접 입력한 비교는 초기화됩니다.';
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
  $('manual-clear').addEventListener('click', () => { scenario.clear(); renderComparisons(); });
  $('manual-baseline').addEventListener('input', renderComparisons);
  $('manual-objective').addEventListener('change', () => { scenario.clear(); $('manual-status').textContent = '목표를 변경해 이전 비교를 초기화했습니다. 같은 목표의 투자만 비교하세요.'; renderComparisons(); });
  $('manual-content').addEventListener('change', () => { $('manual-name').value = registry?.contents.find(row => row.id === $('manual-content').value)?.name || ''; });
  $('manual-form').addEventListener('submit', event => {
    event.preventDefault();
    try {
      const candidate = inputsCandidate(); candidate.id += `-${scenario.candidates.length}`;
      const result = comparison([candidate]);
      if (result.excluded.length) throw new Error(result.excluded[0].reason);
      scenario.add(candidate); $('manual-status').textContent = '입력한 가정으로 비교에 추가했습니다. 자동 추천 경로에는 합산되지 않습니다.'; renderComparisons();
    } catch (error) { $('manual-status').textContent = error.message; }
  });
  setContentAccount(account);
  fetch('./content-registry.json').then(response => { if (!response.ok) throw new Error('콘텐츠 목록을 불러오지 못했습니다.'); return response.json(); }).then(data => {
    contentCoverage(data); registry = data;
    $('manual-content').replaceChildren(new Option('직접 입력한 콘텐츠', ''), ...data.contents.map(row => new Option(row.name, row.id)));
    renderCoverage();
  }).catch(error => { $('content-summary').textContent = error.message; });
}
