const own = (object, key) => Object.hasOwn(object || {}, key);
const integer = n => Number.isSafeInteger(n) && n >= 0;

export function stateInputDefinitions(sources) {
  const field = (key, label, min = 0, max = Number.MAX_SAFE_INTEGER) => ({ key, label, min, max });
  return [
    { id: 'record:forge_level', name: '제련 레벨', section: '진행 상태', path: ['r', 'forge_level'], fields: [field('n', '현재 제련 레벨')] },
    { id: 'record:rank_max', name: '최고 랭크', section: '진행 상태', path: ['r', 'rank_max'], fields: [field('n', '달성한 최고 랭크')] },
    { id: 'record:codex_level', name: '금지된 코덱스', section: '진행 상태', path: ['r', 'codex_level'], fields: [field('n', '현재 코덱스 단계', 1, Math.max(...sources.archive.codex.map(row => row.Level)))] },
    ...sources.upgrades.beasts.map(row => ({ id: `beast:${row.Id}`, name: row.label || row.Name || String(row.Id), section: '신수', kind: 'beast', path: ['g', 'beast_list', String(row.Id)], fields: [field('n', '현재 신수 레벨', 1, 5), field('a', '각성 단계', 0, 5), field('b', '폭주 단계', 0, 5)] })),
    ...sources.additional.libraries.map(row => ({ id: `library:${row.Id}`, name: row.label || String(row.Id), section: '서재', kind: 'library', step: row.AddCount, path: ['g', 'book_levels', String(row.Id)], fields: [field('n', '채워진 서적 수'), field('c', '현재 구입한 수용량')] })),
    ...sources.direct.cosmicLab.map(row => ({ id: `research:${row.Id}`, name: `${row.label || row.Target} · ${row.Id > 300 ? '타임 스톤' : '타임 크리스탈'} 연구`, section: '시간 관리국 연구', kind: 'research', cap: row.UpgradeLevel, path: ['g', 'cosmic_lab_levels', String(row.Id)], fields: [field('n', '현재 연구 레벨', 0, row.UpgradeLevel)] })),
  ];
}

function read(snapshot, path) { return path.reduce((value, key) => value?.[key], snapshot); }
function valid(value, field) { return integer(value) && value >= field.min && value <= field.max; }

export function knownStateValue(snapshot, definition, field) {
  const entry = read(snapshot, definition.path);
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  if (definition.kind === 'research' && (own(entry, 'c') && entry.c !== definition.cap || own(entry, 'd'))) return null;
  if (own(entry, field.key)) return valid(entry[field.key], field) ? entry[field.key] : null;
  // Collect retains empty RecordValue.Of(n) entries; absent records stay unknown.
  if (definition.path[0] === 'r' && field.key === 'n' && Object.keys(entry).length === 0 && valid(0, field)) return 0;
  if (definition.kind === 'library' && field.key === 'n' && integer(entry.c) && entry.c > 0 && !own(entry, 'd')) return 0;
  if (definition.kind === 'research' && field.key === 'n' && entry.c === definition.cap) return 0; // Explicit verified Level cap proves omitted default zero.
  if (definition.kind === 'beast' && ['a', 'b'].includes(field.key) && integer(entry.n) && entry.n >= 1 && entry.n <= 5) return 0;
  return null;
}

export function applyStateInputs(profile, definitions, changes = []) {
  if (!profile?.snapshot || profile.snapshot.v !== 1) throw new Error('먼저 지원되는 공개 통계를 불러오세요.');
  const result = structuredClone(profile);
  const byId = new Map(definitions.map(row => [row.id, row]));
  const provenance = new Map();
  for (const change of changes) {
    const definition = byId.get(change.id);
    if (!definition || !['missing', 'override'].includes(change.mode) || !change.values || typeof change.values !== 'object' || Array.isArray(change.values)) throw new Error('지원하지 않는 상태 입력입니다.');
    const allowed = new Map(definition.fields.map(field => [field.key, field]));
    const entries = Object.entries(change.values);
    if (!entries.length) continue;
    for (const [key, raw] of entries) {
      const field = allowed.get(key);
      if (!field || (typeof raw !== 'number' && typeof raw !== 'string') || !/^\d+$/.test(String(raw).trim())) throw new Error(`${definition.name}: 0 이상의 정수를 입력하세요.`);
      const value = Number(raw);
      if (!valid(value, field)) throw new Error(`${definition.name} ${field.label}: ${field.min}~${field.max} 범위의 정수를 입력하세요.`);
      const original = knownStateValue(profile.snapshot, definition, field);
      if (change.mode !== 'override' && original !== null && original !== value) throw new Error(`${definition.name} ${field.label}: 조회된 값을 바꾸려면 직접 변경을 허용하세요.`);
      let parent = result.snapshot;
      for (const part of definition.path.slice(0, -1)) {
        if (!parent[part] || typeof parent[part] !== 'object' || Array.isArray(parent[part])) parent[part] = {};
        parent = parent[part];
      }
      const last = definition.path.at(-1);
      if (!parent[last] || typeof parent[last] !== 'object' || Array.isArray(parent[last])) parent[last] = {};
      parent[last][key] = value;
      if (definition.kind === 'research') {
        parent[last].c = definition.cap;
        delete parent[last].d;
      }
      const provenanceKey = `${definition.id}:${key}`;
      if (original === value) provenance.delete(provenanceKey);
      else provenance.set(provenanceKey, { contentId: definition.id, content: definition.name, field: field.label, key, value, original, source: '사용자 입력', ...(definition.kind === 'research' ? { cap: definition.cap, capSource: '검증된 마스터 연구 상한' } : {}) });
    }
    const entry = read(result.snapshot, definition.path);
    if (definition.kind === 'beast') {
      // A newly declared owned beast requires every state field explicitly; its
      // omitted awakening/surge must not silently acquire a zero default.
      const original = read(profile.snapshot, definition.path);
      const wasKnown = integer(original?.n) && original.n >= 1 && original.n <= 5;
      if (!wasKnown && definition.fields.some(field => !own(entry, field.key))) throw new Error('새로 입력하는 신수는 레벨·각성·폭주를 모두 입력하세요.');
      const values = definition.fields.map(field => knownStateValue(result.snapshot, definition, field));
      if (values.some(value => value === null) || values[2] > values[1]) throw new Error('신수 폭주 단계는 각성 단계를 넘을 수 없습니다. 레벨·각성·폭주를 확인하세요.');
    }
    if (definition.kind === 'library' && (!integer(entry.n) || !integer(entry.c) || entry.n > entry.c || entry.c % definition.step !== 0)) throw new Error(`서적 수와 수용량을 함께 확인하세요. 수용량은 ${definition.step}칸 단위이며 서적 수 이상이어야 합니다.`);
  }
  result.growthInputProvenance = [...provenance.values()];
  result.growthInputContext = { communityId: profile.communityId, snapshotAt: profile.snapshotAt, kind: provenance.size ? 'manual-supplemented-scenario' : 'original-snapshot' };
  return result;
}
