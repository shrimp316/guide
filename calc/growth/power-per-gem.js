import { formatLog, logValue } from './engine.js';

export const POWER_PER_GEM_NOTE = '보석당 효율은 추천과 같은 로그 상승량/보석 비용을 복리 증가율로 환산한 값입니다. 구간 평균은 보석 비용으로 가중한 로그 효율을 사용하며, 추천은 투자 후 상태에서 다음 투자를 다시 비교합니다.';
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

// Input is log10 of a log10 growth ratio. Keeping this extra logarithm lets
// the small-growth branch retain values below the Number underflow boundary.
function percentLogFromLogGrowth(logGrowth) {
  let increaseLog10;
  if (logGrowth < -5) {
    const x = 10 ** logGrowth * Math.LN10;
    increaseLog10 = logGrowth + Math.log10(Math.LN10)
      + Math.log1p(x / 2 + x * x / 6 + x * x * x / 24) / Math.LN10;
  } else {
    const growth = 10 ** logGrowth;
    if (!Number.isFinite(growth)) return null;
    increaseLog10 = growth < 20 ? Math.log10(Math.expm1(growth * Math.LN10))
      : growth + Math.log1p(-(10 ** -growth)) / Math.LN10;
  }
  const result = increaseLog10 + 2;
  return Number.isFinite(result) ? result : null;
}

// 100 * (10^(gainLog10/gems) - 1), a monotonic transform of the existing
// log-gain-per-gem ranking score. No recommendation or batching rule changes.
export function powerPercentPerGem(gainLog10, gemCostLog10) {
  if (gemCostLog10 === -Infinity) return { status: 'zero-cost', percentLog10: null };
  if (!Number.isFinite(gemCostLog10)) return { status: 'unknown-cost', percentLog10: null };
  if (!Number.isFinite(gainLog10) || gainLog10 < 0) return { status: 'unknown-gain', percentLog10: null };
  if (gainLog10 === 0) return { status: 'known', percentLog10: -Infinity };
  const scoreLog = Math.log10(gainLog10) - gemCostLog10;
  const percentLog10 = percentLogFromLogGrowth(scoreLog);
  return { status: percentLog10 === null ? 'out-of-range' : 'known', percentLog10 };
}

export function formatTotalPowerGain(gainLog10) {
  if (!Number.isFinite(gainLog10) || gainLog10 < 0) return '파워 상승률 미확인';
  if (gainLog10 === 0) return '+0%';
  const percentLog10 = percentLogFromLogGrowth(Math.log10(gainLog10));
  return percentLog10 === null ? '파워 상승률 계산 범위 초과' : `+${formatLog(percentLog10)}%`;
}

export function formatPowerPerGem(gainLog10, gemCostLog10, average = '투자 평균') {
  const result = powerPercentPerGem(gainLog10, gemCostLog10);
  if (result.status === 'zero-cost') return '보석 환산 비용 0 · 단위당 증가율 산정 제외';
  if (result.status === 'unknown-cost') return '보석 환산 비용 미확인 · 단위당 증가율 산정 제외';
  if (result.status === 'unknown-gain') return '파워 증가율 미확인 · 단위당 증가율 산정 제외';
  if (result.status === 'out-of-range') return '보석당 효율 계산 범위 초과 · 복리 환산';
  return `보석당 효율 +${formatLog(result.percentLog10)}% · 복리 환산 · ${average}`;
}
