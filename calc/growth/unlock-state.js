// Missing sparse profile fields are unknown, never a negative completion flag.
function positiveMarker(snapshot, spec) {
  for (const [group, keys] of Object.entries(spec || {})) {
    const values = snapshot?.[group];
    if (Array.isArray(values) && keys.some(key => values.includes(key))) return group;
  }
  return null;
}

function readNumber(snapshot, path) {
  let value = snapshot;
  for (const key of path || []) value = value?.[key];
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

export function evaluateUnlocks(snapshot, data) {
  return (data?.contents || []).map(content => {
    const marker = positiveMarker(snapshot, content.snapshotKeys);
    const conditions = (content.conditions || []).map(condition => {
      const current = condition.kind === 'number' ? readNumber(snapshot, condition.path) : null;
      const target = condition.target;
      const known = current !== null && typeof target === 'number' && Number.isFinite(target);
      return {
        label: condition.label,
        status: !known ? 'unknown' : current >= target ? 'unlocked' : 'locked',
        current, target: known || typeof target === 'number' ? target : null,
        remaining: known ? Math.max(0, target - current) : null,
        source: condition.source,
      };
    });
    // Completion evidence wins over possibly stale prerequisite fields.
    const status = marker ? 'unlocked' : conditions.some(item => item.status === 'locked') ? 'locked' : 'unknown';
    const evidenceCondition = {
      label: marker ? `${marker === 'x' ? '확장' : '콘텐츠'} 완료 기록` : '활성화·완료 기록 확인',
      status: marker ? 'unlocked' : 'unknown',
      current: marker ? 1 : null, target: 1, remaining: marker ? 0 : null,
    };
    return {
      id: content.id, name: content.name, status,
      conditions: [...conditions, evidenceCondition],
      source: content.source, benefit: content.benefit,
      costKnown: false, note: content.note,
      prerequisitesMet: conditions.length > 0 && conditions.every(item => item.status === 'unlocked'),
      evidence: marker ? `snapshot.${marker}` : null,
    };
  });
}
