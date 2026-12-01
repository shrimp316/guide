export const SITE_TITLE = '벽돌주식회사 통합사이트';
export const SITE_DESCRIPTION = '벽돌주식회사 게임 가이드와 계산기';

export const IFRAME_PAGES = {
  __proto__: null,
  'calc-growth': { src:'calc/growth/index.html', title:'성장 효율 계산기 (임시)' },
  'calc-pioneers': { src:'calc/pioneers/index.html', title:'개척자 지도' },
  'calc-ascension': { src:'calc/ascension.html', title:'득도·승천 계산기' },
  'calc-forge': { src:'calc/forge.html', title:'제련 계산기' },
  'calc-beast-cal': { src:'calc/beast-cal/beast-cal.html', title:'신수 계산기' },
  'calc-dimension-ev': { src:'calc/dimension-ev.html', title:'차원탐사 기댓값' },
  'calc-dimension-tech': { src:'calc/dimension-tech/index.html', title:'차원 기술 계산기' },
  'calc-new-world': { src:'calc/new-world/index.html', title:'신세계 계산기' },
  'tool-path': { src:'tool/path.html', title:'진리의 길' },
  'tool-tree': { src:'tool/tree/tree.html', title:'진리의 나무' },
};

export function shareTitle(name) {
  const title = typeof name === 'string' ? name.trim() : '';
  return title ? `${title} | ${SITE_TITLE}` : SITE_TITLE;
}

export function updateShareTitle(name) {
  const title = shareTitle(name);
  document.title = title;
  document.querySelector('meta[property="og:title"]')?.setAttribute('content', title);
  document.querySelector('meta[name="twitter:title"]')?.setAttribute('content', title);
}
