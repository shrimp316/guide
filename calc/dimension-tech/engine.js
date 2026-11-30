import initBrotli, { decompress } from './vendor/package/pkg.web/brotli_wasm.js';

let data;
let byId = new Map();
let edges = new Map();
let codecPromise;
export const SAMPLE_CODE = '[100] Dimensional Tech : 메인 (*DT*CweA7/18//8/+L//P/j/8/8/Aw==*)';

export async function loadData(source) {
  if (data && !source) return data;
  data = source || await fetch(new URL('./data.json', import.meta.url)).then(r => {
    if (!r.ok) throw new Error('기술 데이터를 불러오지 못했습니다.');
    return r.json();
  });
  byId = new Map(data.nodes.map(n => [n.id, n]));
  const positions = new Map(data.nodes.map(n => [`${n.x},${n.y}`, n]));
  edges = new Map(data.nodes.map(n => [n.id, [
    ['left', -1, 0], ['right', 1, 0], ['up', 0, -1], ['down', 0, 1],
  ].filter(([dir]) => n[dir]).map(([, dx, dy]) => positions.get(`${n.x + dx},${n.y + dy}`))
    .filter(other => other && other.circle > 0).map(other => other.id)]));
  return data;
}

export async function initCodec(bytes) {
  codecPromise ||= initBrotli(bytes || new URL('./vendor/package/pkg.web/brotli_wasm_bg.wasm', import.meta.url));
  return codecPromise;
}

function requireData() {
  if (!data) throw new Error('loadData()를 먼저 실행하세요.');
}

function cleanIds(ids) {
  return [...new Set(Array.from(ids, Number))].filter(id => id !== 16001);
}

export function validateSelection(ids, budget = 100) {
  requireData();
  const selected = cleanIds(ids);
  const unknownIds = selected.filter(id => !byId.has(id));
  const remaining = new Set(selected.filter(id => byId.has(id)));
  const active = new Set();
  const activationOrder = [];
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of remaining) {
      const node = byId.get(id);
      if (node.expansion && active.size < data.metadata.expansionThreshold) continue;
      const isRoot = node.circle === 1 && node.number % 2 === 1;
      if (!isRoot && ![...active].some(a => edges.get(a).includes(id))) continue;
      remaining.delete(id);
      active.add(id);
      activationOrder.push(id);
      changed = true;
    }
  }
  const unreachableIds = [...remaining];
  const expansionBlockedIds = unreachableIds.filter(id => byId.get(id).expansion && active.size < data.metadata.expansionThreshold);
  const limit = Math.max(0, Math.min(100, Number(budget) || 0));
  const overBudget = selected.length > limit;
  const messages = [];
  if (unknownIds.length) messages.push(`알 수 없는 기술 ${unknownIds.length}개가 있습니다.`);
  if (overBudget) messages.push(`포인트가 ${selected.length - limit}개 초과되었습니다.`);
  if (expansionBlockedIds.length) messages.push('확장 기술은 먼저 24개의 기술을 활성화해야 합니다.');
  if (unreachableIds.some(id => !expansionBlockedIds.includes(id))) messages.push('중앙에서 연결되지 않거나 선행 기술을 활성화할 수 없는 노드가 있습니다.');
  return { valid: !unknownIds.length && !unreachableIds.length && !overBudget,
    count: selected.length, reachableIds: [...active], unreachableIds, expansionBlockedIds,
    overBudget, unknownIds, messages, activationOrder };
}

export function suggestPath(ids, targetId, budget = 100) {
  requireData();
  const selected = cleanIds(ids);
  const selectedSet = new Set(selected);
  targetId = Number(targetId);
  if (!byId.has(targetId) || targetId === 16001) return { ids: selected, addedIds: [], cost: 0, valid: false, message: '선택할 수 없는 노드입니다.' };
  if (selectedSet.has(targetId)) return { ids: selected, addedIds: [], cost: 0, valid: true, message: '' };
  const base = validateSelection(selected, budget);
  const candidates = data.nodes.filter(n => n.circle === 1 && n.number % 2 === 1).map(n => n.id);
  const queue = [...base.reachableIds, ...candidates].map(id => ({ id, added: selectedSet.has(id) ? [] : [id] }));
  const best = new Map();
  while (queue.length) {
    queue.sort((a, b) => a.added.length - b.added.length);
    const state = queue.shift();
    if (best.has(state.id) && best.get(state.id) <= state.added.length) continue;
    best.set(state.id, state.added.length);
    if (state.id === targetId) {
      const resultIds = [...new Set([...selected, ...state.added])];
      const result = validateSelection(resultIds, budget);
      return { ids: resultIds, addedIds: state.added, cost: state.added.length, valid: result.valid, message: result.messages.join(' ') };
    }
    for (const nextId of edges.get(state.id) || []) {
      const next = byId.get(nextId);
      if (next.expansion && base.reachableIds.length + state.added.length < 24) continue;
      const added = selectedSet.has(nextId) || state.added.includes(nextId) ? state.added : [...state.added, nextId];
      if (selected.length + added.length <= budget) queue.push({ id: nextId, added });
    }
  }
  return { ids: selected, addedIds: [], cost: 0, valid: false,
    message: byId.get(targetId).expansion && base.reachableIds.length < 24 ? '확장 기술을 선택하기 전에 일반 기술 24개를 활성화하세요.' : '남은 포인트 안에서 연결 경로를 찾지 못했습니다.' };
}

export function buildMask(ids) {
  requireData();
  const raw = new Uint8Array(15);
  for (const id of cleanIds(ids)) {
    const node = byId.get(id);
    if (!node) throw new Error(`알 수 없는 기술 ID: ${id}`);
    const index = node.circle * (node.circle - 1) / 2 + Math.floor((node.number - 1) / 8);
    raw[index] |= 1 << ((node.number - 1) % 8);
  }
  return raw;
}

export async function encodeCode(ids, name = '프리셋') {
  await loadData();
  const raw = buildMask(ids);
  // Valid Brotli stream containing one 15-byte uncompressed meta-block.
  // This encodes the exact game bitmap and avoids platform-dependent compression.
  const compressed = new Uint8Array(19);
  compressed.set([0x0b, 0x07, 0x80]);
  compressed.set(raw, 3);
  compressed[18] = 0x03;
  const token = `*DT*${btoa(String.fromCharCode(...compressed))}*`;
  return `[${cleanIds(ids).length}] Dimensional Tech : ${String(name).replace(/[\r\n]/g, ' ').slice(0, 80)} (${token})`;
}

export async function decodeCode(text) {
  await loadData();
  text = String(text);
  if (text.length > 16384) throw new Error('코드가 너무 깁니다. 차원 기술 코드만 붙여 넣으세요.');
  const match = /.*\(?\*DT\*(?<data>[a-zA-Z0-9\+/=]+)\*\)?/.exec(text);
  if (!match) throw new Error('*DT*로 시작하는 차원 기술 코드를 찾지 못했습니다.');
  let raw;
  try {
    const compressed = Uint8Array.from(atob(match.groups.data), c => c.charCodeAt(0));
    await initCodec();
    raw = decompress(compressed);
  } catch {
    throw new Error('코드가 손상되었거나 올바른 Brotli/Base64 형식이 아닙니다.');
  }
  // Canonical exports are 15 bytes. Legacy shorter payloads are zero-padded by
  // the game's parser; bytes after 15 are ignored there. The studio is stricter.
  if (raw.length !== 15) throw new Error(`지원하는 코드의 원본 길이는 15바이트입니다. 현재 ${raw.length}바이트입니다.`);
  const ids = data.nodes.filter(n => n.circle > 0 && raw[n.circle * (n.circle - 1) / 2 + Math.floor((n.number - 1) / 8)] & (1 << ((n.number - 1) % 8))).map(n => n.id).sort((a, b) => a - b);
  const name = /:\s*(.*?)\s*\(\*DT\*/.exec(text)?.[1] || '';
  return { ids, name, count: ids.length, raw: [...raw].map(b => b.toString(16).padStart(2, '0')).join(''), token: `*DT*${match.groups.data}*` };
}
