import { recommendGrowth, quoteForge } from './forge-model.js';
import { GROWTH_OBJECTIVES } from './objectives.js';
import { buildGrowthCatalog } from './growth-catalog.js';
import { getArchivePreparationRecipes } from './archive-upgrades.js';
import { evaluateUnlocks } from './unlock-state.js';
import { buildProgressionBoard, classifyGoal } from './progression.js';
import { POWER_DESCRIPTION } from './objectives.js';
import { buildExistingEfficiency } from './spec-existing.js';
import { getSpecObjective, setLegacyEfficiency } from './spec-efficiency-ui.js';
import { routeTiles, renderRoadmap } from './upgrade-roadmap.js';
import { profileRecordNumber } from './profile-growth-state.js';
import { GEM_PURCHASE_PRICES } from './gem-forging.js';

const el = (tag, text, className = '') => Object.assign(document.createElement(tag), { textContent: text, className });
const $ = id => document.getElementById(id);
let profile;
let sources;
let latest;
let unlockRows = [];
const loaded = Promise.all(['forge-data.json', 'upgrade-data.json', 'additional-data.json', 'unlock-data.json', 'direct-data.json', 'archive-data.json', 'training-data.json'].map(async name => {
  const response = await fetch(new URL(name, import.meta.url));
  if (!response.ok) throw new Error('추천용 게임 데이터를 불러오지 못했습니다.');
  return response.json();
})).then(([forge, upgrades, additional, unlocks, direct, archive, training]) => {
  sources = { forge: { ...forge, recipes: [...forge.recipes, ...getArchivePreparationRecipes(archive)], materials: { ...forge.materials, ...additional.materials, ...direct.materials, ...archive.materials, ...training.materials } }, upgrades, additional, unlocks, direct, archive, training }; return sources;
});
// Attach a handler immediately so a data failure before the first lookup is not
// an unhandled rejection. The same failure remains available to showGrowth.
loaded.catch(() => {});

export function duration(seconds) {
  if (seconds === 0) return '추가 제련 없음';
  if (seconds < 60) return `${Math.ceil(seconds)}초`;
  if (seconds < 3600) return `${(seconds / 60).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}분`;
  if (seconds < 86400) return `${(seconds / 3600).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}시간`;
  return `${(seconds / 86400).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}일`;
}
function multiplier(log) {
  if (log < 6) return `×${(10 ** log).toLocaleString('ko-KR', { maximumSignificantDigits: 5 })}`;
  return `×${(10 ** (log % 1)).toFixed(3)}e${Math.floor(log)}`;
}
function materials(values) {
  return Object.entries(values).filter(([,n]) => n > 0).map(([key,n]) => `${sources.forge.materials[key]?.name || key} ${n >= 1e9 ? n.toExponential(3) : n.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}`).join(' · ') || '추가 소모 없음';
}
function listMaterials(title, values) {
  const p = el('p', '', 'fine'); p.append(el('strong', `${title} `), document.createTextNode(materials(values))); return p;
}
const statusLabel = { unlocked: '해금 완료', locked: '미해금', unknown: '확인 필요' };
function renderUnlocks() {
  const counts = { unlocked: 0, locked: 0, unknown: 0 };
  unlockRows.forEach(row => counts[row.status]++);
  $('unlock-count').textContent = `완료 ${counts.unlocked} · 미해금 ${counts.locked} · 확인 필요 ${counts.unknown}`;
  const filter = $('unlock-filter').value; const query = $('unlock-search').value.trim().toLowerCase();
  const rows = unlockRows.filter(row => (filter === 'all' || (filter === 'next' ? row.status !== 'unlocked' : row.status === 'unlocked')) && `${row.name} ${row.id}`.toLowerCase().includes(query));
  $('unlock-cards').replaceChildren(...rows.map(row => {
    const card = el('article', '', 'unlock-card'); const head = el('div', '', 'route-head');
    head.append(el('h3', row.name), el('span', statusLabel[row.status], `goal-tag ${row.status}`)); card.append(head);
    for (const condition of row.conditions) {
      let label = condition.label;
      if (typeof condition.current === 'number' && typeof condition.target === 'number') label += ` · ${condition.current.toLocaleString('ko-KR')} / ${condition.target.toLocaleString('ko-KR')}`;
      if (condition.remaining > 0) label += ` · ${condition.remaining.toLocaleString('ko-KR')} 부족`;
      card.append(el('p', label, 'fine'));
    }
    if (row.status !== 'unlocked') card.append(el('p', row.prerequisitesMet ? '확인된 조건은 충족했지만 완료 기록은 확인되지 않았습니다.' : '확인된 조건부터 충족하고 최신 스펙을 다시 조회하세요.', 'fine'));
    if (row.status !== 'unlocked' && !row.costKnown) card.append(el('p', '해금 비용·첫 보상까지의 경로는 아직 효율 순위에 포함하지 않습니다.', 'fine'));
    return card;
  }));
  if (!rows.length) $('unlock-cards').append(el('p', filter === 'next' && !query ? '이 목록에는 미해금·확인 필요 항목이 없습니다. 전체 콘텐츠에서 완료 상태를 확인할 수 있습니다.' : '조건에 맞는 콘텐츠가 없습니다.', 'empty'));
}
function badges(goal, threshold) {
  const flags = classifyGoal(goal, threshold); const box = el('div', '', 'goal-tags');
  if (flags.unlock) box.append(el('span', goal.hasPrerequisites ? '선행 해금 경로' : '단계 해금', 'goal-tag unlock'));
  if (flags.spike) box.append(el('span', '큰 상승', 'goal-tag spike'));
  if (flags.milestone) box.append(el('span', '주요 보상', 'goal-tag milestone'));
  if (!flags.unlock && !flags.spike && !flags.milestone) box.append(el('span', '일반 강화', 'goal-tag'));
  if (!flags.withinBudget) box.append(el('span', '예산 초과', 'goal-tag locked'));
  return box;
}
function renderOpportunities(board) {
  const empty = { ready: '선행 투자 없이 비교 가능한 후보가 없습니다.', unlock: '비용까지 계산할 수 있는 선행 해금 경로가 없습니다. 위 해금 지도와 확인 필요 목표를 참고하세요.', spikes: '선택한 상승폭 기준에 해당하는 후보가 없습니다.', later: '현재 비교 범위에 보류 후보가 없습니다.' };
  for (const key of ['ready', 'unlock', 'spikes', 'later', 'parallel']) {
    const target = $(`opportunity-${key}`);
    target.replaceChildren(...board[key].map(goal => {
      const card = el('article', '', 'opportunity-card');
      card.append(badges(goal, board.threshold), el('h4', `${goal.name} ${goal.from} → ${goal.to}`), el('p', `${multiplier(goal.logGain)}${key === 'parallel' ? ' · 제련 외 투자' : ` · 기본 제련 ${duration(goal.quote.seconds)}`}`, 'route-gain'));
      card.append(listMaterials('소모 재료', goal.quote.requirements));
      if (goal.quote.productionSeconds) card.append(el('p',`별도 서적 제작 ${duration(goal.quote.productionSeconds)} · 제련 예산 제외`,'fine'));
      if (goal.hasPrerequisites) card.append(el('p', goal.actions.map(action => `${action.name} ${action.from}→${action.to}`).join(' → '), 'fine'));
      if (goal.rewards.length) card.append(el('p', goal.rewards.join(' · '), 'fine'));
      if (key === 'later') card.append(el('p', goal.withinBudget ? '현재 비용 대비 효율이 상위 후보보다 낮습니다.' : '선행 준비를 포함한 기본 제련 시간이 선택한 예산을 넘습니다.', 'fine'));
      return card;
    }));
    if (!board[key].length && empty[key]) target.append(el('p', empty[key], 'fine'));
  }
  $('parallel-section').hidden = !board.parallel.length;
}
function resetResult() {
  latest = null;
  $('growth-roadmap').replaceChildren(); $('growth-roadmap-section').hidden = true;
  for (const id of ['growth-summary', 'growth-route', 'growth-materials', 'growth-alternatives', 'growth-excluded', 'growth-model-details', 'growth-scope', 'blocked-targets', 'opportunity-ready', 'opportunity-unlock', 'opportunity-spikes', 'opportunity-later', 'opportunity-parallel', 'training-opportunities', 'unlock-cards']) $(id).replaceChildren();
  $('parallel-section').hidden = true; $('training-section').hidden = true;
  unlockRows = []; $('content-progress').hidden = true;
  $('growth-empty').hidden = true;
  $('growth-coverage').textContent = '';
  $('growth-model-note').textContent = '';
  $('growth-export').disabled = true;
}
function render() {
  resetResult();
  if (!profile || !sources) return;
  refreshCostEfficiency();
  const objective = $('growth-objective').value;
  const built = buildGrowthCatalog(profile.snapshot, sources, objective);
  unlockRows = evaluateUnlocks(profile.snapshot, sources.unlocks); renderUnlocks(); $('content-progress').hidden = false;
  const forgeLevel = profileRecordNumber(profile.snapshot, 'forge_level');
  const hours = Number($('growth-budget').value);
  const result = recommendGrowth(built.tracks, sources.forge, {
    forgeLevel, steps: Number($('growth-steps').value), maxSeconds: hours > 0 ? hours * 3600 : Infinity,
  });
  const threshold = Number($('growth-spike').value); const board = buildProgressionBoard(result, threshold);
  renderOpportunities(board);
  const future = built.opportunities.map(row => ({...row,quote:quoteForge(row.requirements,sources.forge,{forgeLevel})}));
  $('training-opportunities').replaceChildren(...future.map(row => {
    const card = el('article','','opportunity-card');
    card.append(el('span','이후 보상','goal-tag'),el('h4',`${row.name} ${row.from} → ${row.to}`));
    card.append(el('p',`${row.effectLabel} · ${multiplier(row.logGain)}`,'route-gain'));
    card.append(listMaterials('소모 재료',row.requirements));
    card.append(el('p',row.quote.ok ? `기본 제련 ${duration(row.quote.seconds)} · 보상 발생까지의 진행 시간 별도` : row.quote.reason,'fine'));
    if (row.actions?.length > 1) card.append(el('p',row.actions.map(action=>`${action.name} ${action.from}→${action.to}`).join(' → '),'fine'));
    if (row.note) card.append(el('p',row.note,'fine'));
    return card;
  }));
  $('training-section').hidden = !future.length;
  const blocked = built.blockedTargets || [];
  $('blocked-targets').replaceChildren(...blocked.map(goal => {
    const card = el('article', '', 'opportunity-card'); card.append(el('h4', goal.name), el('p', goal.reason, 'fine'));
    (goal.conditions || []).forEach(condition => card.append(el('p', typeof condition === 'string' ? condition : condition.label, 'fine'))); return card;
  }));
  $('blocked-targets-section').hidden = !blocked.length;
  latest = { objective, inputProvenance: profile.growthInputProvenance || [], inputContext: profile.growthInputContext || null, spikeMultiplier: threshold, unlocks: unlockRows, blockedTargets: blocked, futureOpportunities:future, scope:built.scope, basis: 'base-serial-forge-seconds', assumptions: ['기초 재료 충분', '완제품 초기 재고 0', '공통 제련 속도 보너스 제외', '재료 수급·강화 실행 시간 제외', ...built.assumptions], ...result };
  $('growth-coverage').textContent = built.coverage;
  $('growth-model-note').textContent = `${objective === 'power' ? `${POWER_DESCRIPTION} ` : ''}부스터 포인트를 쓰지 않는 제작 경로로 계산합니다. 부스터 사용은 게임에서 직접 선택하세요. 신수 배율은 황금 큐브·특이 강화 보정을 1로 둔 기본 모델입니다. 실제 배율과 추천 순위가 달라질 수 있습니다.`;
  $('growth-model-details').replaceChildren(...(built.assumptions || []).map(text => el('p', text, 'fine')));
  $('growth-scope').replaceChildren(...built.scope.map(row=>{const p=el('p','','fine');p.append(el('strong',`${row.name}: `),document.createTextNode(row.coverage || '현재 목표에서 비교 가능한 항목 없음'));return p;}));
  const objectiveLabel = GROWTH_OBJECTIVES.find(item => item.id === objective)?.label || objective;
  $('growth-summary').replaceChildren(...[
    [result.route.length ? multiplier(result.totalLogGain) : '—', `${objectiveLabel} 누적 배율`],
    [duration(result.totalSeconds), '누적 기본 제련 시간'],
    [`${result.route.length}묶음`, '현재 조건의 추천 경로'],
  ].map(([value,label]) => { const box = el('div', '', 'stat-card'); box.append(el('span', label), el('strong', value)); return box; }));
  $('growth-route').replaceChildren(...result.route.map((step, routeIndex) => {
    const item = el('li', '', 'route-card');
    item.id = `growth-route-detail-${routeIndex}`; item.tabIndex = -1;
    const heading = el('div', '', 'route-head');
    heading.append(el('span', String(step.order), 'route-order'), el('h3', `${step.name} · ${step.from} → ${step.to}`));
    item.append(badges(step, threshold), heading, el('p', `${multiplier(step.logGain)} · 기본 제련 ${duration(step.quote.seconds)} · 누적 ${duration(step.totalSeconds)}`, 'route-gain'));
    if (step.actions.length > 1) {
      const path = el('ol', '', 'dependency-path');
      for (const action of step.actions) path.append(el('li', `${action.name} ${action.from} → ${action.to} · ${multiplier(action.logGain)} · 기본 제련 ${duration(action.quote.seconds)}`));
      item.append(path);
    }
    if (step.unlocks.length) item.append(el('p', `열리는 단계: ${step.unlocks.join(' · ')}`, 'fine'));
    if (step.rewards.length) item.append(el('p', `획득 보상: ${step.rewards.join(' · ')}`, 'fine'));
    if (step.note) item.append(el('p', step.note, 'fine'));
    if (step.quote.productionSeconds) item.append(el('p',`서적 제작 기본 작업량 ${duration(step.quote.productionSeconds)} 별도 · 제작 대기열 최대 250권 · 제련 시간 예산에는 포함하지 않음`,'fine'));
    const detail = document.createElement('details'); detail.append(el('summary', '소모 재료와 제작 내역'));
    detail.append(listMaterials('강화에 투입', step.quote.requirements), listMaterials('기초 재료 소모', step.quote.leaves));
    const crafts = Object.entries(step.quote.crafts).map(([id,n]) => `${sources.forge.recipes.find(r => String(r.id) === String(id))?.name || id} ${n}회`).join(' · ');
    detail.append(el('p', crafts || '앞 단계에서 만든 잔여 재료를 사용합니다.', 'fine'));
    item.append(detail); return item;
  }));
  const tiles = routeTiles(result.route);
  renderRoadmap($('growth-roadmap'), tiles);
  $('growth-roadmap-section').hidden = !tiles.length;
  $('growth-roadmap-count').textContent = `${result.route.length}묶음 · 선행 준비 포함 ${tiles.length}단계`;
  $('growth-empty').hidden = result.route.length > 0;
  $('growth-empty').textContent = !Number.isSafeInteger(forgeLevel) ? '제련 레벨이 제공되지 않아 추천을 계산할 수 없습니다.' : '이 목표에서 현재 조건으로 계산 가능한 다음 투자가 없습니다. 목표 보너스나 시간 범위를 바꾸거나 아래 제외 사유를 확인하세요.';
  $('growth-materials').replaceChildren(listMaterials('경로 전체 기초 재료', result.leaves), listMaterials('제작 후 잔여 재료', result.stock));
  if (result.totalProductionSeconds) $('growth-materials').append(el('p',`서적 제작 기본 작업량 합계 ${duration(result.totalProductionSeconds)} · 제련과 별도 처리되므로 완료 예상 시간으로 합산하지 않습니다.`,'fine'));
  const unique = [...new Map(result.initialRanking.map(row => [row.id, result.initialRanking.find(r => r.id === row.id)])).values()].slice(0, 8);
  const topScore = unique[0]?.score;
  $('growth-alternatives').replaceChildren(...unique.map(row => {
    const relative = topScore === Infinity ? (row.score === Infinity ? 100 : 0) : row.score / topScore * 100;
    return el('p', `${row.name} ${row.from} → ${row.to} · ${multiplier(row.logGain)} / ${duration(row.quote.seconds)} · 효율지수 ${relative.toFixed(1)} (현재 1위 = 100)`, 'fine');
  }));
  const exclusions = [...built.excluded, ...result.excluded];
  $('growth-excluded').replaceChildren(...exclusions.map(row => el('li', `${row.name}: ${row.reason}`)));
  if (!exclusions.length) $('growth-excluded').append(el('li', '추가 제외 사유 없음'));
  $('growth-export').disabled = false;
  $('growth-status').textContent = profile.growthInputProvenance?.length ? `사용자가 보충·변경한 상태 ${profile.growthInputProvenance.length}개를 반영한 추천입니다. 원본 통계와 다를 수 있습니다.` : '통계 시점의 스펙으로 계산했습니다. 실제 강화 후 다시 조회하면 경로가 갱신됩니다.';
}

export function refreshCostEfficiency() {
  if (!profile || !sources) return;
  const compared = buildExistingEfficiency(profile.snapshot, sources, getSpecObjective(), { forgePrices: GEM_PURCHASE_PRICES });
  setLegacyEfficiency(compared.candidates, compared.resources);
}

export function clearGrowth() { profile = null; resetResult(); $('growth-panel').hidden = true; }
export async function showGrowth(data) {
  resetResult();
  profile = data;
  $('growth-panel').hidden = false;
  $('growth-status').textContent = '자동 스펙으로 투자 경로를 계산하는 중입니다…';
  try {
    await loaded;
    if (profile !== data) return;
    render();
  } catch (error) {
    if (profile !== data) return;
    resetResult();
    $('growth-status').textContent = `추천 계산 불가: ${error.message}`;
    $('growth-route').replaceChildren(); $('growth-summary').replaceChildren();
  }
}

$('growth-objective').replaceChildren(...GROWTH_OBJECTIVES.map(item => new Option(item.label, item.id)));
for (const id of ['growth-objective','growth-budget','growth-steps','growth-spike']) $(id).addEventListener('change', () => {
  try { render(); } catch (error) { $('growth-status').textContent = `추천 계산 불가: ${error.message}`; }
});
$('unlock-filter').addEventListener('change', renderUnlocks);
$('unlock-search').addEventListener('input', renderUnlocks);
$('growth-refresh').addEventListener('click', () => $('lookup-form').requestSubmit());
$('growth-export').addEventListener('click', () => {
  if (!latest || !profile) return;
  const blob = new Blob([JSON.stringify({ communityId: profile.communityId, snapshotAt: profile.snapshotAt, ...latest }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url;
  link.download = `brick-growth-${profile.communityId}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
});
