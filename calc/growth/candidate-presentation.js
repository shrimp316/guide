import { formatLog, logValue } from './engine.js';
import { formatPowerPerGem, formatTotalPowerGain, gemCostLogFromCosts, showsPowerPerGem } from './power-per-gem.js';

const decreasing = new Set(['rank', 'brick', 'stat:71', 'stat:200', 'stat:201', 'stat:202', 'stat:204']);
const statusLabels = { recommended: '추천 포함', waiting: '순서 대기', 'needs-input': '입력 필요', blocked: '계산 보류' };
const resourceName = (key, resources) => resources[key]?.name || ({ '1:0': '보석', '103:0': '마법서' })[key] || key;
function amountLog(cost) {
  try { return cost.amountLog10 ?? cost.amountLog ?? logValue(cost.amount); }
  catch { return null; }
}

// Presentation only. Both views receive the same quoted candidate and the
// caller supplies its route status; names never determine route membership.
export function candidatePresentation(row, {
  objective = 'power', comparisonMode = 'currency', currency = '1:0', resources = {},
  status = 'waiting', average = '투자 평균',
} = {}) {
  const gain = row.gainLog10 ?? row.logGain;
  const effectConfirmed = status !== 'needs-input' && status !== 'blocked';
  let effectText = '효과 확인 필요';
  if (effectConfirmed && Number.isFinite(gain) && gain >= 0) {
    if (decreasing.has(objective)) effectText = `예상 효과 ${(-Math.expm1(-gain * Math.LN10) * 100).toLocaleString('ko-KR', { maximumSignificantDigits: 4 })}% 감소`;
    else {
      const label = objective === 'power' ? '예상 파워' : '예상 효과', ratio = formatLog(gain);
      effectText = gain > 0 && ratio === '1' ? `${label} ${formatTotalPowerGain(gain)}` : `${label} ×${ratio}`;
    }
  }
  const gemBasis = comparisonMode === 'currency' && currency === '1:0';
  const gemCost = gemBasis ? gemCostLogFromCosts(row.costs) : null;
  const costText = gemCost !== null ? `보석 ${formatLog(gemCost)}개`
    : Array.isArray(row.costs) && row.costs.length ? row.costs.map(cost => `${resourceName(cost.resource, resources)} ${formatLog(amountLog(cost))}`).join(' · ')
    : Array.isArray(row.costs) ? '추가 소모 없음' : '비용 확인 필요';
  let efficiencyText = '', efficiencyDetailText = '';
  if (effectConfirmed && showsPowerPerGem({ objective, basis: gemBasis ? 'gem' : '', scope: row.scope })) {
    efficiencyDetailText = formatPowerPerGem(gain, gemCost, average);
    efficiencyText = gemCost === -Infinity ? '보석당 효율 산정 제외'
      : gemCost === null ? '보석당 효율 확인 필요' : efficiencyDetailText.split(' · ')[0];
  }
  return { effectText, costText, efficiencyText, efficiencyDetailText,
    totalEffectText: effectConfirmed && objective === 'power' ? `전체 파워 상승률: ${formatTotalPowerGain(gain)}` : '',
    statusLabel: statusLabels[status] || statusLabels.waiting };
}

export function fieldPresentation(field) {
  const technicalLabel = field.label || field.key;
  if (/^beastTechActive:\d+$/.test(field.key)) {
    const beast = technicalLabel.match(/^(.+?) 차원 기술 /)?.[1];
    if (beast) return { label: `차원 기술에서 ${beast} 강화를 선택했나요?`, technicalLabel };
  }
  return { label: technicalLabel, technicalLabel };
}
