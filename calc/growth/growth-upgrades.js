// APK-backed beast adapter using the shared bonus objective groups.
import { getObjectiveTypes } from './objectives.js';
export { GROWTH_OBJECTIVES } from './objectives.js';

const stageId = (id, stage) => `beast:${id}:${stage}`;
const int = (value, max = 5) => Number.isSafeInteger(value) && value >= 0 && value <= max;
const curve = (values, level) => level === 0 ? 1 : values[level - 1];
const add = (map, key, value) => { if (value) map[key] = (map[key] || 0) + value; };
const costValue = value => {
  if (!Number.isFinite(value) || value < 0) throw new Error('강화 비용 항목이 제공되지 않았거나 올바르지 않습니다.');
  return value;
};

// Actual independent composition: vt2 => multiply by (1+v/100), vt3 => v,
// vt4 => divide by v. For reduction objectives larger v is the improvement.
function logEffect(value, valueType) {
  if (!Number.isFinite(value) || value < 0) throw new Error('효과 값을 확인할 수 없습니다.');
  if (valueType === 2) return Math.log1p(value / 100) / Math.LN10;
  if ((valueType === 3 || valueType === 4) && value > 0) return Math.log10(value);
  throw new Error('이 효과의 합산 방식은 아직 지원하지 않습니다.');
}

export function beastBonusLog(row, level, awakening, surge, objectiveType) {
  const types = Array.isArray(objectiveType) ? objectiveType : [objectiveType];
  const factor = curve(row.ExBonus, awakening) * curve(row.SurgeBonus, surge);
  if (!Number.isFinite(factor) || factor <= 0) throw new Error('각성·폭주 배율을 확인할 수 없습니다.');
  let result = 0;
  for (let i = 0; i < row.TypeList.length; i++) {
    if (!types.includes(row.TypeList[i])) continue;
    // Extensions.GetValue @0x415cea8: ValueList[i] + ValueUpList[i]*level.
    const value = (row.ValueList[i] + row.ValueUpList[i] * level) * factor;
    result += logEffect(value, row.ValueTypeList[i]);
  }
  // Threshold rewards are separate AddBonus calls; never multiply their value
  // by the beast's main ExBonus/SurgeBonus, and never sum unrelated multipliers.
  for (const [prefix, reached] of [['Ex3', awakening >= 3], ['Ex5', awakening >= 5], ['Surge3', surge >= 3], ['Surge4', surge >= 4], ['Surge5', surge >= 5]]) {
    if (reached && types.includes(row[`${prefix}Type`])) result += logEffect(row[`${prefix}Value`], row[`${prefix}ValueType`]);
  }
  return result;
}

export function beastStageCost(setting, rolls, stage, from, to, beast = null) {
  if (!int(from) || !int(to) || to <= from) throw new Error('올바른 강화 구간이 아닙니다.');
  const result = {};
  const outcomes = rolls.filter(r => r.Chance > 0);
  const minimumRoll = Math.min(...outcomes.map(r => r.Count));
  if (stage === 'awakening' && (!outcomes.length || minimumRoll !== 1 || outcomes.some(r => !Number.isSafeInteger(r.Count) || r.Count <= 0))) throw new Error('각성 충전 최소값을 검증하지 못했습니다.');
  for (let current = from; current < to; current++) {
    if (stage === 'awakening') {
      // Gauge progress isn't present in public snapshots. Budget from zero and
      // assume every roll gives the minimum (1), a deterministic upper budget.
      const points = setting.ExPoint[current];
      if (!Number.isSafeInteger(points) || points < 0) throw new Error('각성 충전 비용을 확인할 수 없습니다.');
      add(result, current < 3 ? '16:0' : '22:0', points * costValue(current < 3 ? setting.ExPointChargeBlessing : setting.ExPointChargeRuinShard));
      add(result, '17:0', costValue(setting.ExStar[current]));
      add(result, '23:0', costValue(setting.ExRuinStone[current]));
    } else if (stage === 'surge') {
      add(result, '17:0', costValue(setting.SurgeExStar[current]));
      add(result, '23:0', costValue(setting.SurgeRuinStone[current]));
      const ether = Number(beast?.SurgeTarget) * setting.SurgeEther[current];
      if (!Number.isFinite(ether) || ether <= 0) throw new Error('폭주 충전 에테르 비용을 확인할 수 없습니다.');
      // Extensions.SurgeEtherTarget @0x415d990. Existing paid gauge is absent
      // from snapshots, so reserve the full target for each planned stage.
      add(result, '107:0', ether);
    } else throw new Error('알 수 없는 강화 종류입니다.');
  }
  if (Object.values(result).some(value => !Number.isFinite(value) || value < 0)) throw new Error('강화 비용이 올바르지 않습니다.');
  return result;
}

export function buildGrowthTracks(snapshot, data, objectiveId = 'power') {
  const types = getObjectiveTypes(objectiveId);
  const tracks = [], excluded = [];
  const supplied = snapshot?.g?.beast_list;
  const settings = data?.beastSetting;
  if (!supplied || !settings || settings.ExMax !== 5 || !Array.isArray(data.beasts)) return { tracks, excluded: [{ name: '신수', reason: '신수 통계 또는 계산 데이터를 확인할 수 없습니다.' }], coverage: '추천 데이터 미제공', assumptions: [] };
  let observed = 0, relevant = 0, complete = 0;
  for (const row of data.beasts) {
    const name = row.label || row.Name || String(row.Id);
    const item = supplied[String(row.Id)];
    if (!item) continue; // Missing beast is not assumed captured at level zero.
    observed++;
    const affects = row.TypeList.some(type => types.includes(type)) || ['Ex3', 'Ex5', 'Surge3', 'Surge4', 'Surge5'].some(prefix => types.includes(row[`${prefix}Type`]));
    if (!affects) continue;
    relevant++;
    // ProfileStatistics.<BuildMainMenu>b__18 creates an item only for level>=1,
    // and assigns n/a/b from level/ExLevel/SurgeLevel. Omitted a/b are default 0
    // ONLY for this proven schema, not a blanket rule for all snapshot groups.
    const level = item.n;
    const awakening = item.a ?? 0, surge = item.b ?? 0;
    if (!Number.isSafeInteger(level) || level < 1 || level > 5 || !int(awakening) || !int(surge) || surge > awakening) {
      excluded.push({ name, reason: '신수 단계가 지원 범위와 맞지 않아 계산에서 제외했습니다.' }); continue;
    }
    if (awakening === 5 && surge === 5) { complete++; continue; }
    const ids = { awakening: stageId(row.Id, 'awakening'), surge: stageId(row.Id, 'surge') };
    for (const stage of ['awakening', 'surge']) {
      const current = stage === 'awakening' ? awakening : surge;
      if (current === 5) continue;
      const otherLevel = levels => ({ awakening: levels[ids.awakening] ?? awakening, surge: levels[ids.surge] ?? surge });
      const rewardMilestones = (stage === 'awakening' ? [['Ex3', 3], ['Ex5', 5]] : [['Surge3', 3], ['Surge4', 4], ['Surge5', 5]])
        .filter(([prefix]) => row[`${prefix}Type`] > 0)
        .map(([prefix, value]) => ({ level: value, label: `${stage === 'awakening' ? '각성' : '폭주'} ${value}단계 추가 보너스${types.includes(row[`${prefix}Type`]) ? ' (선택 목표)' : ' (다른 보너스)'}` }));
      tracks.push({
        id: ids[stage], name: `${name} ${stage === 'awakening' ? '각성' : '폭주'}`,
        family: stage === 'awakening' ? '신수 각성' : '신수 폭주', current, cap: 5, milestones: [1, 2, 3, 4, 5],
        rewardMilestones,
        prerequisites: (to, levels) => stage === 'surge' && to > (levels[ids.awakening] ?? awakening) ? [{ id: ids.awakening, to }] : [],
        unlocks: (from, to) => stage === 'awakening' ? [`${name} 폭주 ${to}단계까지 선행 각성 충족`] : [],
        cost: (from, to) => beastStageCost(settings, data.awakeningRolls, stage, from, to, row),
        available: levels => stage !== 'surge' || (levels[ids.surge] ?? surge) < (levels[ids.awakening] ?? awakening) || '다음 폭주 단계 이상의 각성이 먼저 필요합니다.',
        gain: (from, to, levels) => {
          const state = otherLevel(levels);
          if (stage === 'surge' && to > state.awakening) throw new Error('목표 폭주 단계 이상의 각성이 먼저 필요합니다.');
          const before = beastBonusLog(row, level, stage === 'awakening' ? from : state.awakening, stage === 'surge' ? from : state.surge, types);
          const after = beastBonusLog(row, level, stage === 'awakening' ? to : state.awakening, stage === 'surge' ? to : state.surge, types);
          return after - before;
        },
        note: stage === 'awakening' ? '게이지 0·최소 충전만 발생하는 최대 소모 기준. 실제 소모는 더 적을 수 있습니다.' : '폭주 확정 재료와 게이지 0 기준 에테르 충전 예산. 남은 충전 시간은 미산정입니다.',
      });
    }
  }
  excluded.push({ name: '그 밖의 미검증 콘텐츠', reason: '최신 효과·비용·진행 조건의 연결 검증이 끝난 콘텐츠부터 추가합니다.' });
  return {
    tracks, excluded,
    coverage: `신수 ${observed}종 확인 · 목표 관련 ${relevant}종 · 각성·폭주 완료 ${complete}종 · 추천 범위: 신수 각성·폭주`,
    model: '신수 기본 보너스 기준의 제련 준비 순서',
    assumptions: [
      '신수 계산 범위는 각성·폭주 재료 준비입니다. 다른 계산 모듈과 함께 표시되어도 전체 콘텐츠의 최적 순서를 보장하지 않습니다.',
      '상승 배율은 선택한 보너스에 한정됩니다. 황금 큐브·특이 강화 보정은 1로 두며, 실제 총 파워나 클리어 속도 배율이 아닙니다.',
      '각성 재료는 현재 게이지를 0으로 두고 매회 최소 충전값만 나오는 최대 소모 예산입니다. 기대 소모량이 아닙니다.',
      '폭주는 각성 단계를 선행 조건으로 반영하며 에테르 충전 예산은 게이지 0 기준입니다. 기존 충전분은 차감하지 않고 남은 충전 시간은 별도로 계산하지 않습니다.',
      '획득하지 않은 신수는 보유한 것으로 가정하지 않습니다. 공개 통계 갱신 시점 이후의 변동은 포함하지 않습니다.',
    ],
  };
}
