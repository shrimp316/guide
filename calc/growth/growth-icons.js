import { ITEM_ICONS, CONTENT_ICONS } from './growth-icon-map.js';

// IDs are namespaced: equal numeric IDs in different master sheets are not
// interchangeable. A content icon is explicitly distinguished from an item icon.
export function getGrowthIcon({ id = '', contentId = '', name = '' } = {}) {
  let key = String(id);
  if (key.startsWith('existing:')) key = key.slice(9).replace(/:\d+$/, '');
  let icon = ITEM_ICONS[key];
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
  return { src: null, label: `${name || '스펙업'} · 연결된 이미지 없음`, kind: 'fallback', fallback: Array.from(name || '강')[0] };
}
