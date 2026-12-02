// Fixed, one-time Forbidden Book bonuses from the current APK's MasterLibrary.
// Required books are expanded through archive preparation recipes by the caller.
// Their separate librarian production queue is outside forge workload.
import { getObjectiveTypes } from './objectives.js';
import { enableLibraryFillTracks } from './library-upgrades.js';
import { profileCurrentLevel } from './profile-growth-state.js';
const nonnegativeInt = n => Number.isSafeInteger(n) && n >= 0;

export function buildAdditionalTracks(snapshot, data, objectiveId = 'power', { codexTrack, directData } = {}) {
  const types = getObjectiveTypes(objectiveId);
  const tracks = [], excluded = [], blockedTargets = [];
  const owned = snapshot?.g?.forbidden_books;
  const levels = snapshot?.g?.book_levels;
  const currentBooks = id => profileCurrentLevel(snapshot,'book_levels',id);
  const rank = snapshot?.r?.rank_max?.n;
  const books = data?.forbiddenBooks;
  if (snapshot?.v !== 1 || !owned || !levels || !Array.isArray(books) || !nonnegativeInt(rank)) {
    return { tracks, blockedTargets: [{ id: 'forbidden', name: '금서', status: 'unknown', conditions: [], reason: '금서·서재·최고 랭크 통계가 없습니다.' }], excluded: [{ name: '금서', reason: '금서·서재·최고 랭크 통계 또는 계산 데이터가 없어 제작 조건을 확인할 수 없습니다.' }], coverage: '금서 조건 미확인', assumptions: [] };
  }
  const codex = snapshot?.r?.codex_level?.n;
  const canAdvanceCodex = codexTrack?.id === 'archive:codex' && codexTrack.current === codex && nonnegativeInt(codexTrack.cap);
  const libraryTracks = new Map(), acceptedBooks = [];
  for (const row of data.libraries || []) {
    const current = currentBooks(row.Id), capacity = levels[row.Id]?.c, step = row.AddCount;
    if (!nonnegativeInt(current) || !nonnegativeInt(capacity) || current > capacity || !nonnegativeInt(step) || step === 0 || capacity % step !== 0 || !nonnegativeInt(row.MaxCount) || row.MaxCount % step !== 0) continue;
    const cap = nonnegativeInt(codex) ? row.MaxCount + step * Math.max((canAdvanceCodex ? codexTrack.cap : codex) - 1, 0) : capacity;
    if (!Number.isSafeInteger(cap) || cap < capacity) continue;
    const id = `library-fill:${row.Id}`;
    libraryTracks.set(row.Id, {
      id, name: `${row.label || row.Id} · 서재 채우기`, family: '서재', current, cap, capacity, step, baseCap: row.MaxCount,
      prerequisiteOnly: true, kind: 'unlock', milestones: [],
      prerequisites(to, state = {}) {
        const needed = 1 + Math.ceil(Math.max(0, to - row.MaxCount) / step);
        return canAdvanceCodex && needed > (state[codexTrack.id] ?? codex) ? [{ id: codexTrack.id, to: needed }] : [];
      },
      available(state = {}) {
        const simulatedCodex = canAdvanceCodex ? (state[codexTrack.id] ?? codex) : codex;
        const allowed = nonnegativeInt(simulatedCodex) ? row.MaxCount + step * Math.max(simulatedCodex - 1, 0) : capacity;
        return (state[id] ?? current) <= allowed || '서재 수용량에 필요한 코덱스 단계가 부족합니다.';
      },
      cost(from, to) {
        if (!nonnegativeInt(from) || !nonnegativeInt(to) || from < current || to < from || to > cap) throw new Error('서재 채우기 범위를 확인할 수 없습니다.');
        const stones = Math.ceil(Math.max(to, capacity) / step) - Math.ceil(Math.max(from, capacity) / step);
        return { '32:0': to - from, ...(stones ? { '114:0': stones } : {}) };
      },
      gain: () => 0,
      unlocks(from, to, state = {}) {
        return acceptedBooks.filter(book => {
          if (!book.requiredLibraryIds.includes(row.Id) || state[`forbidden:${book.Id}`] === 1) return false;
          const other = book.requiredLibraryIds.filter(key => key !== row.Id).reduce((sum, key) => sum + (state[`library-fill:${key}`] ?? currentBooks(key)), 0);
          return other + from < book.NeedLibrary && other + to >= book.NeedLibrary;
        }).map(book => `${book.label || book.Id} 금서의 서재 조건 충족`);
      },
      note: `서적 1권당 1칸을 채우며, 수용량 ${step}칸 확장마다 프리즘 스톤 1개가 필요합니다. 서재 자체 보너스와 서적 제작 시간은 상승치·제련 시간에서 제외합니다.`,
    });
  }
  const libraryEffects = enableLibraryFillTracks(snapshot, data.libraries || [], directData, objectiveId, libraryTracks);
  excluded.push(...libraryEffects.excluded);
  const filled = (id, state) => state[`library-fill:${id}`] ?? currentBooks(id);
  // All current master libraries add 25 slots per stone. Use already purchased
  // slots first, then largest equal-cost capacity steps, preserving simulated fills.
  function dependencies(row, state = {}) {
    let missing = row.NeedLibrary - row.requiredLibraryIds.reduce((sum, id) => sum + filled(id, state), 0);
    if (missing <= 0) return [];
    const slots = row.requiredLibraryIds.map(id => libraryTracks.get(id)).filter(Boolean).map(track => ({ track, start: filled(Number(track.id.split(':')[1]), state), to: filled(Number(track.id.split(':')[1]), state) }));
    for (const slot of slots) {
      const purchased = Math.min(slot.track.cap, Math.ceil(Math.max(slot.track.capacity, slot.to) / slot.track.step) * slot.track.step);
      const add = Math.min(missing, purchased - slot.to);
      slot.to += add; missing -= add;
    }
    slots.sort((a, b) => b.track.step - a.track.step || a.track.id.localeCompare(b.track.id));
    const currentCodex = canAdvanceCodex ? state[codexTrack.id] ?? codex : codex;
    const tiers = canAdvanceCodex ? Array.from({ length: codexTrack.cap - currentCodex + 1 }, (_, i) => currentCodex + i) : [null];
    for (const tier of tiers) for (const slot of slots) {
      // Use all space permitted by the current codex before buying a new tier.
      const allowed = tier === null ? slot.track.cap : Math.min(slot.track.cap, slot.track.baseCap + slot.track.step * Math.max(tier - 1, 0));
      const add = Math.min(missing, Math.max(0, allowed - slot.to));
      slot.to += add; missing -= add;
    }
    if (missing > 0) throw new Error('현재 서재 수용량과 코덱스 단계로 필요한 서적 수를 채울 수 없습니다.');
    return slots.filter(slot => slot.to > slot.start).map(slot => ({ id: slot.track.id, to: slot.to }));
  }
  function blocked(row, reason, status = 'unknown') {
    const name = row.label || String(row.Id);
    excluded.push({ name, reason });
    blockedTargets.push({ id: `forbidden:${row.Id}`, name, status, conditions: [`최고 랭크 ${row.requiredRank}`, `관련 서재 합계 ${row.NeedLibrary}권`], reason });
  }
  let ownedCount = 0, relevant = 0;
  for (const row of books) {
    const name = row.label || String(row.Id);
    // This group alone is an owned set: native IsForbiddenBookCreated -> Done.
    // Its false/default ItemValue is empty and omitted from the sparse snapshot.
    if (owned[row.Id]?.d === true) { ownedCount++; continue; }
    const indices = row.BonusType.flatMap((value, index) => types.includes(value) ? [index] : []);
    if (!indices.length) continue;
    relevant++;
    if (owned[row.Id] && owned[row.Id].d !== false) { excluded.push({ name, reason: '금서 보유 여부를 확인할 수 없습니다.' }); continue; }
    let gain = 0;
    let valid = true;
    for (const index of indices) {
      const vt = row.ValueTypeList[index]; const value = row.Value[index];
      // A divide bonus improves only a reduction objective; never count HP
      // reduction again in the weapon-damage objective.
      const supported = (vt === 3 && !['rank', 'brick'].includes(objectiveId)) || (vt === 4 && ['rank', 'brick'].includes(objectiveId));
      if (!supported || !Number.isFinite(value) || value <= 1) { valid = false; break; }
      gain += Math.log10(value);
    }
    if (!valid) { excluded.push({ name, reason: '이 금서의 해당 목표 효과는 고정 곱셈·나눗셈 모델로 계산할 수 없습니다.' }); continue; }
    const required = row.requiredLibraryIds;
    if (!Array.isArray(required) || !required.length || required.some(id => !nonnegativeInt(currentBooks(id)))) {
      blocked(row, '필요한 서재의 채워진 서적 수가 통계에 없어 선행 조건을 확인할 수 없습니다.'); continue;
    }
    const count = required.reduce((sum, id) => sum + currentBooks(id), 0);
    if (!nonnegativeInt(row.requiredRank) || rank < row.requiredRank) {
      blocked(row, `해금 랭크 ${row.requiredRank}가 필요합니다. 랭크 상승 경로는 아직 계산하지 않습니다.`, nonnegativeInt(row.requiredRank) ? 'locked' : 'unknown'); continue;
    }
    if (!nonnegativeInt(row.NeedLibrary)) { blocked(row, '필요한 서재 수량을 확인할 수 없습니다.'); continue; }
    try { dependencies(row); } catch {
      const unknown = !nonnegativeInt(codex) || required.some(id => !libraryTracks.has(id));
      blocked(row, unknown ? `관련 서재 ${count} / ${row.NeedLibrary}권. 서재 수용량·코덱스 통계가 부족해 선행 비용을 계산할 수 없습니다.` : `관련 서재 ${count} / ${row.NeedLibrary}권. 현재 코덱스 단계의 최대 수용량이 부족하며 코덱스 강화 비용은 미지원입니다.`, unknown ? 'unknown' : 'locked'); continue;
    }
    if (!nonnegativeInt(row.CostBook) || !nonnegativeInt(row.CostScroll) || row.CostScroll === 0) {
      excluded.push({ name, reason: '제련 재료 비용을 확인할 수 없습니다.' }); continue;
    }
    acceptedBooks.push(row);
    tracks.push({
      id: `forbidden:${row.Id}`, name: `${name} · 금서 제작`, family: '금서', current: 0, cap: 1, milestones: [1],
      kind: 'upgrade', rewardMilestones: [{ level: 1, label: `${name} 고정 배율 보너스` }],
      prerequisites: (_to, state) => dependencies(row, state),
      available: (state = {}) => required.reduce((sum, id) => sum + filled(id, state), 0) >= row.NeedLibrary || '관련 서재를 먼저 채워야 합니다.',
      cost(from, to) {
        if (from !== 0 || to !== 1) throw new Error('금서는 한 번만 제작할 수 있습니다.');
        return { '32:0': row.CostBook, '31:1': row.CostScroll };
      },
      gain(from, to) { return from === 0 && to === 1 ? gain : 0; },
      note: `관련 서재 ${count} / ${row.NeedLibrary}권${count >= row.NeedLibrary ? ' 충족' : ' → 부족한 서재를 채운 뒤 제작'}. 제작에 서적 ${row.CostBook}권과 황금 두루마리 ${row.CostScroll}개가 필요하며 선행 서재 비용은 별도 합산합니다. 확인된 기존 서재의 상승 효과만 함께 반영하며 서적 제작 시간은 별도 표시합니다.`,
    });
  }
  const bookCount = tracks.length;
  const usedLibraries = new Set(acceptedBooks.flatMap(row => row.requiredLibraryIds));
  tracks.push(...[...libraryTracks].filter(([id, track]) => usedLibraries.has(id) || !track.prerequisiteOnly).map(([, track]) => track));
  return { tracks, excluded, blockedTargets, coverage: `금서 ${ownedCount} / ${books.length}권 보유 · 미보유 목표 관련 ${relevant}권 · 선행 경로 계산 가능 ${bookCount}권 · 기존 서재 직접 강화 ${libraryEffects.count}개`,
    assumptions: ['금서는 공개 통계의 보유 목록과 서재에 채워진 서적 수로 제작 조건을 확인합니다. 서적 재고는 차감하지 않습니다. 서적 제작 재료는 사서 제작식으로 환산하며 제작 대기열 작업량은 제련 시간과 별도로 표시합니다.', '서재 선행 경로는 서적 1권당 1칸, 수용량 확장 1회당 프리즘 스톤 1개를 합산하고 이미 채운 서재와 확장한 공간은 다음 목표에 재사용합니다.', '금서 효과는 선택한 보너스의 고정 배율만 계산합니다. 이미 채워졌고 고급 연구 현재 레벨이 확인된 서재만 자체 상승량을 반영합니다. 빈 서재의 첫 권 활성화와 확인되지 않은 서재 효과는 제외합니다. 검증한 코덱스 강화는 선행 경로에 연결하며 랭크 강화 경로는 계산하지 않습니다.'] };
}
