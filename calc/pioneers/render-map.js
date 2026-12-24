export const terrainAssets = {
  grass: ['pioneers_grass_a', 'pioneers_grass_b'],
  ore: 'pioneers_ore', forest: ['pioneers_forest_1', 'pioneers_forest_2', 'pioneers_forest_3'],
  magic: 'pioneers_magic_land',
};
export const oreAssets = {
  '-1': { name: '마나석', icon: 'ui_mana_stone' },
  92001: { name: '골드', icon: 'ui_gold' },
  92002: { name: '파워', icon: 'ui_power' },
  92003: { name: '소울', icon: 'ui_soul' },
  92004: { name: '과학', icon: 'ui_science_point' },
  92005: { name: '마나', icon: 'ui_mana' },
};
const escape = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const assetNames = [...new Set([...Object.values(terrainAssets).flat(), ...Object.values(oreAssets).map(o => o.icon)])];
const dataUrls = Object.fromEntries(assetNames.map(name => [name, new URL('./assets/' + name + '.png', import.meta.url).href]));

export const tileSize = 56, mapPadding = 27;
export function renderMap(map, name) {
  const u = tileSize, pad = mapPadding, side = map.Size * u + pad, prefix = `d${map.Difficulty}-`;
  const use = (name, x, y, size=u) => `<use href="#${prefix}${name}" x="${x}" y="${y}" width="${size}" height="${size}"/>`;
  const defs = assetNames.map(n => `<symbol id="${prefix}${n}" viewBox="0 0 100 100"><image width="100" height="100" href="${dataUrls[n]}"/></symbol>`).join('');
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" role="group" aria-label="${name} 개척단 맵"><defs>${defs}</defs><style>text{font-family:system-ui,sans-serif}.axis{fill:#b3bdb3;font-size:12px}.tile:hover .outline,.tile:focus .outline{stroke:#fff;stroke-width:3}.labels{display:none}.show-coordinates .labels{display:block}.plain .game-art{display:none}.plain .plain-label{display:block}.plain-label{display:none}.show-fog .hidden-tile .fog{opacity:.88}.fog{opacity:0;pointer-events:none}</style><rect width="${side}" height="${side}" fill="#1e3028"/>`;
  for (let i=0;i<map.Size;i++) svg += `<text class="axis" x="${pad+i*u+u/2}" y="18" text-anchor="middle">${i+1}</text><text class="axis" x="13" y="${pad+i*u+u/2+4}" text-anchor="middle">${map.Size-i}</text>`;
  for (const t of map.Tiles) {
    const x=pad+t.X*u,y=pad+t.Y*u,isStart=t.Cell===map.StartCell;
    const type=t.Terrain===1 ? `${oreAssets[t.OreId]?.name ?? t.OreId} 광맥` : t.Terrain===2 ? `숲 ${t.ForestType+1}` : t.Terrain===3 ? '마법 지형' : '초원';
    const title=`(${t.X+1}, ${map.Size-t.Y}) · ${type}${isStart?' · 시작 위치':''} · ${t.Revealed?'최초 공개':'최초 미공개'}`;
    const ground=terrainAssets.grass[(t.X+t.Y)%2];
    const top=t.Terrain===1 ? terrainAssets.ore : t.Terrain===2 ? terrainAssets.forest[Math.min(t.ForestType,2)] : t.Terrain===3 ? terrainAssets.magic : null;
    svg += `<g class="tile${t.Revealed?'':' hidden-tile'}" tabindex="0" role="button" aria-label="${escape(title)}" data-cell="${t.Cell}" data-detail="${escape(title)}"><title>${escape(title)}</title><rect x="${x}" y="${y}" width="${u}" height="${u}" fill="${['#668151','#c8a859','#315739','#8062a4'][t.Terrain]}"/><g class="game-art">${use(ground,x,y)}${top?use(top,x,y):''}`;
    if (t.Terrain===1 && oreAssets[t.OreId]) svg += `<rect x="${x+30}" y="${y+2}" width="24" height="24" rx="7" fill="#13221de8"/>${use(oreAssets[t.OreId].icon,x+32,y+4,20)}`;
    svg += `</g><text class="plain-label" x="${x+u/2}" y="${y+31}" text-anchor="middle" fill="white" font-size="12">${escape(type)}</text><rect class="outline" x="${x+1}" y="${y+1}" width="${u-2}" height="${u-2}" fill="none" stroke="${isStart?'#ffe280':t.Revealed?'#b0d79e':'#14291f'}" stroke-width="${isStart?3:t.Revealed?1.5:.6}"/>`;
    if(isStart) svg += `<rect x="${x+4}" y="${y+37}" width="48" height="16" rx="5" fill="#f4d36c"/><text x="${x+28}" y="${y+49}" text-anchor="middle" fill="#273321" font-size="11" font-weight="bold">시작</text>`;
    svg += `<rect class="fog" x="${x}" y="${y}" width="${u}" height="${u}" fill="#1e3028"/><g class="labels"><rect x="${x+2}" y="${y+u-17}" width="36" height="15" rx="3" fill="#14291fd9"/><text x="${x+5}" y="${y+u-5}" font-size="10" fill="white">${t.X+1},${map.Size-t.Y}</text></g></g>`;
  }
  return svg+'</svg>';
}

