import { getGrowthIcon } from './growth-icons.js';
import { routePresentation } from './route-display.js';

// Presentation only: retain every prerequisite and repeated later investment in
// the exact order already calculated by the sequential recommendation engine.
export function routeTiles(route = []) {
  const tiles = [];
  route.forEach((step, routeIndex) => {
    const actions = step.actions?.length ? step.actions : [step];
    actions.forEach(action => tiles.push({
      ...action, number: tiles.length + 1, routeIndex,
      detailId: `growth-route-detail-${routeIndex}`,
      phase: action.id === step.id ? '목표 강화' : '선행 준비',
      bundle: step.order ?? routeIndex + 1,
    }));
  });
  return tiles;
}

// These are independent comparisons, not purchases simulated in sequence.
// Never give an unknown/unranked candidate an ordinal or connect its tiles.
export function rankingTileGroups(rows = []) {
  const groups = new Map();
  rows.forEach((row, index) => {
    if (row.scoreLog === null || row.scoreLog === undefined || row.group === 'unranked' || !row.group) return;
    if (!groups.has(row.group)) groups.set(row.group, []);
    const tiles = groups.get(row.group);
    tiles.push({ ...row, number: tiles.length + 1, detailId: `spec-result-detail-${index}`, phase: '효율 순위' });
  });
  return groups;
}

const node = (tag, text = '', className = '') => Object.assign(document.createElement(tag), { textContent: text, className });

export function focusRoadmapDetail(tile, root = document) {
  const card = root.getElementById(tile.detailId);
  if (!card) return;
  root.querySelectorAll('.ugr-detail-selected').forEach(item => item.classList.remove('ugr-detail-selected'));
  card.classList.add('ugr-detail-selected');
  card.querySelectorAll(':scope > details').forEach(detail => { detail.open = true; });
  card.tabIndex = -1;
  card.focus({ preventScroll: true });
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  card.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
}

export function renderRoadmap(target, tiles, { mode = 'route', onSelect = focusRoadmapDetail } = {}) {
  target.replaceChildren();
  if (!tiles.length) return;
  const grid = node('ol', '', `ugr-grid ugr-grid-${mode}`);
  grid.setAttribute('aria-label', mode === 'route' ? '계산된 스펙업 진행 순서' : '같은 비교군의 효율 순위');
  for (const tile of tiles) {
    const presentation = routePresentation(tile);
    const item = node('li', '', 'ugr-item');
    const button = node('button', '', 'ugr-tile'); button.type = 'button';
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-controls', tile.detailId);
    button.setAttribute('aria-label', `${tile.number}${mode === 'route' ? '번째' : '위'}, ${tile.name}, ${presentation.change}, ${tile.phase}. 비용과 효과 상세 보기`);
    const top = node('span', '', 'ugr-tile-top');
    top.append(node('span', mode === 'route' ? String(tile.number).padStart(2, '0') : `${tile.number}위`, 'ugr-number'));
    top.append(node('span', mode === 'route' && tile.number === 1 ? '다음 할 일' : tile.phase, 'ugr-phase'));
    const icon = getGrowthIcon(tile);
    const frame = node('span', '', 'ugr-icon-frame');
    const fallback = node('span', icon.fallback || tile.family || tile.name, 'ugr-icon-fallback');
    fallback.hidden = Boolean(icon.src);
    if (icon.src) {
      const image = document.createElement('img');
      image.src = icon.src; image.alt = ''; image.width = 96; image.height = 96;
      image.loading = 'lazy'; image.decoding = 'async';
      image.addEventListener('error', () => { image.remove(); fallback.hidden = false; }, { once: true });
      frame.append(image);
    }
    frame.append(fallback, node('span', presentation.target, 'ugr-target'));
    const name = node('span', tile.name, 'ugr-name'); name.title = tile.name;
    button.append(top, frame, name, node('span', presentation.change, 'ugr-change'));
    if (icon.kind !== 'item') button.append(node('span', icon.label || '텍스트 표시', 'ugr-icon-caption'));
    button.addEventListener('click', () => {
      grid.querySelectorAll('.ugr-tile[aria-pressed="true"]').forEach(other => other.setAttribute('aria-pressed', 'false'));
      button.setAttribute('aria-pressed', 'true'); onSelect(tile);
    });
    item.append(button); grid.append(item);
  }
  target.append(grid);
}
