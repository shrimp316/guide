import { logValue } from './engine.js';
import { quoteGemCandidate } from './gem-comparison.js';

function positive(value, label) {
  const log = logValue(value, label);
  if (log === null || log === -Infinity) throw new Error(`${label}은 0보다 커야 합니다.`);
  return log;
}
function addLogs(a, b) {
  if (a === -Infinity) return b;
  if (b === -Infinity) return a;
  const high = Math.max(a, b);
  return high + Math.log10(1 + 10 ** (Math.min(a, b) - high));
}
function deficitLog(cost, balance) {
  if (cost === -Infinity || balance !== null && balance >= cost) return -Infinity;
  if (balance === null) return null;
  if (balance === -Infinity) return cost;
  return cost + Math.log10(-Math.expm1((balance - cost) * Math.LN10));
}

// A user-calibrated scenario is independent of the game's automatic adapters.
// Full cost uses sequential resource farming; readiness assumes concurrent income.
export function compareManualInvestments({ baseline, direction = 'increase', candidates = [], costBasis = 'time', valuation }) {
  if (!['increase', 'decrease'].includes(direction)) throw new Error('비교 방향이 올바르지 않습니다.');
  const base = positive(baseline, '현재 기준값');
  const rows = candidates.map(candidate => {
    const row = { ...candidate, direction, reason: null, group: null };
    try {
      row.scope = candidate.scope || 'current';
      if (!['current', 'production', 'future', 'reset', 'temporary'].includes(row.scope)) throw new Error('효과 범위를 선택하세요.');
      if (!candidate.name?.trim()) throw new Error('투자 이름을 입력하세요.');
      const after = positive(candidate.after, '투자 후 기준값');
      row.gainLog10 = direction === 'decrease' ? base - after : after - base;
      if (!(row.gainLog10 > 0)) throw new Error('선택한 목표가 개선되지 않습니다.');
      if (!Array.isArray(candidate.costs) || !candidate.costs.length) throw new Error('재료 비용을 입력하세요. 무료라면 비용 0을 입력하세요.');
      const keys = new Set();
      row.costs = candidate.costs.map(cost => {
        const resource = String(cost.resource || '').trim();
        if (!resource || keys.has(resource)) throw new Error('재화 이름이 비어 있거나 중복되었습니다.');
        keys.add(resource);
        const amountLog = logValue(cost.amount, `${resource} 비용`);
        if (amountLog === null) throw new Error(`${resource} 비용을 입력하세요.`);
        const balanceLog = logValue(cost.balance, `${resource} 보유량`);
        const incomeLog = costBasis === 'gem' ? null : logValue(cost.incomePerHour, `${resource} 시간당 수급량`);
        const deficit = deficitLog(amountLog, balanceLog);
        const hasIncome = incomeLog !== null && incomeLog !== -Infinity;
        return { ...cost, resource, amountLog, balanceLog, incomeLog,
          effortLog: amountLog === -Infinity ? -Infinity : hasIncome ? amountLog - incomeLog : null,
          waitLog: deficit === -Infinity ? -Infinity : deficit !== null && hasIncome ? deficit - incomeLog : null,
          affordable: amountLog === -Infinity || balanceLog !== null && balanceLog >= amountLog ? true : balanceLog === null ? null : false,
        };
      });
      const execution = logValue(candidate.executionHours ?? '', '실행 시간');
      row.executionSpecified = execution !== null;
      row.executionLog = execution ?? -Infinity;
      row.effortLog = row.costs.some(c => c.effortLog === null) ? null : row.costs.reduce((sum, c) => addLogs(sum, c.effortLog), row.executionLog);
      row.waitLog = row.costs.some(c => c.waitLog === null) ? null : addLogs(Math.max(-Infinity, ...row.costs.map(c => c.waitLog)), row.executionLog);
      row.affordable = row.costs.some(c => c.affordable === false) ? false : row.costs.some(c => c.affordable === null) ? null : true;
      const paid = row.costs.filter(c => c.amountLog !== -Infinity);
      if (['future', 'reset', 'temporary'].includes(row.scope)) {
        row.group = 'unranked';
        row.scoreLog = null;
      } else if (costBasis === 'gem') {
        const resources = Object.fromEntries(row.costs.map(cost => [cost.resource, { balance: cost.balance }]));
        const { costs: quotedCosts, ...quoted } = quoteGemCandidate({ ...row, executionHours: candidate.executionHours || '0' }, resources, valuation);
        Object.assign(row, quoted, { effortLog: null, waitLog: null, valuationReason: quoted.reason || null, reason: null });
        row.group = row.gemCostLog10 === null ? 'unranked' : `${row.scope}:gem`;
      } else if (row.effortLog !== null) {
        row.group = `${row.scope}:time`;
        row.scoreLog = row.effortLog === -Infinity ? Infinity : Math.log10(row.gainLog10) - row.effortLog;
      } else if (paid.length === 1 && row.executionLog === -Infinity) {
        row.group = `${row.scope}:currency:${paid[0].resource}`;
        row.scoreLog = Math.log10(row.gainLog10) - paid[0].amountLog;
      } else {
        row.group = 'unranked';
        row.scoreLog = null;
      }
    } catch (error) { row.reason = error.message; }
    return row;
  });
  const ranked = rows.filter(row => !row.reason).sort((a, b) => {
    const group = a.group.localeCompare(b.group);
    if (group || a.group === 'unranked') return group;
    return a.scoreLog === b.scoreLog ? 0 : a.scoreLog > b.scoreLog ? -1 : 1;
  });
  return { ranked, excluded: rows.filter(row => row.reason) };
}

export function createManualScenario() {
  let accountId = null;
  let candidates = [];
  return {
    setAccount(id) { const next = id || null; const changed = next !== accountId; if (changed) candidates = []; accountId = next; return changed; },
    clear() { candidates = []; },
    add(candidate) { candidates.push(structuredClone(candidate)); },
    remove(index) { candidates.splice(index, 1); },
    get candidates() { return structuredClone(candidates); },
  };
}
