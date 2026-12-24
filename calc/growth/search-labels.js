// Keep Korean queries and server IDs searchable alongside translated labels.
export function searchLabels(...labels) {
  const translated = globalThis.translateEnglish ? labels.map(globalThis.translateEnglish) : [];
  return [...labels, ...translated].join(' ').toLowerCase();
}
