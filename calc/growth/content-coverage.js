import { searchLabels } from './search-labels.js';
export const CALCULATION_LABELS = Object.freeze({
  automatic: '자동 계산 연결', prerequisite: '선행 비용 반영',
  conditional: '비용·효과 계산 (상태 보충)',
  future: '향후 보상 비교', unverified: '자동 계산 미지원',
});

export function contentCoverage(registry, snapshot = null) {
  const ids = new Set();
  return (registry?.contents || []).map(content => {
    if (!content.id || ids.has(content.id) || !Object.hasOwn(CALCULATION_LABELS, content.calculation)) throw new Error('콘텐츠 목록 형식을 확인할 수 없습니다.');
    ids.add(content.id);
    const groups = (content.groups || []).filter(key => Object.hasOwn(snapshot?.g || {}, key));
    const records = (content.records || []).filter(key => Object.hasOwn(snapshot?.r || {}, key));
    const itemCount = groups.reduce((n, key) => n + Object.keys(snapshot.g[key] || {}).length, 0);
    return { ...content, suppliedGroups: groups, suppliedRecords: records, itemCount,
      hasSnapshot: snapshot !== null,
      hasRelatedStatistics: groups.length + records.length > 0,
      calculationLabel: CALCULATION_LABELS[content.calculation],
    };
  });
}

export function filterContentCoverage(rows, { search = '', calculation = 'all' } = {}) {
  const query = search.trim().toLocaleLowerCase('ko-KR');
  return rows.filter(row => (calculation === 'all' || row.calculation === calculation)
    && searchLabels(row.name, row.category, row.scopeNote, ...(row.groups || []), ...(row.tables || [])).includes(query));
}
