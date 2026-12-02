import { ITEM_ICONS, CONTENT_ICONS } from './growth-icon-map.js';
import { RELATED_CONTENT_ICONS, OBJECTIVE_STAT, statIcon } from './growth-related-icons.js';

// IDs are namespaced: equal numeric IDs in different master sheets are not
// interchangeable. A content icon is explicitly distinguished from an item icon.
export function getGrowthIcon({ id = '', contentId = '', name = '', objective = '', iconStatTypes = [] } = {}) {
  let key = String(id);
  if (key.startsWith('existing:')) key = key.slice(9).replace(/:\d+$/, '');
  let icon = ITEM_ICONS[key];
  // Supplemental adapters reference the same Weapon/Artifact/Gear master rows.
  const weapon = /^supp:(?:weapon|soul):(\d+)(?::.*)?$/.exec(key);
  const equip = /^supp:equip:(\d+)$/.exec(key);
  if (!icon && weapon) icon = ITEM_ICONS[`epic-weapon:${weapon[1]}`];
  if (!icon && equip) icon = ITEM_ICONS[`merge:${equip[1]}`] || ITEM_ICONS[`common:${equip[1]}`];
  const effectIcon = iconStatTypes.map(statIcon).find(Boolean);
  if (!icon && effectIcon) return { ...effectIcon, fallback: Array.from(name || effectIcon.label)[0] };
  if (!icon) {
    let content = contentId;
    if (key.startsWith('library-fill:')) content = 'library';
    else if (key.startsWith('forbidden:')) content = 'forbidden';
    else if (key === 'archive:codex') content = 'codex';
    else if (/^cosmic-library:\d+$/.test(key)) content = Number(key.split(':')[1]) > 300 ? 'research-stone' : 'research-crystal';
    else if (key.startsWith('eternity:')) content = 'eternity';
    icon = CONTENT_ICONS[content];
  }
  if (icon) return { src: `./assets/icons/${icon[0]}.png`, label: icon[1], kind: icon[2], fallback: Array.from(name || icon[1])[0] || '강' };
  const related = RELATED_CONTENT_ICONS[contentId] || statIcon(OBJECTIVE_STAT[objective] ?? (/^stat:\d+$/.test(objective) ? Number(objective.slice(5)) : null));
  if (related) return { ...related, fallback: Array.from(name || related.label)[0] };
  return { src: null, label: `${name || '스펙업'} · 연결된 이미지 없음`, kind: 'fallback', fallback: Array.from(name || '강')[0] };
}
