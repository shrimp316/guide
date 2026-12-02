import { getObjectiveTypes } from './objectives.js';
import { cosmicLabValue } from './direct-upgrades.js';

const integer = n => Number.isSafeInteger(n) && n >= 0;

// GetBonus 0x415f820 (direct-data.json.source.effect): the per-book factor is
// base^books, inverted for negative Bonus. For an ALREADY NONEMPTY library,
// ordinary-research and codex factors cancel when only book count changes.
// Activation at zero books is deliberately outside this model.
export function libraryFillGain(library, advanced, researchLevel, from, to) {
  if (!integer(from) || from < 1 || !integer(to) || to < from ||
      !integer(researchLevel) || researchLevel > advanced.UpgradeLevel ||
      advanced.ValueUpType !== 1 || advanced.Target !== library.Id) {
    throw new Error('서재 채우기 효과의 현재 상태를 확인할 수 없습니다.');
  }
  const extra = Math.trunc(cosmicLabValue(advanced, researchLevel));
  const base = 1 + library.Bonus * (1 + extra / 100) / 100;
  if (!Number.isFinite(base) || base <= 0 || !Number.isFinite(library.Bonus)) {
    throw new Error('서재의 권당 배율이 지원 범위를 벗어났습니다.');
  }
  return (to - from) * (library.Bonus < 0 ? -1 : 1) * Math.log10(base);
}

export function enableLibraryFillTracks(snapshot, libraries, direct, objective, tracks) {
  const excluded = [];
  if (!direct) return { count: 0, excluded };
  const types = getObjectiveTypes(objective);
  let count = 0;
  for (const library of libraries) {
    const matching = library.BonusType?.flatMap((type, i) => types.includes(type) ? [i] : []) || [];
    const track = tracks.get(library.Id);
    if (!matching.length || !track || track.current >= track.cap) continue;
    const reject = reason => excluded.push({ name: track.name, reason });
    if (track.current === 0) {
      reject('빈 서재의 첫 권 활성화 효과는 아직 계산하지 않습니다. 금서 선행 비용만 반영합니다.'); continue;
    }
    if (matching.some(i => !((library.ValueTypeList[i] === 3 && library.Bonus > 0) || (library.ValueTypeList[i] === 4 && library.Bonus < 0)))) {
      reject('서재의 해당 목표 배율 방식은 검증된 권당 모델과 일치하지 않습니다.'); continue;
    }
    const rows = (direct.cosmicLab || []).filter(row => row.Target === library.Id && row.Id > 300 && row.Id < 319);
    const advanced = rows.length === 1 ? rows[0] : null;
    const entry = advanced && snapshot.g?.cosmic_lab_levels?.[advanced.Id];
    const level = entry && Object.hasOwn(entry, 'n') ? entry.n : 0;
    if (!advanced || advanced.ValueUpType !== 1 || !entry || typeof entry !== 'object' || Array.isArray(entry) ||
        Object.hasOwn(entry, 'd') || Object.hasOwn(entry, 'c') && entry.c !== advanced.UpgradeLevel ||
        !Object.hasOwn(entry, 'n') && entry.c !== advanced.UpgradeLevel || !integer(level) || level > advanced.UpgradeLevel) {
      reject('서재 고급 연구의 현재 레벨·상한을 확인할 수 없어 서재 자체 상승량을 계산하지 않습니다.'); continue;
    }
    const rank = snapshot.r?.rank_max?.n;
    if (!integer(rank) || rank < library.UnlockRank) {
      reject(`서재 해금 랭크 ${library.UnlockRank} 충족 여부를 확인할 수 없습니다.`); continue;
    }
    try { libraryFillGain(library, advanced, level, track.current, track.current + 1); }
    catch (error) { reject(error.message); continue; }
    track.prerequisiteOnly = false;
    track.kind = 'upgrade';
    track.milestones = [...new Set([track.capacity, Math.min(track.cap, track.current + track.step), track.cap])].filter(n => n > track.current);
    track.gain = (from, to, state = {}) => {
      if (from < track.current || to > track.cap) throw new Error('서재 채우기 단계가 지원 범위를 벗어났습니다.');
      const research = state[`cosmic-library:${advanced.Id}`] ?? level;
      return matching.length * libraryFillGain(library, advanced, research, from, to);
    };
    track.note = `이미 채워진 서재의 권당 배율과 확인된 고급 연구 보정을 반영합니다. 서적 1권당 1칸, 수용량 ${track.step}칸 확장마다 프리즘 스톤 1개가 필요합니다. 서적 제작 대기열은 제련 작업량과 별도입니다.`;
    count++;
  }
  return { count, excluded };
}
