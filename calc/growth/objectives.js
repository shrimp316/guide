// MasterEpic labels/types verify weapon enhancement=70, crit damage=51,
// supercrit damage=53. The combined objective is the user's chosen product
// of five bonus ratios, not an estimate of critical-hit probability or DPS.
export const POWER_TYPES = Object.freeze([2, 30, 70, 51, 53]);
export const GROWTH_OBJECTIVES = Object.freeze([
  { id: 'power', label: '파워 배율 · 5종 통합', types: POWER_TYPES },
  { id: 'rank', label: '랭크업 요구 파워 감소', types: [202] },
  { id: 'brick', label: '벽돌 내구도 감소', types: [200] },
  { id: 'gold', label: '골드 획득 보너스 · 기본 보정', types: [1] },
  { id: 'science', label: '과학 포인트 보너스 · 기본 보정', types: [320] },
  { id: 'quantum', label: '양자 포인트 보너스 · 기본 보정', types: [530] },
  { id: 'dimension', label: '차원 에너지 보너스 · 기본 보정', types: [350] },
  { id: 'ether', label: '에테르 보너스 · 기본 보정', types: [340] },
  { id: 'soul', label: '영혼 보너스 · 기본 보정', types: [300] },
  { id: 'destiny', label: '운명 에너지 보너스 · 기본 보정', types: [528] },
  { id: 'ash', label: '종말의 재 보너스 · 기본 보정', types: [542] },
]);
export function getObjectiveTypes(id = 'power') {
  // Retain a single-bonus alias for old saved routes and comparison tests.
  if (id === 'weapon') return [30];
  const objective = GROWTH_OBJECTIVES.find(row => row.id === id);
  if (!objective) throw new Error('지원하지 않는 추천 목표입니다.');
  return [...objective.types];
}
export const POWER_DESCRIPTION = '파워 배율 = 파워 × 무기 대미지 × 무기 강화 효과 × 치명타 대미지 × 슈퍼 치명타 대미지의 강화 전후 배율. 확률 변화는 포함하지 않습니다.';
