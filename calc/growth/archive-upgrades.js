// Codex is an independent multiplier on every nonempty library contribution.
// Cosmic-lab and per-book factors cancel in a codex-only before/after ratio.
import { getObjectiveTypes } from './objectives.js';
import { profileCurrentLevel } from './profile-growth-state.js';
export const CODEX_TRACK_ID = 'archive:codex';
const integer = value => Number.isSafeInteger(value) && value >= 0;

// Preparation workload only: the separate librarian queue takes 600 seconds
// per finished book. Do not merge that wait into the forge-time denominator.
export function getArchivePreparationRecipes(data) {
  return (data?.preparationRecipes || []).map(row => ({ ...row, inputs: { ...row.inputs }, output: { ...row.output } }));
}

export function buildArchiveTracks(snapshot, data, objectiveId = 'power') {
  const types = getObjectiveTypes(objectiveId);
  const tracks = [], excluded = [], blockedTargets = [];
  const current = snapshot?.r?.codex_level?.n;
  const owned = snapshot?.g?.forbidden_books;
  const libraries = snapshot?.g?.book_levels;
  const rows = data?.codex;
  const byLevel = new Map(Array.isArray(rows) ? rows.map(row => [row.Level, row]) : []);
  const cap = Math.max(0, ...byLevel.keys());
  const fail = reason => ({ tracks, excluded: [{ name: '금지된 코덱스', reason }], blockedTargets: [{ id: CODEX_TRACK_ID, name: '금지된 코덱스', status: 'unknown', conditions: [], reason }], coverage: '코덱스 계산 정보 미확인', assumptions: [] });
  if (snapshot?.v !== 1 || !integer(current) || current < 1 || !byLevel.has(current) || !owned || !libraries || !Array.isArray(data?.libraries) || !Array.isArray(data?.forbiddenBookIds)) return fail('코덱스 단계·금서 보유 목록·서재 통계 또는 계산 데이터가 없어 확인할 수 없습니다.');
  if (rows.some(row => !integer(row.Level) || !integer(row.NeedCount) || !integer(row.Cost) || !Number.isFinite(row.Bonus) || row.Bonus <= 0)) return fail('코덱스 비용 또는 배율 데이터가 올바르지 않습니다.');
  const ownedIds = new Set(data.forbiddenBookIds.filter(id => owned[id]?.d === true).map(String));
  const ownedCount = state => data.forbiddenBookIds.reduce((count, id) => count + (ownedIds.has(String(id)) || state[`forbidden:${id}`] === 1 ? 1 : 0), 0);
  const relevant = data.libraries.filter(row => types.includes(row.BonusType?.[0]) && [3, 4].includes(row.ValueTypeList?.[0]));
  const unknown = relevant.filter(row => !integer(profileCurrentLevel(snapshot,'book_levels',row.Id)));
  if (unknown.length) excluded.push({ name: '코덱스 일부 서재 효과', reason: `${unknown.length}개 관련 서재의 채운 수량이 없어 그 효과를 합산하지 않습니다. 확인된 서재 효과만 계산합니다.` });
  function activeLibraries(state) {
    return relevant.filter(row => {
      const filled = state[`library-fill:${row.Id}`] ?? profileCurrentLevel(snapshot,'book_levels',row.Id);
      return integer(filled) && filled > 0;
    }).length;
  }
  function validateRange(from, to) {
    if (!integer(from) || !integer(to) || from < current || to <= from || to > cap) throw new Error('코덱스 강화 단계가 지원 범위와 맞지 않습니다.');
    for (let level = from; level <= to; level++) if (!byLevel.has(level)) throw new Error('중간 코덱스 단계의 데이터를 확인할 수 없습니다.');
  }
  function gate(to, state) {
    const row = byLevel.get(to - 1);
    if (!row) return '코덱스 선행 조건을 확인할 수 없습니다.';
    const count = ownedCount(state);
    return count >= row.NeedCount || `코덱스 ${to}단계에 금서 ${row.NeedCount}권이 필요합니다. 현재 경로 보유 ${count}권이며 추가 금서 선택은 자동으로 가정하지 않습니다.`;
  }
  if (current < cap) {
    const nextGate = gate(current + 1, {});
    if (nextGate !== true) blockedTargets.push({ id: CODEX_TRACK_ID, name: `금지된 코덱스 ${current} → ${current + 1}`, status: 'locked', conditions: [`금서 ${byLevel.get(current).NeedCount}권 보유`], reason: nextGate });
    tracks.push({
      id: CODEX_TRACK_ID, name: '금지된 코덱스', family: '코덱스', current, cap,
      milestones: rows.map(row => row.Level).filter(level => level > current),
      rewardMilestones: rows.filter(row => row.Level > current).map(row => ({ level: row.Level, label: `코덱스 ${row.Level}단계: 서재 배율 ${row.Bonus}배·수용량 확장 상한 +${25 * (row.Level - 1)}칸` })),
      available: (state = {}) => {
        const at = state[CODEX_TRACK_ID] ?? current;
        return at >= cap || gate(at + 1, state);
      },
      cost(from, to) {
        validateRange(from, to);
        let cubes = 0;
        for (let level = from; level < to; level++) cubes += byLevel.get(level).Cost;
        return { '129:0': cubes };
      },
      gain(from, to, state = {}) {
        validateRange(from, to);
        const ready = gate(to, state);
        if (ready !== true) throw new Error(ready);
        return activeLibraries(state) * Math.log10(byLevel.get(to).Bonus / byLevel.get(from).Bonus);
      },
      unlocks: (_from, to) => [`서재별 수용량 확장 상한 ${1000 + 25 * (to - 1)}칸까지 허용`],
      note: '프리즘 큐브를 소모합니다. 금서 개수는 소모하지 않는 선행 조건이며, 선택한 목표에 해당하는 채워진 서재의 코덱스 배율만 합산합니다. 실제 수용량 확장 비용은 별도입니다.',
    });
  }
  return { tracks, excluded, blockedTargets,
    coverage: `코덱스 ${current} / ${cap}단계 · 금서 ${ownedIds.size}권 확인 · 목표 관련 채워진 서재 ${activeLibraries({})}개`,
    assumptions: ['코덱스 강화 비용은 현재 단계 마스터 행의 프리즘 큐브 비용입니다. 여러 단계 투자 시 각 단계 비용을 합산합니다.', '금서 보유 개수 조건을 충족하거나 같은 경로에서 금서를 실제 제작한 경우만 코덱스를 강화합니다. 필요한 금서를 임의로 보유했다고 가정하지 않습니다.', '코덱스 효과는 선택한 보너스의 채워진 서재별 곱셈·나눗셈 배율에 한정합니다. 우주 연구소 배율은 전후 비교에서 상쇄되며, 수량 미제공 서재의 효과는 제외합니다.', '서재 수용량 상한 증가만으로 서적이 채워지지는 않습니다. 서재 채우기·확장 행동의 재료는 별도로 계산합니다.'] };
}
