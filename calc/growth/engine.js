// Values stay in log10 space: game numbers may exceed JavaScript's 1e308 limit.
// This compares independent next purchases, not a globally optimal upgrade sequence.
export function logValue(value, label = '값') {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const match = /^(\d+(?:\.\d*)?|\.\d+)(?:e([+-]?\d+))?$/i.exec(text);
  if (!match) throw new Error(`${label}: 0 이상의 숫자 또는 1.5e100 형식으로 입력하세요.`);
  const [whole, fraction = ''] = match[1].split('.');
  const digits = whole + fraction;
  const first = digits.search(/[1-9]/);
  if (first < 0) return -Infinity;
  const exponent = Number(match[2] || 0) + whole.length - first - 1;
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 1000000) {
    throw new Error(`${label}: 지수는 -1000000~1000000 범위여야 합니다.`);
  }
  const significant = digits.slice(first, first + 16);
  return exponent + Math.log10(Number(significant) / 10 ** (significant.length - 1));
}

export function formatLog(value, unit = '') {
  if (value === null || value === undefined) return '미입력';
  if (value === -Infinity) return `0${unit}`;
  if (!Number.isFinite(value)) return '계산 범위 초과';
  if (value >= -3 && value < 6) {
    return `${(10 ** value).toLocaleString('ko-KR', { maximumSignificantDigits: 4 })}${unit}`;
  }
  const exponent = Math.floor(value);
  const mantissa = Number((10 ** (value - exponent)).toPrecision(4));
  return `${mantissa === 10 ? 1 : mantissa}e${exponent + (mantissa === 10 ? 1 : 0)}${unit}`;
}

function positive(value, label) {
  const result = logValue(value, label);
  if (result === null || result === -Infinity) throw new Error(`${label}: 0보다 큰 값을 입력하세요.`);
  return result;
}

function differenceLog(larger, smaller) {
  if (smaller >= larger) return -Infinity;
  if (smaller === -Infinity) return larger;
  return larger + Math.log10(-Math.expm1((smaller - larger) * Math.LN10));
}

export function compareInvestments({ baseline, currencies, candidates, mode = 'currency' }) {
  if (!['currency', 'time'].includes(mode)) throw new Error('지원하지 않는 비교 방식입니다.');
  const base = positive(baseline, '현재 목표 수치');
  const currencyMap = new Map();
  for (const currency of currencies) {
    if (!currency.id || currencyMap.has(currency.id)) throw new Error('재화 ID가 없거나 중복되었습니다.');
    currencyMap.set(currency.id, {
      ...currency,
      balanceLog: logValue(currency.balance, `${currency.name} 보유량`),
      incomeLog: logValue(currency.incomePerHour, `${currency.name} 시간당 수급량`),
    });
  }
  const rows = candidates.map(candidate => {
    const currency = currencyMap.get(candidate.currencyId);
    const row = { ...candidate, currencyName: currency?.name || '', reason: null };
    try {
      if (!currency) throw new Error('비용에 사용할 재화를 선택하세요.');
      if (!candidate.name?.trim()) throw new Error('투자 이름을 입력하세요.');
      const after = positive(candidate.after, `${candidate.name} 투자 후 수치`);
      const cost = logValue(candidate.cost, `${candidate.name} 비용`);
      if (cost === null) throw new Error('비용을 입력하세요. 무료 투자는 0을 입력하세요.');
      row.gainLog10 = after - base;
      if (row.gainLog10 <= 0) throw new Error('현재보다 목표 수치가 증가하지 않습니다.');
      row.costLog = cost;
      row.affordable = cost === -Infinity ? true : currency.balanceLog === null ? null : currency.balanceLog >= cost;
      const deficit = cost === -Infinity ? -Infinity : currency.balanceLog === null ? null : differenceLog(cost, currency.balanceLog);
      const hasIncome = currency.incomeLog !== null && currency.incomeLog !== -Infinity;
      row.waitLog = deficit === -Infinity ? -Infinity : deficit !== null && hasIncome ? deficit - currency.incomeLog : null;
      row.effortLog = cost === -Infinity ? -Infinity : hasIncome ? cost - currency.incomeLog : null;
      row.group = mode === 'time' ? 'time' : candidate.currencyId;
      row.free = cost === -Infinity;
      if (mode === 'time' && row.effortLog === null) throw new Error('시간 기준 비교에는 0보다 큰 시간당 수급량이 필요합니다.');
      // Natural-log gain is additive across multiplicative improvements.
      // Rank by ln(after / before) per currency unit, or per full-cost farming hour.
      row.scoreLog = row.free ? Infinity : Math.log10(row.gainLog10 * Math.LN10) - (mode === 'time' ? row.effortLog : cost);
    } catch (error) { row.reason = error.message; }
    return row;
  });
  const ranked = rows.filter(row => !row.reason).sort((a, b) => {
    const groupOrder = a.group.localeCompare(b.group);
    if (groupOrder) return groupOrder;
    if (a.free !== b.free) return a.free ? -1 : 1;
    return (b.scoreLog > a.scoreLog ? 1 : b.scoreLog < a.scoreLog ? -1 : 0) || a.name.localeCompare(b.name);
  });
  return { ranked, excluded: rows.filter(row => row.reason) };
}

export function formatGain(log10Ratio) {
  if (log10Ratio < 6) return `+${(Math.expm1(log10Ratio * Math.LN10) * 100).toLocaleString('ko-KR', { maximumSignificantDigits: 4 })}%`;
  return `약 ${formatLog(log10Ratio)}배`;
}
