// Fixed user-reference build. Base numbers come from the supplied 7×7 image.
// Outer numbers are NEW investment-order labels, not labels from that image.
export const BASE_IMAGE_IDS = Object.freeze([
  16107, 16213, 16319, 16108, 16106, 16101, 16102, 16103, 16205, 16104,
  16201, 16318, 16212, 16317, 16316, 16315, 16301, 16302, 16303, 16304,
  16305, 16320, 16321, 16322, 16206, 16308, 16309, 16207, 16311, 16310,
  16215, 16211, 16203, 16307, 16314, 16313, 16214, 16204, 16324, 16306, 16216,
]);

export const OUTER_INVESTMENT_IDS = Object.freeze([
  16406, 16408, 16407, 16418, 16419, 16422, 16424, 16423, 16426, 16427,
  16430, 16508, 16507, 16506, 16505, 16504, 16404, 16405, 16509, 16510,
  16511, 16409, 16512, 16513, 16411, 16410, 16523, 16522, 16521, 16417,
  16528, 16527, 16526, 16525, 16524, 16420, 16421, 16529, 16530, 16531,
  16425, 16532, 16533, 16538, 16537, 16536, 16535, 16534, 16428, 16429,
  16402, 16403, 16503, 16502, 16501, 16401, 16520, 16519, 16415,
]);

function baseSteps(numbers, phase, phaseLabel) {
  return numbers.map(imageNumber => ({ id: BASE_IMAGE_IDS[imageNumber - 1], imageNumber,
    photoNumber: imageNumber, outerNumber: null, displayNumber: imageNumber,
    group: 'base', phase, phaseLabel }));
}

const before = baseSteps(Array.from({ length: 41 }, (_, i) => i + 1), 'base', '일반 기술 1–41');
const connectors = [35, 40];
const after = [
  ...baseSteps(Array.from({ length: 24 }, (_, i) => i + 1), 'base-start', '일반 기술 1–24'),
  ...baseSteps(connectors, 'base-connect', '연결 기술 35·40 먼저 투자'),
  ...OUTER_INVESTMENT_IDS.map((id, i) => ({ id, imageNumber: null, photoNumber: null,
    outerNumber: i + 1, displayNumber: i + 1, group: 'outer', phase: 'outer', phaseLabel: '외곽 기술 59개' })),
  ...baseSteps(Array.from({ length: 17 }, (_, i) => i + 25).filter(n => !connectors.includes(n)), 'base-finish', '남은 일반 기술 15개'),
];

export function getMainBuildPlan(data, { stage = 'after', budget = 100 } = {}) {
  if (!['before', 'after'].includes(stage)) throw new Error('메인 단계는 before 또는 after여야 합니다.');
  if (!Number.isInteger(budget) || budget < 0 || budget > 100) throw new Error('포인트는 0~100 사이 정수여야 합니다.');
  const byId = new Map(data.nodes.map(n => [n.id, n]));
  const reference = stage === 'before' ? before : after;
  for (const entry of reference) {
    const node = byId.get(entry.id);
    if (!node || Boolean(node.expansion) !== (entry.group === 'outer')) throw new Error(`고정 빌드와 게임 데이터가 일치하지 않습니다: ${entry.id}`);
  }
  const maxPoints = reference.length;
  const allocatedPoints = Math.min(budget, maxPoints);
  const orderedSteps = reference.map((entry, index) => ({ ...entry, step: index + 1, allocated: index < allocatedPoints }));
  const phases = [];
  for (const entry of orderedSteps) {
    let phase = phases.at(-1);
    if (!phase || phase.key !== entry.phase) {
      phase = { key: entry.phase, label: entry.phaseLabel, fromStep: entry.step, toStep: entry.step, count: 0, imageNumbers: [] };
      phases.push(phase);
    }
    phase.toStep = entry.step; phase.count++;
    if (entry.imageNumber !== null) phase.imageNumbers.push(entry.imageNumber);
  }
  const nextStep = orderedSteps[allocatedPoints] || null;
  const ids = orderedSteps.slice(0, allocatedPoints).map(entry => entry.id);
  const milestonePoints = ids.filter(id => byId.get(id).expansion).length;
  return { isMainPlan: true, stage, budget, ids, orderedSteps, phases, allocatedPoints,
    remainingPoints: budget - allocatedPoints, maxPoints, nextStep,
    currentPhase: nextStep?.phaseLabel || '투자 완료', currentPhaseKey: nextStep?.phase || 'complete',
    complete: allocatedPoints === maxPoints, milestonePoints,
    maxMilestonePoints: stage === 'after' ? 59 : 0,
    modelNote: stage === 'before'
      ? '제공된 이미지의 일반 기술 1–41 순서를 따르는 고정 빌드입니다. 41포인트 이후의 잔여 포인트는 배분하지 않습니다.'
      : '사용자가 승인한 연결 보정 빌드입니다: 이미지 일반 1–24 → 연결용 일반 35·40 → 외곽 59개 → 남은 일반 15개. 외곽 E1–E59는 별도로 정한 투자 순번이며 이미지 번호가 아닙니다. 85포인트에서 마일스톤 59점에 도달합니다. 전역 최적화 결과는 아닙니다.',
  };
}
