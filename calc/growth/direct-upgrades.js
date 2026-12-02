import { getObjectiveTypes } from './objectives.js';
import { profileCurrentLevel } from './profile-growth-state.js';

const integer = n => Number.isSafeInteger(n) && n >= 0;
const labId = id => `cosmic-library:${id}`;
const add = (out, key, amount) => { if (amount) out[key] = (out[key] || 0) + amount; };

// GetValue(0x4160590): cumulative arithmetic increments, not Value+ValueUp*L.
export function cosmicLabValue(row, level) {
  if (!integer(level)) throw new Error('연구 레벨을 확인할 수 없습니다.');
  if (row.ValueUpType === 3) return row.Value ** level;
  if (row.ValueUpType === 4) return row.Value ** -level;
  return row.ValueUp > 0 ? level * (2 * row.Value + (level - 1) * row.ValueUp) / 2 : row.Value * level;
}

// GetCost(0x416026c): values below 1 become 1; values below 1000 truncate.
export function cosmicLabCost(row, from, to) {
  if (!integer(from) || !integer(to) || to <= from || to > row.UpgradeLevel) throw new Error('연구 강화 구간이 올바르지 않습니다.');
  const costs = {};
  for (let level = from; level < to; level++) {
    const initial = Number(row.Cost);
    let main = row.CostUpType === 3 ? initial * row.CostUp ** level : row.CostUpType === 4 ? initial / row.CostUp ** level : initial + row.CostUp * level;
    main = Math.max(1, main);
    if (main < 1000) main = Math.trunc(main);
    const extra = row.ExtraCost + row.ExtraCostUp * level;
    if (![main, extra].every(n => Number.isFinite(n) && n >= 0)) throw new Error('연구 재료 비용을 확인할 수 없습니다.');
    add(costs, `${row.CostType}:${row.CostId}`, main);
    add(costs, `${row.ExtraCostType}:${row.ExtraCostId}`, extra);
  }
  return costs;
}

export function cosmicLibraryGain(row, library, from, to, filledBooks) {
  if (!integer(from) || !integer(to) || to < from || !integer(filledBooks)) throw new Error('서재 연구 효과를 확인할 수 없습니다.');
  if (filledBooks === 0 || to === from) return 0;
  if (row.Id > 100 && row.Id < 119) {
    return Math.log10((1 + cosmicLabValue(row, to) / 100) / (1 + cosmicLabValue(row, from) / 100));
  }
  if (row.Id > 300 && row.Id < 319) {
    // GetBonus(0x415f820): [(1+B*(1+extra/100)/100)^books],
    // inverted when B is negative. Advanced research supplies extra=5*L.
    const base = level => 1 + library.Bonus * (1 + Math.trunc(cosmicLabValue(row, level)) / 100) / 100;
    const before = base(from), after = base(to);
    if (before <= 0 || after <= 0) throw new Error('서재 배율의 적용 범위를 벗어났습니다.');
    return filledBooks * (library.Bonus < 0 ? -1 : 1) * Math.log10(after / before);
  }
  throw new Error('지원하지 않는 시간 관리국 연구입니다.');
}

function snapshotLevel(item, cap) {
  if (!item || typeof item !== 'object' || Array.isArray(item) || Object.hasOwn(item, 'c') && item.c !== cap || Object.hasOwn(item, 'd')) return null;
  if (!Object.hasOwn(item, 'n') && item.c !== cap) return null;
  // The *present* Level record has an explicit cap; its omitted default n is 0.
  // A missing item/group has no such evidence and stays unknown.
  const level = Object.hasOwn(item, 'n') ? item.n : 0;
  return integer(level) && level <= cap ? level : null;
}

export function buildDirectTracks(snapshot, data, objectiveId = 'power') {
  const types = getObjectiveTypes(objectiveId);
  const tracks = [], excluded = [], blockedTargets = [];
  const libraryById = new Map((data?.libraries || []).map(row => [row.Id, row]));
  const labLevels = snapshot?.g?.cosmic_lab_levels;
  const timeBureau = Array.isArray(snapshot?.x) && snapshot.x.includes('time_bureau');
  const rank = snapshot?.r?.rank_max?.n;
  let relevant = 0, complete = 0;
  const blocked = (row, name, reason, status = 'unknown') => {
    excluded.push({ name, reason });
    blockedTargets.push({ id: labId(row.Id), name, status, conditions: ['시간 관리국 확장', '대상 서재 해금 및 서적 보유', '연구 레벨 확인'], reason });
  };
  for (const row of data?.cosmicLab || []) {
    const library = libraryById.get(row.Target);
    if (!library) continue;
    const objectiveCount = library.BonusType.filter(type => types.includes(type)).length;
    if (!objectiveCount) continue;
    relevant++;
    const advanced = row.Id > 300;
    const currencyName = data.materials?.[advanced ? '131:0' : '130:0']?.name || (advanced ? '타임 스톤' : '타임 크리스탈');
    const name = `${library.label} · ${currencyName} 연구`;
    const current = snapshotLevel(labLevels?.[row.Id], row.UpgradeLevel);
    if (current === row.UpgradeLevel) { complete++; continue; }
    if (snapshot?.v !== 1 || current === null) { blocked(row, name, '연구 레벨·최대 레벨 통계가 없어 현재 상태를 확인할 수 없습니다.'); continue; }
    if (!timeBureau && current === 0) { blocked(row, name, '시간 관리국 확장 완료 기록이 없습니다. 미해금으로 단정하지 않습니다.'); continue; }
    if (!integer(rank) || rank < library.UnlockRank) { blocked(row, name, `대상 서재의 해금 랭크 ${library.UnlockRank} 충족 여부를 확인해야 합니다.`, integer(rank) ? 'locked' : 'unknown'); continue; }
    const filled = profileCurrentLevel(snapshot,'book_levels',library.Id);
    if (!integer(filled) || filled === 0) { blocked(row, name, '대상 서재에 채워진 서적 수가 없거나 0이어서 연구의 성장량을 계산하지 않습니다.'); continue; }
    const valueTypes = library.BonusType.flatMap((type, index) => types.includes(type) ? [library.ValueTypeList[index]] : []);
    if (valueTypes.some(value => ![3, 4].includes(value)) || ![1, 3, 4].includes(row.CostUpType) || row.ValueUpType !== 1) { blocked(row, name, '이 연구의 배율·비용 계산 방식은 아직 검증되지 않았습니다.'); continue; }
    tracks.push({
      id: labId(row.Id), name, family: '시간 관리국 · 서재 연구', current, cap: row.UpgradeLevel,
      milestones: [row.UpgradeLevel], kind: 'upgrade',
      rewardMilestones: [{ level: row.UpgradeLevel, label: '현재 연구의 최대 단계' }],
      cost: (from, to) => cosmicLabCost(row, from, to),
      gain(from, to, allLevels = {}) {
        const count = allLevels[`library-fill:${library.Id}`] ?? filled;
        return objectiveCount * cosmicLibraryGain(row, library, from, to, count);
      },
      available: () => true,
      note: `현재 서재 ${filled}권 기준. ${advanced ? '황금 마법시계' : '마법시계'}와 ${currencyName} 필요. 시간 관리국 재료의 수급 시간은 제련 시간에 포함하지 않습니다.`,
    });
  }
  // Artifact consumption is deterministic, but spare inventory/acquisition is
  // absent from public statistics. Do not call missing artifacts free inputs.
  for (const row of data?.eternity || []) {
    if (!row.TypeList.some(type => types.includes(type)) || snapshot?.g?.eternity_list?.[row.Id]?.d === true) continue;
    blockedTargets.push({ id: `eternity:${row.Id}`, name: `영원의 큐브 ${row.Id}`, status: 'unknown', conditions: Array.from({ length: row.ArtifactCount }, (_, i) => `유물 ${row[`Artifact${i + 1}`]} · 등급 ${row[`Grade${i + 1}`]}`), reason: '필요 유물의 등급별 미장착 재고·획득 비용이 공개 통계에 없어 제작 경로를 계산할 수 없습니다.' });
  }
  return { tracks, excluded, blockedTargets, materials: data?.materials || {},
    coverage: `시간 관리국 서재 연구 · 목표 관련 ${relevant}개 · 완료 ${complete}개 · 계산 가능 ${tracks.length}개`,
    assumptions: data?.assumptions || [],
  };
}
