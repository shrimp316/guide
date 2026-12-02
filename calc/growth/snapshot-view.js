import { formatLog } from './engine.js';

// JsonProperty aliases and native Log10 are verified in decoder/field-aliases.json.
// BigNumber's magnitude is in groups of THREE decimal digits.
export function bigNumberLog10(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (!Object.hasOwn(value, 'c') || typeof value.c !== 'number' || !Number.isFinite(value.c)) return null;
  const magnitude = value.m ?? 0;
  if (!Number.isSafeInteger(magnitude) || Math.abs(magnitude) > 2147483647) return null;
  if (value.c === 0) return -Infinity;
  return Math.log10(Math.abs(value.c)) + 3 * magnitude;
}

export function formatSnapshotValue(value) {
  if (value === undefined || value === null) return '미제공';
  if (typeof value === 'number') return Number.isFinite(value) ? value.toLocaleString('ko-KR', { maximumSignificantDigits: 8 }) : '표시 불가';
  if (typeof value === 'boolean') return value ? '완료' : '미완료';
  if (typeof value === 'string') return value;
  const log = bigNumberLog10(value);
  if (log !== null) return `${value.c < 0 ? '-' : ''}${formatLog(log)}`;
  return JSON.stringify(value);
}

export function itemValue(item) {
  const values = [];
  if (Object.hasOwn(item, 'n')) values.push(formatSnapshotValue(item.n));
  if (Object.hasOwn(item, 'w')) values.push(formatSnapshotValue(item.w));
  if (Object.hasOwn(item, 'd')) values.push(`완료 상태: ${formatSnapshotValue(item.d)}`);
  return values.length ? values.join(' / ') : '미제공';
}

export function extraItemValues(item, excludedKeys = ['n', 'w', 'c', 'd']) {
  return Object.entries(item).filter(([key]) => !excludedKeys.includes(key))
    .map(([key, value]) => `${key}: ${formatSnapshotValue(value)}`).join(' · ') || '—';
}

export function snapshotCounts(snapshot) {
  return { currencies: Object.keys(snapshot.c).length, bonuses: Object.keys(snapshot.b).length,
    records: Object.keys(snapshot.r).length, groups: Object.keys(snapshot.g).length,
    items: Object.values(snapshot.g).reduce((sum, items) => sum + Object.keys(items).length, 0) };
}
