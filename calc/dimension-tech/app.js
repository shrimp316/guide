import { loadData, decodeCode, encodeCode, validateSelection } from './engine.js';
import { evaluateSelection, optimizeSelection } from './optimizer.js';
import { getMainBuildPlan } from './main-build.js';

const SAMPLE = '[100] Dimensional Tech : 메인 (*DT*CweA7/18//8/+L//P/j/8/8/Aw==*)';
const STORAGE_KEY = 'dimension-lab-presets-v1';
const $ = (id) => document.getElementById(id);
const state = { nodes: [], byId: new Map(), data: null, assets: null, selected: new Set(), budget: 100, detailId: 16001, filter: 'all', name: '메인 · 예시', validation: null, code: '', revision: 0, ready: false, guidePlan: null };
const optimization = { mode: 'main', stage: 'after', result: null, busy: false, revision: 0 };
let saved = [], toastTimer, encodeTimer, undoAction;
const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, className, text) { const element = document.createElement(tag); if (className) element.className = className; if (text !== undefined) element.textContent = text; return element; }
function notify(message, undo) {
  clearTimeout(toastTimer); $('toast-message').textContent = message; $('toast').hidden = false;
  undoAction = undo; $('toast-undo').hidden = !undo;
  toastTimer = setTimeout(() => { $('toast').hidden = true; undoAction = undefined; }, undo ? 8000 : 4400);
}
function snapshot() { return { ids: [...state.selected], name: state.name, budget: state.budget, guidePlan: state.guidePlan }; }
function restore(value) { state.selected = new Set(value.ids); state.name = value.name; state.budget = value.budget; state.guidePlan = value.guidePlan || state.guidePlan; $('preset-name').value = state.name; $('budget').value = state.budget; $('budget-range').value = state.budget; render(); }
function fallbackSprite(node) {
  if (!node.circle) return 'dimension_tech_grade_center';
  const types = (node.effects || []).map(e => e.type || e.label || '').join(' ').toLowerCase();
  if (/gold|골드/.test(types)) return 'ui_bo_gold';
  if (/spd|speed|속도/.test(types)) return 'ui_bo_all_weapon_spd';
  if (/cri|치명/.test(types)) return 'ui_bo_cri_dmg';
  if (/dmg|atk|damage|공격|피해/.test(types)) return 'ui_bo_battle_atk';
  if (/health|hp|체력/.test(types)) return 'ui_bo_battle_hp';
  if (/ether|에테르/.test(types)) return 'ui_bo_ether';
  if (/point|science|과학/.test(types)) return 'ui_bo_science_point';
  return node.expansion ? 'dimension_tech_grade_exp_plus' : 'dimension_tech_grade_normal';
}
function fallbackIcon(node) {
  return assetImage(`assets/tech/${fallbackSprite(node)}.png`, 'node-icon');
}
function nodeName(node) { return !node.circle ? '신의 권능' : node.name || `${node.circle}링 · 기술 ${node.number}`; }
function shortName(node) { return !node.circle ? 'CORE' : node.name || `${node.circle}.${String(node.number).padStart(2, '0')}`; }

function assetImage(source, className) {
  const image = el('img', className); image.src = source; image.alt = ''; image.draggable = false; image.decoding = 'async'; return image;
}

function makeTileArtwork(node) {
  const mapped = state.assets?.nodes?.[node.id];
  if (!mapped?.frame) return null;
  const frame = state.assets.frames?.[mapped.frameKey];
  const art = el('span', 'tile-artwork'); art.setAttribute('aria-hidden', 'true');
  if (frame?.decoration?.src) {
    const decoration = assetImage(frame.decoration.src, 'tile-decoration'), layer = frame.layers?.find(l => l.role === 'Image'), size = layer?.size?.x || 100;
    decoration.style.width = `${size}%`; decoration.style.height = `${size}%`; decoration.style.left = `${(100 - size) / 2}%`; decoration.style.top = `${(100 - size) / 2}%`;
    decoration.style.filter = `url(#native-${mapped.frameKey}-decoration)`; art.append(decoration);
  }
  let activeFrame;
  if (mapped.activeFrame) {
    activeFrame = assetImage(mapped.activeFrame, 'tile-active-frame'); activeFrame.style.filter = `url(#native-${mapped.frameKey}-active)`;
    const size = frame?.layers?.find(l => l.role === 'Active' || l.role === 'Select')?.size?.x || 100;
    activeFrame.style.width = `${size}%`; activeFrame.style.height = `${size}%`; activeFrame.style.left = `${(100 - size) / 2}%`; activeFrame.style.top = `${(100 - size) / 2}%`;
    if (!node.circle) art.append(activeFrame);
  }
  art.append(assetImage(mapped.frame, 'tile-base-frame'));
  if (mapped.icons?.length) {
    const icons = el('span', `tile-icon-layer icons-${mapped.icons.length}`);
    for (const source of mapped.icons) icons.append(assetImage(source, 'tile-game-icon'));
    art.append(icons);
  }
  const shade = el('span', 'tile-inactive-shade'); shade.style.setProperty('--tile-shape', `url("${mapped.hiddenFrame || mapped.frame}")`); art.append(shade);
  if (activeFrame && node.circle) art.append(activeFrame);
  return art;
}

function addGameTintFilter(board) {
  const defsSvg = document.createElementNS(SVG_NS, 'svg'); defsSvg.setAttribute('width', '0'); defsSvg.setAttribute('height', '0'); defsSvg.style.position = 'absolute'; defsSvg.setAttribute('aria-hidden', 'true');
  const defs = document.createElementNS(SVG_NS, 'defs');
  for (const [key, frame] of Object.entries(state.assets?.frames || {})) {
    for (const role of ['active', 'decoration']) {
      if (!frame[role]) continue;
      const [r, g, b, a] = frame[role].color || [1, 1, 1, 1];
      const filter = document.createElementNS(SVG_NS, 'filter'), matrix = document.createElementNS(SVG_NS, 'feColorMatrix');
      filter.id = `native-${key}-${role}`; filter.setAttribute('color-interpolation-filters', 'sRGB');
      matrix.setAttribute('type', 'matrix'); matrix.setAttribute('values', `${r} 0 0 0 0  0 ${g} 0 0 0  0 0 ${b} 0 0  0 0 0 ${a} 0`);
      filter.append(matrix); defs.append(filter);
    }
  }
  defsSvg.append(defs); board.append(defsSvg);
}

function buildBoard() {
  const board = $('tech-board'); board.replaceChildren(); addGameTintFilter(board);
  const lines = document.createElementNS(SVG_NS, 'svg'); lines.classList.add('connection-layer'); lines.setAttribute('viewBox', '0 0 1100 1100'); lines.setAttribute('aria-hidden', 'true');
  const byCoord = new Map(state.nodes.map(n => [`${n.x},${n.y}`, n])); const drawn = new Set();
  for (const node of state.nodes) {
    for (const [direction, dx, dy] of [['left', -1, 0], ['right', 1, 0], ['up', 0, -1], ['down', 0, 1]]) {
      if (!node[direction]) continue;
      const target = byCoord.get(`${node.x + dx},${node.y + dy}`); if (!target) continue;
      const key = [node.id, target.id].sort().join('-'); if (drawn.has(key)) continue; drawn.add(key);
      const line = document.createElementNS(SVG_NS, 'line'); line.classList.add('connection-line');
      line.setAttribute('x1', node.x * 100 + 50); line.setAttribute('y1', node.y * 100 + 50); line.setAttribute('x2', target.x * 100 + 50); line.setAttribute('y2', target.y * 100 + 50);
      line.dataset.from = node.id; line.dataset.to = target.id; lines.append(line);
    }
  }
  board.append(lines);
  for (const node of state.nodes) {
    const button = el('button', 'tech-node'); button.type = 'button'; button.dataset.id = node.id;
    button.style.gridColumn = node.x + 1; button.style.gridRow = node.y + 1;
    const artwork = makeTileArtwork(node);
    if (artwork) { button.classList.add('has-game-assets'); button.append(artwork, el('span', 'node-label', shortName(node))); }
    else { button.classList.add('asset-unmapped'); button.append(fallbackIcon(node), el('span', 'node-label', shortName(node))); }
    const guideNumber = el('span', 'guide-number'); guideNumber.hidden = true; button.append(guideNumber);
    if (!node.circle) button.classList.add('center-node'); if (node.expansion) button.classList.add('expansion');
    button.addEventListener('click', () => { state.detailId = node.id; if (node.circle) toggleNode(node.id); else renderDetail(); });
    button.addEventListener('mouseenter', () => { state.detailId = node.id; renderDetail(); });
    button.addEventListener('focus', () => { state.detailId = node.id; renderDetail(); });
    button.addEventListener('keydown', (event) => {
      const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (!directions[event.key]) return;
      const [dx, dy] = directions[event.key], next = byCoord.get(`${node.x + dx},${node.y + dy}`);
      if (next) { event.preventDefault(); board.querySelector(`[data-id="${next.id}"]`).focus(); }
    });
    board.append(button);
  }
}

function toggleNode(id) {
  if (!state.ready || !state.byId.get(id)?.circle) return;
  if (state.selected.has(id)) state.selected.delete(id); else state.selected.add(id);
  render();
}

function render() {
  if (!state.ready) return;
  state.revision++; state.code = ''; $('copy-code').disabled = true; $('export-code').value = '';
  try { state.validation = validateSelection([...state.selected], state.budget); }
  catch (error) { state.validation = { valid: false, messages: [error.message], unreachableIds: [], expansionBlockedIds: [] }; }
  const invalid = new Set([...(state.validation.unreachableIds || []), ...(state.validation.expansionBlockedIds || [])]);
  for (const button of $('tech-board').querySelectorAll('.tech-node')) {
    const id = Number(button.dataset.id), node = state.byId.get(id), selected = state.selected.has(id);
    button.classList.toggle('selected', selected); button.classList.toggle('issue', invalid.has(id));
    button.classList.toggle('dimmed', state.filter === 'base' && node.expansion || state.filter === 'expansion' && !node.expansion && node.circle > 0);
    button.setAttribute('aria-pressed', String(selected || !node.circle));
    button.setAttribute('aria-label', `${nodeName(node)}, ${!node.circle ? '기본 노드' : selected ? '선택됨' : '미선택'}${node.expansion ? ', 확장 기술' : ''}${invalid.has(id) ? ', 조건 미충족' : ''}`);
  }
  for (const line of $('tech-board').querySelectorAll('.connection-line')) {
    const from = Number(line.dataset.from), to = Number(line.dataset.to);
    line.classList.toggle('connected', (state.selected.has(from) || !state.byId.get(from)?.circle) && (state.selected.has(to) || !state.byId.get(to)?.circle));
  }
  const count = state.selected.size;
  $('selected-count').textContent = count; $('budget-total').textContent = state.budget;
  $('remaining-count').textContent = state.budget - count; $('remaining-count').style.color = count > state.budget ? 'var(--red)' : '';
  $('points-fill').style.width = `${Math.min(100, count / state.budget * 100)}%`; $('points-fill').classList.toggle('over', count > state.budget);
  const good = state.validation.valid && count > 0;
  $('validation-box').classList.toggle('invalid', !state.validation.valid && count > 0);
  $('validation-icon').textContent = good ? '✓' : count ? '!' : '○';
  $('validation-title').textContent = good ? '적용 조건 충족' : count ? '배치 확인이 필요해요' : '새 배치를 시작하세요';
  $('validation-description').textContent = good ? '포인트와 기술 연결 조건을 확인했습니다.' : count ? '선택은 유지됩니다. 아래 조건을 확인하세요.' : '중앙과 연결된 일반 기술부터 선택하세요.';
  const messages = $('validation-messages'); messages.replaceChildren();
  for (const message of state.validation.messages || []) { if (!good && count) messages.append(el('li', '', typeof message === 'string' ? message : message.message || String(message))); }
  messages.hidden = !messages.children.length;
  const rings = $('ring-counts'); rings.replaceChildren();
  for (let circle = 1; circle <= 5; circle++) {
    const active = state.nodes.filter(n => n.circle === circle && state.selected.has(n.id)).length;
    const row = el('div', 'ring-row'), track = el('span', 'ring-line'), fill = el('i'); fill.style.width = `${active / (circle * 8) * 100}%`; track.append(fill);
    const counter = el('span', 'ring-count', `${active}`); counter.append(el('span', '', ` / ${circle * 8}`));
    row.append(el('span', 'ring-symbol', circle), el('span', 'ring-name', `${circle}번째 링`), track, counter); rings.append(row);
  }
  renderDetail(); renderMilestones(); renderGuideNumbers(); refreshOptimizerBaseline(); clearProposal(); clearTimeout(encodeTimer);
  if (good) { $('export-code').placeholder = '프리셋 코드를 생성하고 있습니다…'; $('export-note').textContent = '현재 선택한 배치가 코드에 반영됩니다.'; encodeTimer = setTimeout(() => refreshCode(state.revision), 80); }
  else { $('export-code').placeholder = count ? '적용 조건을 충족하면 코드가 생성됩니다.' : '기술을 선택하면 코드가 생성됩니다.'; $('export-note').textContent = '배치 조건을 확인한 후 사용할 수 있습니다.'; }
  window.dispatchEvent(new CustomEvent('dimension-selection-change', { detail: snapshot() }));
}

async function refreshCode(revision) {
  try {
    const code = await encodeCode([...state.selected], state.name.trim() || window.translateEnglish('새 프리셋'));
    if (state.revision !== revision) return;
    state.code = code; $('export-code').value = code; $('copy-code').disabled = false;
  } catch (error) {
    if (state.revision !== revision) return;
    $('export-code').placeholder = '코드를 생성하지 못했습니다.'; $('export-note').textContent = error.message; $('copy-code').disabled = true;
  }
}

function renderDetail() {
  const node = state.byId.get(state.detailId) || state.byId.get(16001) || state.nodes.find(n => !n.circle); if (!node) return;
  for (const b of $('tech-board').querySelectorAll('.tech-node.focused')) b.classList.remove('focused');
  $('tech-board').querySelector(`[data-id="${node.id}"]`)?.classList.add('focused');
  const selected = state.selected.has(node.id);
  $('detail-ring').textContent = node.circle ? `RING ${node.circle} / ${node.expansion ? '확장' : '일반'}` : '중앙';
  $('detail-state').textContent = !node.circle ? '기본 노드' : selected ? '선택됨' : '미선택';
  const detailArt = makeTileArtwork(node); $('detail-glyph').replaceChildren(); $('detail-glyph').classList.toggle('has-game-assets', Boolean(detailArt)); $('detail-glyph').classList.toggle('selected', selected || !node.circle);
  $('detail-glyph').append(detailArt || fallbackIcon(node));
  $('detail-name').textContent = nodeName(node); $('detail-id').textContent = (!node.circle ? `CENTRAL NODE · ${node.id}` : `TECH ${node.id} · NODE ${String(node.number).padStart(2, '0')}`) + (detailArt ? '' : ' · 원본 이미지 미확인');
  const effects = $('detail-effects'); effects.replaceChildren();
  if (!node.circle) effects.append(el('p', 'effect-description', '환생이 윤회로 업그레이드됩니다.'));
  else for (const effect of node.effects || []) {
    const row = el('div', 'effect-row'), label = el('span', 'effect-label', effect.label || effect.type || `효과 ${effect.typeCode}`);
    if (effect.targetId) label.append(el('small', 'effect-target', effect.targetName || `대상 ID ${effect.targetId}`));
    const value = el('span', 'effect-value', effect.displayValue ?? effect.formattedValue ?? String(effect.value));
    if (!effect.displayValue && !effect.formattedValue) value.append(el('small', '', '저장값'));
    row.append(label, value); effects.append(row);
  }
  if (node.circle && !effects.children.length) effects.append(el('p', 'effect-description', '이 노드의 효과 정보가 없습니다.'));
  $('detail-requirement').textContent = !node.circle ? '중심 노드는 선택 포인트를 사용하지 않습니다.' : node.expansion ? '확장 기술 · 일반 기술을 포함해 24개 이상 활성화한 뒤, 연결된 경로로 선택합니다.' : node.circle === 1 && node.number % 2 === 1 ? '중앙에서 바로 선택할 수 있는 시작 기술입니다.' : '이미 활성화한 기술의 연결 경로가 필요합니다.';
  $('detail-toggle').disabled = !node.circle; $('detail-toggle').textContent = !node.circle ? '기본 노드' : selected ? '선택 해제' : '이 기술 선택';
}

function renderMilestones() {
  if (!state.data) return;
  const points = state.nodes.filter(n => n.expansion && state.selected.has(n.id)).length;
  const milestones = state.data.milestones || [], active = milestones.filter(m => m.level <= points), next = milestones.find(m => m.level > points);
  $('milestone-points').textContent = points; $('milestone-active-count').textContent = active.length;
  $('milestone-progress-fill').style.width = `${Math.min(100, points / Math.max(1, ...milestones.map(m => m.level)) * 100)}%`;
  $('milestone-next').textContent = next ? `다음 ${next.level}점 · ${next.label || next.type} ${next.displayValue || next.value} (${next.level - points}점 남음)` : '현재 데이터의 모든 마일스톤이 활성화됩니다.';
  const recent = $('milestone-recent'); recent.replaceChildren();
  for (const item of active.slice(-3)) { const chip = el('span', 'milestone-chip'); chip.append(el('b', '', `${item.level}P`), document.createTextNode(`${item.label || item.type} ${item.displayValue || item.value}`)); recent.append(chip); }
  const all = $('milestone-all'); all.replaceChildren();
  if (!active.length) all.append(el('p', 'empty-message', '활성 마일스톤이 없습니다. 확장 기술 1개당 1점입니다.'));
  for (const item of active) { const row = el('div', 'milestone-row'); row.append(el('span', '', `${item.level}P`), el('span', '', item.label || item.type), el('span', '', item.displayValue || String(item.value))); all.append(row); }
}

function optimizerOptions() {
  return { mode: optimization.mode, stage: optimization.stage, objective: $('opt-objective').value, budget: Math.max(1, Math.min(100, Math.floor(Number($('opt-budget').value) || 1))), seedIds: optimization.mode === 'main' ? [] : [...state.selected], lockedIds: optimization.mode === 'dive' && $('opt-lock').checked ? [...state.selected] : [] };
}

function guideStepLabel(step) {
  if (!step) return '';
  return step.group === 'base' && step.imageNumber ? `일반 · 이미지 ${step.imageNumber}번` : `외곽 ${step.outerNumber || ''} · ${state.byId.get(step.id)?.name || step.id}`;
}

function mainGuideNote(stage) {
  return stage === 'before'
    ? '이미지의 일반 기술 1–41 순서로 배정합니다. 41포인트를 넘는 예산은 미배정으로 남습니다.'
    : '일반 1–24 → 연결용 이미지 35·40 → 외곽 59개 → 남은 일반 15개. 85포인트에 마일스톤 59점, 100포인트에 배정 완료입니다.';
}

function renderGuideNumbers() {
  const mode = $('map-number-mode').value, steps = state.guidePlan?.orderedSteps || [], byId = new Map(steps.map(step => [step.id, step]));
  document.querySelector('.map-panel').classList.toggle('show-guide', mode !== 'native');
  $('map-guide-note').hidden = mode === 'native';
  $('map-guide-note').textContent = mode === 'photo' ? '이미지의 일반 기술 번호 1–41입니다. 외곽 기술을 포함한 실제 투자 순서와는 다릅니다.' : `${state.guidePlan?.stage === 'after' ? '확장 후' : '확장 전'} 가이드의 실제 투자 순서입니다. 현재 선택과 관계없이 기준 순서를 표시합니다.`;
  for (const button of $('tech-board').querySelectorAll('.tech-node')) {
    const step = byId.get(Number(button.dataset.id)), badge = button.querySelector('.guide-number');
    const number = mode === 'photo' && step?.group === 'base' ? step.imageNumber : mode === 'step' ? step?.step : null;
    badge.hidden = !number; badge.textContent = number || ''; badge.classList.toggle('step-number', mode === 'step');
    if (number) button.title = `${mode === 'photo' ? '이미지 번호' : '투자 순서'} ${number} · ${guideStepLabel(step)}`;
    else button.removeAttribute('title');
  }
}

function renderSequenceGuide(plan) {
  const guide = $('main-sequence-guide'); guide.replaceChildren();
  guide.classList.toggle('before-stage', plan?.stage === 'before');
  if (!plan) { guide.append(el('p', 'control-note', '확장 후 투자 경로를 확인하고 있습니다.')); return; }
  const phases = plan.phases || [];
  phases.forEach((phase, index) => {
    if (index) guide.append(el('i', '', '→'));
    const item = el('div', ''), currentKey = plan.currentPhaseKey || (typeof plan.currentPhase === 'object' ? plan.currentPhase?.key : plan.currentPhase);
    if (currentKey === phase.key && !plan.complete) item.classList.add('active-phase');
    item.append(el('b', '', String(index + 1).padStart(2, '0')), el('span', '', phase.label), el('strong', '', `${phase.count}개`)); guide.append(item);
  });
}

function syncOptimizerMode() {
  const main = optimization.mode === 'main';
  $('main-stage-controls').hidden = !main; $('dive-objective-controls').hidden = main; $('dive-lock-controls').hidden = main;
  $('opt-objective').disabled = main; $('opt-lock').disabled = main;
  $('comparison-grid').hidden = main; $('main-sequence-guide').hidden = !main;
  $('optimizer-result-title').textContent = main ? '투자 계획' : '배치 비교';
  $('run-button-label').textContent = main ? '순서대로 배정하기' : '추천 배치 계산';
  $('opt-mode-note').textContent = main ? '메인은 가이드에 정해진 순서대로 포인트를 배정합니다.' : '일반·확장 기술 효과와 마일스톤을 함께 반영합니다.';
  $('optimizer-method-note').textContent = main ? '메인 배치는 고정 투자 순서를 따릅니다. 현재 프리셋의 선택 기술이나 효과 목표는 배정에 영향을 주지 않습니다.' : '선택한 효과의 비교 지표를 높이는 추천입니다. 전체 DPS나 성장 속도를 계산하지 않습니다.';
  $('opt-empty-title').textContent = main ? '포인트에 맞춰 다음 단계를 준비하세요.' : '목표에 맞는 연결을 찾아보세요.';
  $('opt-empty-description').textContent = main ? '차원 기술 확장 상태와 예산을 정하면 투자 순서와 남는 포인트를 보여드립니다.' : '조건을 정하고 계산하면 추천 배치와 마일스톤 변화를 함께 보여드립니다.';
  $('opt-model-note').textContent = main ? optimization.stage === 'before' ? '확장 전에는 일반 기술 41개까지만 배정하고 남은 포인트는 미배정으로 둡니다.' : '확장 후에는 일반 1–24 → 연결용 이미지 35·40 → 외곽 59개 → 남은 일반 15개 순서입니다. 85포인트에 마일스톤 59점, 100포인트에 배정을 완료합니다.' : '추천은 탐색 결과이며 전역 최적을 보장하지 않습니다. 마일스톤은 선택한 확장 기술 수로 계산합니다.';
  if (main && state.ready) {
    try { const plan = getMainBuildPlan(state.data, { stage: optimization.stage, budget: 100 }); renderSequenceGuide(plan); $('main-stage-note').textContent = mainGuideNote(optimization.stage); }
    catch (error) { renderSequenceGuide(null); $('main-stage-note').textContent = error.message; }
  }
}

function renderProposalGrid(result) {
  const chosen = new Set(result.ids), grid = $('proposal-grid'), mode = $('proposal-number-mode').value, steps = new Map((result.orderedSteps || []).map(step => [step.id, step]));
  grid.replaceChildren();
  for (const node of [...state.nodes].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const step = steps.get(node.id), number = result.isMainPlan ? mode === 'photo' && step?.group === 'base' ? step.imageNumber : mode === 'step' ? step?.step : null : null;
    const dot = el('span', `proposal-node${chosen.has(node.id) ? ' selected' : ''}${!node.circle ? ' center' : ''}${number ? ' numbered' : ''}${result.nextStep?.id === node.id ? ' upcoming' : ''}`, !node.circle ? '✦' : number || '');
    dot.title = `${nodeName(node)} · ${chosen.has(node.id) ? '선택' : !node.circle ? '중앙' : '미선택'}${step ? ` · 투자 ${step.step}번째 · ${guideStepLabel(step)}` : ''}`; grid.append(dot);
  }
}

function renderMainPlanDetails(plan, options) {
  $('main-plan-progress').hidden = false; $('proposal-number-control').hidden = false; $('investment-details').hidden = false;
  $('main-current-phase').textContent = plan.complete || !plan.nextStep ? '가이드 완료' : typeof plan.currentPhase === 'object' ? plan.currentPhase?.label || '투자 진행 중' : plan.currentPhase || '투자 진행 중';
  $('main-allocated').textContent = `${plan.allocatedPoints} / ${options.budget}`; $('main-unallocated').textContent = plan.remainingPoints;
  $('main-next-step').textContent = plan.nextStep ? `다음 투자 ${plan.nextStep.step}번째 · ${guideStepLabel(plan.nextStep)}` : options.stage === 'before' ? `일반 기술 41개 배정 완료. 남은 ${plan.remainingPoints}포인트는 미배정으로 유지합니다.` : '가이드의 모든 기술을 배정했습니다.';
  $('opt-improvement').textContent = `${options.stage === 'before' ? '확장 전' : '확장 후'} · 가이드 순서대로 ${plan.allocatedPoints}개 배정`;
  $('opt-improvement').classList.remove('lower'); renderSequenceGuide(plan);
  const list = $('investment-list'); list.replaceChildren(); $('investment-total').textContent = `${plan.orderedSteps.length}단계`;
  const ids = new Set(plan.ids);
  for (const step of plan.orderedSteps) {
    const invested = ids.has(step.id), next = step.id === plan.nextStep?.id, row = el('div', `investment-row${invested ? ' invested' : ''}${next ? ' next' : ''}`);
    row.append(el('span', 'investment-step', String(step.step).padStart(2, '0')), el('span', 'investment-number', step.group === 'base' ? `이미지 ${step.imageNumber}` : `외곽 ${step.outerNumber || ''}`), el('span', 'investment-name', state.byId.get(step.id)?.name || `기술 ${step.id}`), el('span', 'investment-state', invested ? '배정' : next ? '다음' : '대기')); list.append(row);
  }
}

function formatScore(value, logarithm) {
  if (!Number.isFinite(value)) return Number.isFinite(logarithm) ? `10^${(logarithm / Math.LN10).toFixed(1)}` : '—';
  if (Math.abs(value) >= 1e6) return value.toExponential(2).replace('e+', 'e');
  return new Intl.NumberFormat('ko-KR', { maximumFractionDigits: value < 100 ? 2 : 0 }).format(value);
}

function refreshOptimizerBaseline() {
  if (!state.ready) return;
  try {
    const evaluation = evaluateSelection(state.data, [...state.selected], optimizerOptions());
    $('opt-baseline').textContent = formatScore(evaluation.score, evaluation.logScore);
    $('opt-baseline-count').textContent = `${state.selected.size}포인트 사용 · 마일스톤 ${evaluation.milestonePoints}점`;
  } catch { $('opt-baseline').textContent = '—'; }
}

function clearProposal() {
  optimization.revision++; optimization.result = null; $('opt-result-empty').hidden = false; $('opt-result-content').hidden = true;
  $('opt-score').textContent = '—'; $('opt-proposal-count').textContent = '계산 후 표시됩니다';
}

async function runOptimization() {
  if (!state.ready || optimization.busy) return;
  const options = optimizerOptions(), revision = optimization.revision; $('opt-budget').value = options.budget;
  if (options.lockedIds.length > options.budget) { $('optimizer-status').textContent = '유지할 기술 수가 포인트 예산보다 많습니다.'; return; }
  optimization.busy = true; $('run-optimizer').disabled = true; $('optimizer-status').textContent = options.mode === 'main' ? '가이드 순서대로 포인트를 배정하고 있습니다…' : '연결 경로와 마일스톤을 비교하고 있습니다…';
  document.querySelector('.optimizer-result-body').classList.add('running');
  await new Promise(resolve => setTimeout(resolve, 40));
  try {
    let result;
    if (options.mode === 'main') {
      const plan = await getMainBuildPlan(state.data, { stage: options.stage, budget: options.budget });
      result = { ...plan, stage: options.stage, isMainPlan: true, evaluation: evaluateSelection(state.data, plan.ids, { mode: 'main', objective: options.objective }), valid: validateSelection(plan.ids, options.budget).valid };
    } else result = await optimizeSelection(state.data, options);
    if (revision !== optimization.revision) { $('optimizer-status').textContent = '조건이 변경되었습니다. 다시 계산해 주세요.'; return; }
    optimization.result = { ...result, options };
    const evaluation = result.evaluation, baseline = evaluateSelection(state.data, [...state.selected], options);
    $('opt-baseline').textContent = formatScore(baseline.score, baseline.logScore); $('opt-score').textContent = formatScore(evaluation.score, evaluation.logScore);
    $('opt-baseline-count').textContent = `${state.selected.size}포인트 사용 · 마일스톤 ${baseline.milestonePoints}점`;
    $('opt-proposal-count').textContent = `${result.ids.length}포인트 사용 / 예산 ${options.budget}`;
    $('opt-result-empty').hidden = true; $('opt-result-content').hidden = false;
    const logRatio = evaluation.logScore - baseline.logScore, ratio = Math.exp(logRatio);
    let ratioLabel;
    if (Math.abs(logRatio) < 1e-9) ratioLabel = '현재 배치와 같은 지표';
    else if (!Number.isFinite(ratio) || ratio === 0) ratioLabel = `현재 지표의 10^${(logRatio / Math.LN10).toFixed(2)}배`;
    else ratioLabel = `현재 지표의 ${ratio < .01 || ratio >= 10000 ? ratio.toExponential(2).replace('e+', 'e') : ratio.toLocaleString('ko-KR', { maximumFractionDigits: 4 })}배`;
    $('opt-improvement').textContent = ratioLabel;
    $('opt-improvement').classList.toggle('lower', logRatio < -1e-9);
    const validation = validateSelection(result.ids, options.budget), valid = result.valid && validation.valid && result.ids.length > 0;
    $('opt-result-valid').textContent = valid ? '✓ 적용 조건 충족' : '적용 조건 확인 필요'; $('apply-proposal').disabled = !valid;
    $('opt-count').textContent = result.ids.length; $('opt-milestone').textContent = `${evaluation.milestonePoints}점`; $('opt-milestone-count').textContent = evaluation.activeMilestones?.length || 0;
    const next = evaluation.nextMilestone; $('opt-next-milestone').textContent = next ? `다음 ${next.level}점: ${next.label || next.type} ${next.displayValue || next.value}` : '모든 마일스톤 도달';
    renderProposalGrid(result);
    if (result.isMainPlan) renderMainPlanDetails(result, options);
    else { $('main-plan-progress').hidden = true; $('proposal-number-control').hidden = true; $('investment-details').hidden = true; }
    const changes = evaluation.milestonePoints - baseline.milestonePoints;
    const budgetNote = state.selected.size !== result.ids.length ? `현재 ${state.selected.size}포인트 / 추천 ${result.ids.length}포인트를 사용한 서로 다른 배치 비교입니다. ` : '';
    $('opt-bonus-changes').textContent = `${budgetNote}마일스톤 ${baseline.milestonePoints} → ${evaluation.milestonePoints}점${changes ? ` (${changes > 0 ? '+' : ''}${changes})` : ' (유지)'}. ${options.mode === 'main' ? '메인 모드에서는 확장 기술의 직접 효과를 제외하고 마일스톤 보너스를 반영했습니다.' : '차원 다이브에서는 기술 효과와 마일스톤 보너스를 함께 반영했습니다.'}`;
    if (result.isMainPlan) {
      $('opt-bonus-changes').textContent = options.stage === 'before' ? '이미지의 일반 기술 1번부터 41번까지 순서대로 배정합니다. 41개를 모두 선택한 뒤 남는 포인트는 사용하지 않습니다.' : '일반 1–24 → 연결용 이미지 35·40(실제 투자 25·26번째) → 외곽 59개 → 남은 일반 15개 순서입니다. 85포인트부터 마일스톤 59점에 도달합니다.';
      $('optimizer-status').textContent = `${result.allocatedPoints}포인트 배정 · ${result.remainingPoints}포인트 미배정`;
    } else $('optimizer-status').textContent = `${result.ids.length}개 기술의 추천 배치를 계산했습니다.`;
    $('opt-model-note').textContent = result.isMainPlan ? mainGuideNote(options.stage) : result.modelNote || evaluation.modelNote || '선택한 효과만 비교하는 탐색 결과입니다. 전체 DPS나 성장 속도, 전역 최적을 보장하지 않습니다.';
  } catch (error) { $('optimizer-status').textContent = error.message || '추천 배치를 계산하지 못했습니다. 조건을 확인해 주세요.'; clearProposal(); }
  finally { optimization.busy = false; $('run-optimizer').disabled = false; document.querySelector('.optimizer-result-body').classList.remove('running'); }
}

function readSaved() { try { const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); saved = Array.isArray(value) ? value.filter(p => Array.isArray(p.ids) && typeof p.name === 'string').slice(0, 30) : []; } catch { saved = []; } renderSaved(); }
function persistSaved() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(saved)); return true; } catch { notify('브라우저 저장 공간에 접근할 수 없습니다. 코드를 복사해 보관해 주세요.'); return false; } }
function renderSaved() {
  const list = $('saved-presets'); list.replaceChildren(); $('saved-count').textContent = saved.length;
  if (!saved.length) { list.append(el('p', 'empty-message', '완성한 배치를 저장해 두세요.')); return; }
  saved.forEach((preset, index) => {
    const row = el('div', 'saved-row'), load = el('button', 'saved-load'), remove = el('button', 'saved-delete', '×');
    load.append(el('span', '', preset.name || '이름 없는 프리셋'), el('small', '', `${preset.ids.length} TECH · ${preset.budget || 100} POINTS`));
    if (preset.name) load.setAttribute("translate", "no");
    load.addEventListener('click', () => { const before = snapshot(); restore({ ids: preset.ids.filter(id => state.byId.get(id)?.circle), name: preset.name, budget: Math.max(1, Math.min(100, Number(preset.budget) || 100)), guidePlan: preset.guidePlan }); notify('저장한 프리셋을 불러왔습니다.', () => restore(before)); });
    remove.setAttribute('aria-label', `${preset.name} 저장 프리셋 삭제`);
    remove.addEventListener('click', () => { const previous = [...saved]; saved.splice(index, 1); if (!persistSaved()) { saved = previous; return; } renderSaved(); notify('저장한 프리셋을 삭제했습니다.', () => { const beforeUndo = [...saved]; saved = previous; if (!persistSaved()) { saved = beforeUndo; return; } renderSaved(); }); });
    row.append(load, remove); list.append(row);
  });
}

async function importText(text, nameOverride) {
  const parsed = await decodeCode(text);
  if (!parsed.ids?.length) throw new Error('선택된 기술이 없는 코드입니다. 기술이 포함된 프리셋을 입력해 주세요.');
  const before = snapshot();
  const extractedName = text.match(/:\s*([^\r\n]*?)\s*\(\s*\*DT\*/)?.[1]?.trim();
  state.selected = new Set(parsed.ids); state.name = nameOverride || parsed.name || extractedName || '가져온 프리셋'; $('preset-name').value = state.name;
  state.detailId = parsed.ids[0] || 16001; render(); return before;
}

function setTab(tab) {
  const preset = tab === 'preset'; $('tab-preset').classList.toggle('active', preset); $('tab-optimize').classList.toggle('active', !preset);
  $('tab-preset').setAttribute('aria-selected', preset); $('tab-optimize').setAttribute('aria-selected', !preset);
  $('preset-view').hidden = !preset; $('optimize-view').hidden = preset;
  window.dispatchEvent(new CustomEvent('dimension-tab-change', { detail: { tab } }));
}

function bindEvents() {
  $('tab-preset').addEventListener('click', () => setTab('preset')); $('tab-optimize').addEventListener('click', () => setTab('optimize'));
  document.querySelector('.main-nav').addEventListener('keydown', event => { if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return; event.preventDefault(); const toPreset = event.key === 'Home' || event.key !== 'End' && document.activeElement === $('tab-optimize'); setTab(toPreset ? 'preset' : 'optimize'); $(toPreset ? 'tab-preset' : 'tab-optimize').focus(); });
  document.querySelectorAll('[data-mode]').forEach(button => button.addEventListener('click', () => { optimization.mode = button.dataset.mode; document.querySelectorAll('[data-mode]').forEach(b => { b.classList.toggle('active', b === button); b.setAttribute('aria-pressed', b === button); }); syncOptimizerMode(); refreshOptimizerBaseline(); clearProposal(); }));
  document.querySelectorAll('[data-stage]').forEach(button => button.addEventListener('click', () => { optimization.stage = button.dataset.stage; document.querySelectorAll('[data-stage]').forEach(b => { b.classList.toggle('active', b === button); b.setAttribute('aria-pressed', b === button); }); syncOptimizerMode(); clearProposal(); }));
  $('map-number-mode').addEventListener('change', renderGuideNumbers);
  $('proposal-number-mode').addEventListener('change', () => { if (optimization.result) renderProposalGrid(optimization.result); });
  for (const id of ['opt-objective', 'opt-budget', 'opt-lock']) $(id).addEventListener('change', () => { refreshOptimizerBaseline(); clearProposal(); });
  $('opt-budget').addEventListener('input', () => { refreshOptimizerBaseline(); clearProposal(); });
  $('run-optimizer').addEventListener('click', runOptimization);
  $('apply-proposal').addEventListener('click', () => { const result = optimization.result; if (!result) return; const names = { damage: '피해량', gold: '골드', energy: '차원 에너지' }; const name = result.isMainPlan ? `메인 · 확장 ${result.options.stage === 'before' ? '전' : '후'} · ${result.allocatedPoints}P` : `다이브 · ${names[result.options.objective]} 추천`; if (result.isMainPlan) $('map-number-mode').value = 'photo'; window.dimensionStudio.setSelection(result.ids, { budget: result.options.budget, name: window.translateEnglish(name), guidePlan: result.isMainPlan ? { stage: result.options.stage, orderedSteps: result.orderedSteps } : undefined }); });
  $('preset-name').addEventListener('input', event => { state.name = event.target.value; render(); });
  const setBudget = value => { state.budget = Math.max(1, Math.min(100, Math.floor(Number(value) || 1))); $('budget').value = state.budget; $('budget-range').value = state.budget; render(); };
  $('budget').addEventListener('input', event => { const value = Number(event.target.value); if (event.target.value !== '' && Number.isInteger(value) && value >= 1 && value <= 100) setBudget(value); });
  $('budget').addEventListener('change', event => setBudget(event.target.value)); $('budget-range').addEventListener('input', event => setBudget(event.target.value));
  $('budget-minus').addEventListener('click', () => setBudget(state.budget - 1)); $('budget-plus').addEventListener('click', () => setBudget(state.budget + 1));
  $('detail-toggle').addEventListener('click', () => toggleNode(state.detailId));
  document.querySelectorAll('[data-filter]').forEach(button => button.addEventListener('click', () => { state.filter = button.dataset.filter; document.querySelectorAll('[data-filter]').forEach(b => { b.classList.toggle('active', b === button); b.setAttribute('aria-pressed', String(b === button)); }); render(); }));
  $('reset-grid').addEventListener('click', () => { if (!state.ready) return; const before = snapshot(); state.selected.clear(); state.name = window.translateEnglish('새 프리셋'); $('preset-name').value = state.name; render(); notify('선택을 초기화했습니다.', () => restore(before)); });
  $('load-sample').addEventListener('click', async () => { try { const before = await importText(SAMPLE, window.translateEnglish('메인 · 예시')); notify('100개 기술이 선택된 예시를 불러왔습니다.', () => restore(before)); } catch (error) { notify(error.message); } });
  $('save-preset').addEventListener('click', () => { if (!state.ready || !state.selected.size) { notify('먼저 저장할 기술을 선택해 주세요.'); return; } const previous = [...saved], item = { ...snapshot(), name: state.name.trim() || window.translateEnglish('새 프리셋'), savedAt: Date.now() }; saved.unshift(item); saved = saved.slice(0, 30); if (!persistSaved()) { saved = previous; return; } notify('현재 배치를 이 브라우저에 저장했습니다.'); renderSaved(); });
  $('copy-code').addEventListener('click', async () => { if (!state.code) return; try { await navigator.clipboard.writeText(state.code); notify('프리셋 코드를 복사했습니다. 게임에서 붙여 넣으세요.'); } catch { $('export-code').focus(); $('export-code').select(); try { if (!document.execCommand('copy')) throw new Error(); notify('프리셋 코드를 복사했습니다.'); } catch { notify('선택된 코드를 직접 복사해 주세요.'); } } });
  $('import-open').addEventListener('click', () => { $('import-error').hidden = true; $('import-dialog').showModal(); $('import-code').focus(); });
  $('import-close').addEventListener('click', () => $('import-dialog').close());
  $('import-dialog').addEventListener('click', event => { if (event.target === $('import-dialog')) { const r = event.target.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) event.target.close(); } });
  $('import-example').addEventListener('click', () => { $('import-code').value = SAMPLE; $('import-error').hidden = true; });
  $('import-form').addEventListener('submit', async event => { event.preventDefault(); if (!state.ready) return; $('import-submit').disabled = true; $('import-error').hidden = true; try { const before = await importText($('import-code').value); $('import-dialog').close(); setTab('preset'); notify(`${state.selected.size}개 기술을 가져왔습니다.`, () => restore(before)); } catch (error) { $('import-error').textContent = error.message || '코드를 읽지 못했습니다. 전체 코드를 다시 확인해 주세요.'; $('import-error').hidden = false; } finally { $('import-submit').disabled = false; } });
  $('toast-undo').addEventListener('click', () => { const action = undoAction; $('toast').hidden = true; clearTimeout(toastTimer); undoAction = undefined; action?.(); });
}

async function start() {
  bindEvents(); readSaved();
  try {
    const [data, assets] = await Promise.all([loadData(), fetch(new URL('./tech-assets.json', import.meta.url)).then(response => { if (!response.ok) throw new Error('Asset manifest unavailable'); return response.json(); }).catch(() => null)]);
    state.data = data; state.assets = assets; state.nodes = data.nodes; state.byId = new Map(state.nodes.map(n => [n.id, n])); state.ready = true;
    try { const plan = getMainBuildPlan(data, { stage: 'before', budget: 100 }); state.guidePlan = { stage: 'before', orderedSteps: plan.orderedSteps }; } catch { state.guidePlan = null; }
    buildBoard(); syncOptimizerMode();
    await importText(SAMPLE, window.translateEnglish('메인 · 예시'));
    window.dimensionStudio = {
      getData: () => data, getState: () => ({ ...snapshot(), validation: state.validation }),
      setSelection: (ids, options = {}) => { const before = snapshot(); restore({ ids, name: options.name || state.name, budget: options.budget || state.budget, guidePlan: options.guidePlan }); if (options.showPreset !== false) setTab('preset'); if (options.notify !== false) notify('계산한 배치를 프리셋에 적용했습니다.', () => restore(before)); },
      setTab, notify, sample: SAMPLE,
    };
    window.dispatchEvent(new CustomEvent('dimension-studio-ready', { detail: window.dimensionStudio }));
  } catch (error) { $('tech-board').replaceChildren(el('div', 'board-loading error', `데이터를 불러오지 못했습니다. ${error.message}`)); $('validation-title').textContent = '데이터 연결 확인'; $('validation-description').textContent = '페이지를 새로고침해 다시 시도해 주세요.'; $('validation-box').classList.add('invalid'); }
}
start();
