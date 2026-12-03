import { formatLog, logValue } from './engine.js';

export const POWER_PER_GEM_NOTE = '표시값은 전체 파워 상승률을 전체 보석 비용으로 나눈 평균입니다. 추천 순서는 다음 투자별 로그 상승량 대비 비용으로 계산합니다.';
export function showsPowerPerGem({ objective, basis, scope = 'current' }) {
  return objective === 'power' && basis === 'gem' && scope === 'current';
}
const addLogs = (a, b) => a === -Infinity ? b : b === -Infinity ? a
  : Math.max(a, b) + Math.log1p(10 ** -Math.abs(a - b)) / Math.LN10;

// Grouped rows inherit first-step costLog metadata. Sum the actual cost rows.
export function gemCostLogFromCosts(costs) {
  if (!Array.isArray(costs)) return null;
  let total = -Infinity;
  for (const cost of costs) {
    let amount;
    try {
      amount = Object.hasOwn(cost, 'amountLog10') ? cost.amountLog10
        : Object.hasOwn(cost, 'amountLog') ? cost.amountLog : logValue(cost.amount);
    } catch { return null; }
    if (amount !== -Infinity && !Number.isFinite(amount)) return null;
    if (cost.resource !== '1:0') {
      if (amount !== -Infinity) return null;
      continue;
    }
    total = addLogs(total, amount);
  }
  return total;
}

// log10((10^gainLog10 - 1) * 100 / gems). Avoid both overflow for huge
// gains and subtraction cancellation or underflow for tiny positive gains.
export function powerPercentPerGem(gainLog10, gemCostLog10) {
  if (gemCostLog10 === -Infinity) return { status: 'zero-cost', percentLog10: null };
  if (!Number.isFinite(gemCostLog10)) return { status: 'unknown-cost', percentLog10: null };
  if (!Number.isFinite(gainLog10) || gainLog10 < 0) return { status: 'unknown-gain', percentLog10: null };
  if (gainLog10 === 0) return { status: 'known', percentLog10: -Infinity };
  let increaseLog10;
  if (gainLog10 < 1e-5) {
    const x = gainLog10 * Math.LN10;
    increaseLog10 = Math.log10(gainLog10) + Math.log10(Math.LN10)
      + Math.log1p(x / 2 + x * x / 6 + x * x * x / 24) / Math.LN10;
  } else if (gainLog10 < 20) {
    increaseLog10 = Math.log10(Math.expm1(gainLog10 * Math.LN10));
  } else {
    increaseLog10 = gainLog10 + Math.log1p(-(10 ** -gainLog10)) / Math.LN10;
  }
  return { status: 'known', percentLog10: (increaseLog10 - gemCostLog10) + 2 };
}

export function formatPowerPerGem(gainLog10, gemCostLog10, average = '투자 평균') {
  const result = powerPercentPerGem(gainLog10, gemCostLog10);
  if (result.status === 'zero-cost') return '보석 환산 비용 0 · 단위당 증가율 산정 제외';
  if (result.status === 'unknown-cost') return '보석 환산 비용 미확인 · 단위당 증가율 산정 제외';
  if (result.status === 'unknown-gain') return '파워 증가율 미확인 · 단위당 증가율 산정 제외';
  return `보석 1개당 파워 +${formatLog(result.percentLog10)}% · ${average}`;
}
