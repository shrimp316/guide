import { getObjectiveTypes } from './objectives.js';

const integer = value => Number.isSafeInteger(value) && value >= 0;
const labels = { 1: '골드', 2: '파워', 30: '무기 대미지', 70: '무기 강화 효과', 51: '치명타 대미지', 53: '슈퍼 치명타 대미지', 202: '랭크 요구량 감소', 200: '벽돌 내구도 감소', 320: '과학 포인트', 530: '양자 포인트', 350: '차원 에너지', 340: '에테르', 300: '영혼', 528: '운명 에너지', 542: '종말의 재' };

// This factor changes NEW rewards from this skill. It is not a multiplier of
// accumulated bonuses or of the player's current combined power objective.
export function trainingTriggerFactor(skill, level, offset) {
  if (!integer(level) || ![0, 1].includes(offset)) throw new Error('훈련 단계를 확인할 수 없습니다.');
  const n = Math.max(level - offset, 0);
  const bonus = n * (2 * skill.LevelBonusUp + (n - 1) * skill.LevelBonusUpUp) / 2;
  if (!integer(bonus) || bonus * 2 > 0x7fffffff) throw new Error('훈련 보상 공식을 확인할 수 없습니다.');
  return 1 + bonus / 100;
}

export function buildTrainingTracks(snapshot, data, objectiveId = 'power') {
  const types = getObjectiveTypes(objectiveId);
  const tracks = [], opportunities = [], blockedTargets = [], excluded = [];
  const assumptions = [
    '명상·진리의 길·스캐너는 앞으로 같은 스킬·같은 조건으로 발생하는 보상 1회의 증가량을 비교합니다. 기존 파워 배율 상승이나 시간당 수익으로 합산하지 않습니다.',
    '스킬 상한에 도달하면 상한 강화 1회와 해당 스킬 강화 1회의 비용을 묶습니다. 여러 스킬의 경로를 함께 실행할 때 공유 상한 비용을 다시 합산하면 안 됩니다.',
    '룬 등 제련 외 재료의 수급 시간, 보상 발생 빈도·등급·연결 배치는 계산하지 않습니다. 상한 강화만으로 기존 스펙이 상승한다고 계산하지 않습니다.',
    '상한 구매 비용이 소수인 단계와 별도 선행 조건이 있는 데이터는 결제 반올림·선행 조건을 검증하기 전까지 후보에서 제외합니다.',
  ];
  function block(id, name, reason, status = 'unknown', conditions = []) {
    blockedTargets.push({ id, name, reason, status, conditions });
    excluded.push({ name, reason });
  }
  if (snapshot?.v !== 1 || !Array.isArray(data?.systems)) {
    block('training', '명상·진리의 길·스캐너', '공개 통계 또는 훈련 계산 데이터가 없습니다.');
    return { tracks, opportunities, blockedTargets, excluded, assumptions, coverage: '훈련 통계 미확인' };
  }
  const rank = snapshot.r?.rank_max?.n;
  for (const system of data.systems) {
    const group = snapshot.g?.[system.skillGroup], caps = snapshot.g?.[system.capGroup];
    const relevant = system.skills.filter(skill => types.includes(skill.Type));
    for (const skill of relevant) {
      const id = `training:${system.id}:${skill.Id}`;
      const name = `${system.name} · ${labels[skill.Type] || skill.Type} 스킬 ${skill.Id}`;
      const from = group?.[skill.Id]?.n, cap = group?.[skill.Id]?.c;
      if (!integer(from) || !integer(cap) || cap < from) { block(id, name, '현재 스킬 레벨 또는 공통 상한을 확인할 수 없습니다.'); continue; }
      if (system.levelBonusOffset === 1 && from === 0) { block(id, name, '미습득 스킬은 기존 보상 발생 기준이 없어 증가 배율을 비교할 수 없습니다.', 'locked'); continue; }
      if (!integer(rank)) { block(id, name, '해금 랭크를 확인할 최고 랭크 통계가 없습니다.'); continue; }
      if (integer(skill.UnlockRank) && rank < skill.UnlockRank) { block(id, name, `해금 랭크 ${skill.UnlockRank}가 필요합니다.`, 'locked'); continue; }
      const to = from + 1;
      const rune = from === 0 && system.levelBonusOffset === 1 ? skill.UnlockCost : skill.UpgradeCost + skill.UpgradeCostup * from;
      if (!integer(rune) || rune > 0x7fffffff) { block(id, name, '스킬 룬 비용을 확인할 수 없습니다.'); continue; }
      let logGain;
      try { logGain = Math.log10(trainingTriggerFactor(skill, to, system.levelBonusOffset) / trainingTriggerFactor(skill, from, system.levelBonusOffset)); }
      catch (error) { block(id, name, error.message); continue; }
      if (!(logGain > 0)) { block(id, name, '다음 단계의 미래 보상 증가량을 확인할 수 없습니다.'); continue; }
      const skillAction = { id, name, from, to, kind: 'upgrade', requirements: { '14:0': rune } };
      function opportunity(preparation) {
        const requirements = { '14:0': rune };
        if (preparation) for (const [key, quantity] of Object.entries(preparation.requirements)) requirements[key] = (requirements[key] || 0) + quantity;
        opportunities.push({ id: preparation ? `${id}:via:${preparation.id}` : id, name: preparation ? `${name} · ${preparation.name} 후 강화` : name,
          family: system.name, scope: 'future-trigger', from, to, requirements, logGain, triggerMultiplier: 10 ** logGain,
          effectLabel: '같은 스킬의 향후 보상 1회 증가량', effectType: skill.Type,
          actions: [...(preparation ? [preparation] : []), skillAction],
          note: '동일한 스킬·등급·추가 보정 조건에서 새로 획득할 보상량만 비교합니다. 이전 누적 보너스와 현재 파워 배율에는 소급 적용하지 않습니다. 다른 스킬의 배율과 곱하지 않습니다.',
        });
      }
      if (to <= cap) { opportunity(); continue; }
      let choices = 0, unknown = false;
      for (const row of system.capUpgrades) {
        const entry = caps?.[row.Id], level = entry?.n;
        if (!integer(level) || !integer(entry?.c)) { unknown = true; continue; }
        if (level >= Math.min(entry.c, row.MaxLevel) || rank < row.UnlockRank) continue;
        const amount = Number(row.Cost) + row.CostUp * level;
        const verified = row.Unlock === 0 && row.IsTierBasic === 0 && row.SpecialTier === 0 && row.Tier === 0 && row.ValueType === 1 && row.ValueUpType === 1 && row.ValueUpList?.length === 1 && row.ValueUpList[0] === 1 && row.CostUpType === 1;
        // Native payment rounding for fractional quantities is not asserted.
        if (!verified || !integer(amount) || !integer(row.CostType) || !integer(row.CostId)) { unknown = true; continue; }
        opportunity({ id: `training-cap:${row.Id}`, name: `${system.name} 공통 상한 ${row.Id}`, from: level, to: level + 1, kind: 'unlock', requirements: { [`${row.CostType}:${row.CostId}`]: amount } });
        choices++;
      }
      if (!choices) block(id, name, unknown ? '상한 강화 단계·재료 수량을 확인할 수 없어 다음 스킬까지의 비용이 미확정입니다.' : '현재 해금된 상한 강화를 모두 완료했습니다. 다음 상한 해금 경로는 미지원입니다.', unknown ? 'unknown' : 'locked', [`스킬 상한 ${cap} → ${cap + 1}`]);
    }
  }
  return { tracks, opportunities, blockedTargets, excluded, assumptions,
    coverage: `명상·진리의 길·스캐너 미래 보상 경로 ${opportunities.length}개 · 현재 스펙 상승과 별도 비교` };
}
