import { GROWTH_OBJECTIVES } from './objectives.js';
import { logValue } from './engine.js';
import { bigNumberLog10 } from './snapshot-view.js';
import { PROFILE_BONUS_KEYS as bonusKeys } from './profile-bonuses.js';
import { quoteGemCandidate } from './gem-comparison.js';

const own = (object, key) => Object.hasOwn(object || {}, key);
const integer = value => Number.isSafeInteger(value) && value >= 0;
const decreases = new Set([71, 200, 201, 202, 204]);
const production = new Set([1, 300, 310, 311, 320, 330, 340, 343, 345, 350, 356, 360, 361, 362, 363, 364, 527, 528, 530, 540, 541, 542, 553, 711]);
const typeLabels = {
  1: '골드 획득량', 2: '파워', 10: '총알 장전', 11: '최대 총알', 21: '기본 발사대 속도',
  30: '모든 무기 대미지', 31: '모든 무기 발사 속도', 50: '치명타 확률', 51: '치명타 대미지',
  52: '슈퍼 치명타 확률', 53: '슈퍼 치명타 대미지', 60: '더블샷 확률', 70: '무기 강화 효과',
  71: '무기 비용 감소', 101: '탭 버프 효과', 102: '탭 버프 상한', 110: '황금 벽돌 확률',
  111: '다이아몬드 벽돌 확률', 112: '룬 획득 확률', 200: '벽돌 내구도 감소', 201: '연구 비용 감소',
  202: '랭크 요구 파워 감소', 204: '신수 생명력 감소', 300: '영혼 획득량', 310: '채굴 속도',
  311: '채굴 저장 시간', 320: '과학 포인트', 330: '제련 속도', 340: '에테르', 343: '타키온',
  345: '차원 연료', 350: '차원 에너지', 356: '붕괴 포인트', 360: '아티팩트 추가 드랍',
  361: '지도 추가 드랍', 362: '유적 추가 드랍', 363: '라그랑주 추가 드랍', 364: '두루마리 추가 드랍',
  370: '전투 생명력', 371: '전투 공격력', 372: '전투 능력치', 527: '계시', 528: '운명 에너지',
  530: '양자 포인트', 540: '룬 소각 속도', 541: '룬 최대 투입량', 542: '종말의 재 생산량',
  553: '스텔라 에너지', 711: '코스믹 다이얼',
};
const array = value => Array.isArray(value) ? value : [value];
function actionTypes(action) {
  if (action.kind === 'epicWeapon') return [30];
  if (['ash', 'merge'].includes(action.kind)) return [...array(action.equipment.Type), action.equipment.LegendType, action.equipment.MysticType];
  return action.row.TypeList;
}
export function specObjectives(data) {
  const types = [...new Set(data.actions.flatMap(actionTypes))].filter(Number.isInteger).sort((a, b) => a - b);
  return [...GROWTH_OBJECTIVES, ...types.map(type => ({ id: `stat:${type}`, label: typeLabels[type] || `보너스 ${type}`, types: [type] }))];
}
function levelValue(item, cap) {
  if (!item || typeof item !== 'object' || Array.isArray(item) || own(item, 'd') || own(item, 'c') && item.c !== cap) return null;
  // An explicit current level does not require a redundant cap packet. Only
  // the omitted-zero representation needs the verified Level cap witness.
  if (!own(item, 'n') && item.c !== cap) return null;
  const level = own(item, 'n') ? item.n : 0;
  return integer(level) && level <= cap ? level : null;
}
function numberInput(value, label, { min = 0, max = Number.MAX_SAFE_INTEGER, whole = false } = {}) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const text = String(value).trim();
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) throw new Error(`${label}: 0 이상의 숫자를 입력하세요.`);
  const number = Number(text);
  if (!Number.isFinite(number) || number < min || number > max || whole && !integer(number)) throw new Error(`${label}: ${min}~${max} 범위를 확인하세요.`);
  return number;
}
function fromLog(log) {
  if (log === -Infinity) return '0';
  if (!Number.isFinite(log) || Math.abs(log) > 1000000) throw new Error('비용 계산 범위를 벗어났습니다.');
  if (log >= -3 && log < 12) return String(Number((10 ** log).toPrecision(14)));
  const exponent = Math.floor(log);
  return `${10 ** (log - exponent)}e${exponent}`;
}
function cost(resource, amountLog10) { return { resource, amountLog10, amount: fromLog(amountLog10) }; }
export function upgradeValue(row, index, level) {
  const base = row.ValueList[index] ?? row.ValueList[0], increment = row.ValueUpList[index] ?? row.ValueUpList[0];
  if (![base, increment].every(Number.isFinite)) throw new Error('효과 원본이 불완전합니다.');
  if (row.ValueUpType === 3) return base * increment ** level;
  if (row.ValueUpType === 4) return base / increment ** level;
  if (row.ValueUpType === 1) return base + increment * level;
  throw new Error('효과 증가 방식을 확인해야 합니다.');
}
export function nextUpgradeCost(row, level, kind = 'common') {
  const base = logValue(row.Cost);
  if (base === null) throw new Error('비용 원본이 없습니다.');
  let log;
  if ([3, 4].includes(row.CostUpType)) {
    if (!(row.CostUp > 0)) throw new Error('비용 증가율을 확인해야 합니다.');
    log = base + (row.CostUpType === 3 ? 1 : -1) * level * Math.log10(row.CostUp);
  } else if (row.CostUpType === 1) {
    if (row.CostUp < 0) throw new Error('음수 비용 증가율은 지원하지 않습니다.');
    log = addLogs(base, row.CostUp && level ? Math.log10(row.CostUp) + Math.log10(level) : -Infinity);
  } else throw new Error('비용 증가 방식을 확인해야 합니다.');
  log = Math.max(0, log);
  if (kind === 'epic') {
    if (log > 15) throw new Error('보석 정수 비용의 정확한 표현 범위를 넘었습니다.');
    const value = 10 ** log, lower = Math.floor(value), fraction = value - lower;
    const rounded = Math.abs(fraction - 0.5) < 1e-10 ? lower + lower % 2 : Math.round(value);
    return Math.log10(Math.max(1, rounded));
  }
  // CommonUpgradeCost clamps the complete one-purchase quote, not each term.
  return log < 3 ? Math.log10(Math.max(1, Math.trunc(10 ** log + 1e-10))) : log;
}
function factor(value, valueType) {
  if (valueType === 2) return 1 + value / 100;
  if (valueType === 3) return value;
  if (valueType === 4) return 1 / value;
  throw new Error('가산 효과에는 현재 전체 기준값이 필요합니다.');
}
function ratio(before, after, type) {
  if (!(before > 0) || !(after > 0) || !Number.isFinite(before) || !Number.isFinite(after)) throw new Error('효과 배율이 지원 범위를 벗어났습니다.');
  return (decreases.has(type) ? -1 : 1) * Math.log1p((after - before) / before) / Math.LN10;
}
// The enum spells these Legendary*, while master value fields spell Legend*.
const gradeField = (grade, gradeNames) => `Value${String(gradeNames[grade]).replace(/^Legendary/, 'Legend')}`;
function parseGrades(text, equipment, gradeNames) {
  if (text === null || text === undefined || String(text).trim() === '') return null;
  if (String(text).trim() === '0') return [];
  const grades = [], used = new Set();
  for (const pair of String(text).split(',')) {
    const match = /^\s*(\d+)\s*:\s*(\d+)\s*$/.exec(pair);
    if (!match) throw new Error('장착 구성은 등급:개수 형식으로 입력하세요. 예: 8:2,11:1. 미장착은 0입니다.');
    const grade = Number(match[1]), count = Number(match[2]);
    if (!gradeNames[grade] || !own(equipment, gradeField(grade, gradeNames)) || !integer(count) || !count || used.has(grade)) throw new Error('장착 등급·개수를 확인하세요. 중복 등급은 합쳐 입력하세요.');
    used.add(grade); grades.push({ grade, count });
  }
  if (grades.reduce((sum, row) => sum + row.count, 0) > 9) throw new Error('장착 개수는 확인된 최대 9슬롯 이하여야 합니다.');
  return grades;
}

// ProfileStatistics exports nine slot grades, not inventory quantities.
// Native slot collectors 0x4b70fc4 / 0x4b70e5c: -1 locked, 0 open-empty.
export function snapshotEquipmentSlots(snapshot, equipment, gradeNames) {
  if (snapshot?.v !== 1) return null;
  const group = equipment.Id < 20000 ? 'mystic_items' : 'system_items';
  const slots = snapshot.g?.[group]?.[equipment.Id]?.g;
  if (!Array.isArray(slots) || slots.length !== 9 || slots.some(grade => !Number.isInteger(grade)
    || grade < -1 || grade > 13 || grade > 0 && (!gradeNames[grade] || !own(equipment, gradeField(grade, gradeNames))))) return null;
  const counts = new Map();
  for (const grade of slots) if (grade > 0) counts.set(grade, (counts.get(grade) || 0) + 1);
  return {
    configuration: [...counts].sort(([a], [b]) => a - b).map(([grade, count]) => `${grade}:${count}`).join(',') || '0',
    emptySlots: slots.filter(grade => grade === 0).length,
    lockedSlots: slots.filter(grade => grade === -1).length,
  };
}

// The caller counts only unequipped copies. This is total consumption, not an
// extra count to add to a separately consumed main item (0x3b7185c).
export function mergeRequirements(action, grade) {
  if (!integer(grade) || grade < (action.row.Id < 20000 ? 1 : 3) || grade > 12) throw new Error('합성할 원본 등급을 확인하세요.');
  const amount = grade < 7 ? 3 : grade === 11 || grade === 12 ? 1 : 2;
  const prefix = action.row.Id < 20000 ? 'artifact' : 'gear';
  const requirements = [cost(`${prefix}:${action.row.Id}:${grade}`, Math.log10(amount))];
  const s = action.mergeSetting;
  const extra = [];
  if (grade === 7) extra.push(['109:0', s.MergeEpicPlus]);
  if (grade === 8) extra.push(['109:0', s.MergeLegend]);
  if (grade === 9) extra.push(['109:0', s.MergeLegendPlus]);
  if (grade === 10) extra.push(['114:0', s.MergeLegendPlus2]);
  if (grade === 11) extra.push(['114:0', s.MergeMysticPrism], ['116:0', s.MergeMysticToken]);
  if (grade === 12) extra.push(['114:0', s.MergeMysticPlusPrism], ['116:0', s.MergeMysticPlusToken]);
  for (const [resource, count] of extra) {
    if (!integer(count)) throw new Error('합성 추가 재료가 확인되지 않았습니다.');
    if (count) requirements.push(cost(resource, Math.log10(count)));
  }
  return requirements;
}

function equipmentEffects(equipment, grades, gradeNames) {
  const result = array(equipment.Type).map((type, index) => ({ type, valueType: array(equipment.ValueType)[index],
    raw: grades.reduce((sum, g) => sum + g.count * array(equipment[gradeField(g.grade, gradeNames)])[index], 0) }));
  result.push({ type: equipment.LegendType, valueType: equipment.LegendValueType, raw: grades.filter(g => g.grade >= 8).reduce((sum, g) => sum + g.count * equipment.LegendValue, 0) });
  result.push({ type: equipment.MysticType, valueType: equipment.MysticValueType, raw: grades.filter(g => g.grade >= 11).reduce((sum, g) => sum + g.count * equipment.MysticValue, 0) });
  return result;
}

export function buildSpecEfficiency(snapshot, data, { objective = 'power', inputs = {} } = {}) {
  const objectives = specObjectives(data);
  const target = objectives.find(row => row.id === objective);
  if (!target) throw new Error('비교 목표를 확인하세요.');
  const candidates = [], blocked = [], completed = [], inputDefinitions = [];
  const validSnapshot = snapshot?.v === 1;
  const epicRows = new Map(data.actions.filter(action => action.kind === 'epic').map(action => [action.row.Id, action]));
  const objectiveTypes = target.types;
  const trackedTypes = new Set([...objectiveTypes,...production,71,201,
    ...Object.values(inputs).flatMap(values=>Object.keys(values||{}).filter(key=>/^currentStat:\d+$/.test(key)).map(key=>Number(key.split(':')[1])))]);
  for (const action of data.actions) {
    if (!actionTypes(action).some(type => objectiveTypes.includes(type))) continue;
    const { row, kind } = action, values = inputs[action.id] || {};
    const name = kind === 'eternity' ? `영원의 함 ${row.Id}` : `${row.label}${kind === 'common' ? ` · ${row.Id}` : ''}`;
    const base = { id: action.id, name, family: action.family, contentId: action.contentId, objective, source: { record: row.recordKey, native: data.source.native }, stateProvenance: [] };
    const fields = [], missing = [];
    const field = (key, label, automatic = null, options = {}) => {
      const auto=automatic!==null&&automatic!==undefined;
      const entered = !auto&&(own(inputs.__shared,key)||own(values,key)), raw = auto?automatic:own(inputs.__shared,key)?inputs.__shared[key]:values[key];
      const type = options.type || 'number';
      let value = raw;
      try {
        if (type === 'boolean') { if (raw !== null && raw !== undefined && typeof raw !== 'boolean') throw new Error(`${label}: 예 또는 아니오로 확인하세요.`); }
        else if (type === 'number') value = numberInput(raw, label, options);
        else if (raw === undefined || raw === null || String(raw).trim() === '') value = null;
      } catch (error) {
        fields.push({ key, label, type, ...options, value: raw, source: entered ? '사용자입력' : '공개통계', required: true });
        throw error;
      }
      const source = entered ? '사용자입력' : value === null || value === undefined ? '미제공' : '공개통계';
      fields.push({ key, label, type, ...options, value: value ?? null, source, required: true });
      if (value === null || value === undefined) missing.push(key);
      else base.stateProvenance.push({ field: key, value, source });
      return value ?? null;
    };
    const requireFields = () => { if (missing.length) throw new Error(`현재 상태 확인 필요: ${fields.filter(item => missing.includes(item.key)).map(item => item.label).join(' · ')}`); };
    try {
      if (!validSnapshot) throw new Error('지원되는 계정 통계를 먼저 조회하세요.');
      let cap = kind === 'epicWeapon' ? data.epicSetting.WeaponUpgradeLevelMax : row.MaxLevel;
      const item = snapshot.g?.[action.group]?.[row.Id];
      if (kind === 'ash') cap = field('cap', '현재 재 강화 상한 (게임 표시값)', integer(item?.c) ? item.c : null, { min: 0, max: 100, whole: true });
      let level;
      if (kind === 'merge') {
        cap = 13;
        level = field('sourceGrade', '합성할 미장착 원본 등급 (1 일반·3 희귀·6 에픽·8 전설·11 신화)', null, { min: row.Id < 20000 ? 1 : 3, max: 12, whole: true });
      } else if (kind === 'eternity') {
        const done = field('completed', '이 영원의 함 제작을 완료했나요?', typeof item?.d === 'boolean' ? item.d : null, { type: 'boolean' });
        if (done === true) { completed.push(base); continue; }
        level = 0; cap = 1;
      } else level = field('level', '현재 강화 단계', cap === null ? null : levelValue(item, cap), { min: 0, max: cap ?? 100, whole: true });
      if (level !== null && cap !== null && level === cap) { completed.push(base); continue; }
      // Positive permanent levels prove prior access. At level zero the actual
      // purchase must be available; a missing unlock record is not permission.
      if (kind === 'common' || kind === 'epicWeapon' || kind === 'eternity' || kind === 'merge') {
        if (!(level > 0) || kind === 'merge') {
          const available = field('available', '현재 게임에서 이 투자를 실행할 수 있나요?', null, { type: 'boolean' });
          if (available === false) throw new Error('현재 구매·제작 조건이 충족되지 않았습니다.');
        }
      }
      if (kind === 'epic' && !(level > 0)) {
        const requiredRank = row.UnlockRank;
        if (requiredRank > 0) {
          const rank = snapshot.r?.rank_max?.n;
          if (!integer(rank) || rank < requiredRank) {
            const available = field('available', `해금 랭크 ${requiredRank}와 구매 조건을 충족했나요?`, null, { type: 'boolean' });
            if (available === false) throw new Error(`해금 랭크 ${requiredRank} 조건이 충족되지 않았습니다.`);
          }
        }
        if (row.Unlock > 0) {
          const previous = epicRows.get(row.Unlock);
          const previousLevel = previous ? levelValue(snapshot.g?.epic_levels?.[row.Unlock], previous.row.MaxLevel) ?? (own(inputs[previous.id], 'level') ? numberInput(inputs[previous.id].level, '선행 에픽 단계', { whole: true, max: previous.row.MaxLevel }) : null) : null;
          if (!previous || previousLevel !== previous.row.MaxLevel) {
            const done = field('prerequisiteComplete', '게임에서 선행 에픽 강화 조건을 완료했나요?', previous && levelValue(snapshot.g?.epic_levels?.[row.Unlock], previous.row.MaxLevel) !== null ? false : null, { type: 'boolean' });
            if (done === false) throw new Error('선행 에픽 강화를 완료해야 합니다. 선행 비용은 이 견적에 포함하지 않습니다.');
          }
        }
      }
      // Alloy research adds to Type70 after epic/equipment multipliers. A layer
      // ratio is not automatically the final weapon-enhancement ratio.
      let affectedShare = 1;
      const globalAdditive = ['epic', 'common'].includes(kind) && row.ValueType === 1;
      if (trackedTypes.has(70) && actionTypes(action).includes(70) && !globalAdditive) {
        affectedShare = field('affectedShare:70', '현재 무기 강화 효과 중 이 강화의 영향을 받는 비중 (0~1)', null, { min: 0, max: 1 });
      }
      const gainRatio = (before, after, type) => {
        const gain = ratio(before, after, type);
        return type === 70 ? affectedShare === null ? 0 : Math.log1p(Math.expm1(gain * Math.LN10) * affectedShare) / Math.LN10 : gain;
      };
      let gainLog10 = 0, costs = [], note = '', effects = [];
      const recordRatio = (type,before,after) => {
        if(objectiveTypes.includes(type))gainLog10+=gainRatio(before,after,type);
        effects.push({type,before,after});
      };
      if (kind === 'epicWeapon') {
        requireFields();
        costs = [cost('1:0', Math.log10(Number(row.EpicUpgradeCost)))];
        gainLog10 = Math.log10(1 + data.epicSetting.AllDmgBonus / 100);
        effects.push({type:30,before:1,after:1+data.epicSetting.AllDmgBonus/100});
        const personal = (1 + data.epicSetting.WeaponUpgradeDmgBonus * (level + 1) / 100) / (1 + data.epicSetting.WeaponUpgradeDmgBonus * level / 100);
        note = `전체 무기 누적 보너스만 순위에 반영합니다. 이 무기의 개별 대미지는 추가로 ×${personal.toPrecision(5)}이며 전체 무기 배율로 합산하지 않습니다.`;
      } else if (kind === 'epic' || kind === 'common') {
        for (let index = 0; index < row.TypeList.length; index++) {
          const type = row.TypeList[index]; if (!trackedTypes.has(type)) continue;
          if (row.ValueType === 1) {
            const rawTotal=snapshot.b?.[bonusKeys[type]],profileLog=rawTotal&&typeof rawTotal==='object'?bigNumberLog10(rawTotal):logValue(rawTotal);
            const current = field(`currentStat:${type}`, `현재 전체 ${typeLabels[type] || type} (게임 표시 수치)`, profileLog===null?null:fromLog(profileLog), { type:'text',shared:true });
            const downstream = field(`incrementMultiplier:${type}`, '이번 증가분에 적용되는 후속 배율 (보정 없음을 확인한 경우 1)', null, { type:'text',shared:true });
            if (current !== null && downstream !== null && level !== null) {
              const currentLog=logValue(current),downstreamLog=logValue(downstream);
              if(!Number.isFinite(currentLog)||!Number.isFinite(downstreamLog))throw new Error('현재 전체 효과와 후속 배율은 양수여야 합니다.');
              const delta = upgradeValue(row, index, level + 1) - upgradeValue(row, index, level);
              const deltaLog10=delta?Math.log10(Math.abs(delta))+downstreamLog:-Infinity,deltaSign=Math.sign(delta);
              let gain;
              if(deltaSign<0){if(deltaLog10>=currentLog)throw new Error('가산 감소 후 전체 효과가 양수여야 합니다.');gain=Math.log1p(-(10**(deltaLog10-currentLog)))/Math.LN10;}
              else {const relative=deltaLog10-currentLog;gain=relative>0?relative+Math.log1p(10**-relative)/Math.LN10:Math.log1p(10**relative)/Math.LN10;}
              // current is the complete stat and downstream already converts
              // this addition to that stat. Layer share would count it twice.
              if(objectiveTypes.includes(type))gainLog10 += (decreases.has(type)?-1:1)*gain;
              effects.push({ type, deltaLog10,deltaSign,statGainLog10:gain, globalAdditive: true });
            }
          } else if (level !== null) {
            const before = level === 0 ? 1 : factor(upgradeValue(row, index, level), row.ValueType);
            const after = factor(upgradeValue(row, index, level + 1), row.ValueType);
            recordRatio(type,before,after);
          }
        }
        requireFields();
        costs = [cost(kind === 'epic' ? '1:0' : `${row.CostType}:${row.CostId}`, nextUpgradeCost(row, level, kind))];
        if (kind === 'common') note = '표시된 개별 수급·보너스의 다음 단계 변화입니다. 도전 클리어 시간·소각 가동률·보상 발생 빈도는 별도입니다.';
      } else if (kind === 'ash') {
        const slots = snapshotEquipmentSlots(snapshot, action.equipment, data.gradeNames);
        const configuration = field('equippedGrades', '이 장비의 현재 장착 등급:개수 (예: 8:2,11:1 / 미장착 0)', slots?.configuration ?? null, { type: 'text' });
        const enhancer = field('targetMultiplier', '이 장비에 적용 중인 전체 강화 배율 (재 강화 포함, 배수)', null, { min: Number.MIN_VALUE, max: Number.MAX_VALUE });
        requireFields();
        const grades = parseGrades(configuration, action.equipment, data.gradeNames);
        if (!grades.length) throw new Error('현재 장착 중인 대상이 없어 즉시 효과가 없습니다.');
        const multiplier = (1 + row.Bonus * (level + 1) / 100) / (1 + row.Bonus * level / 100);
        const equipment = action.equipment;
        const effect = (type, valueType, raw) => {
          if (!trackedTypes.has(type) || !raw) return;
          const before = factor(raw * enhancer, valueType), after = factor(raw * enhancer * multiplier, valueType);
          recordRatio(type,before,after);
        };
        array(equipment.Type).forEach((type, index) => {
          const raw = grades.reduce((sum, g) => sum + g.count * array(equipment[gradeField(g.grade, data.gradeNames)])[index], 0);
          effect(type, array(equipment.ValueType)[index], raw);
        });
        effect(equipment.LegendType, equipment.LegendValueType, grades.filter(g => g.grade >= 8).reduce((sum, g) => sum + g.count * equipment.LegendValue, 0));
        effect(equipment.MysticType, equipment.MysticValueType, grades.filter(g => g.grade >= 11).reduce((sum, g) => sum + g.count * equipment.MysticValue, 0));
        costs = [cost('127:0', logValue(row.Cost) + level * Math.log10(row.CostUp))];
        note = '입력한 장착 구성과 현재 대상 강화 배율에 재 강화 1단계만 적용합니다. 장착을 바꾸면 상태를 갱신하세요.';
      } else if (kind === 'merge') {
        const slots = snapshotEquipmentSlots(snapshot, action.equipment, data.gradeNames);
        const configuration = field('equippedGrades', '이 장비의 현재 장착 등급:개수 (예: 8:2,11:1 / 미장착 0)', slots?.configuration ?? null, { type: 'text' });
        const replaceGrade = field('replacementGrade', '합성 후 교체할 장착품의 등급 (열린 빈 슬롯 사용은 0)', null, { min: 0, max: 13, whole: true });
        const enhancer = field('targetMultiplier', '이 장비에 적용 중인 전체 강화 배율 (재 강화 포함, 배수)', null, { min: Number.MIN_VALUE, max: Number.MAX_VALUE });
        requireFields();
        if (replaceGrade === 0 && slots && !own(values, 'equippedGrades') && slots.emptySlots === 0) throw new Error('조회된 장착 구성에 열린 빈 슬롯이 없습니다. 기존 장착품의 교체 등급을 선택하세요.');
        const beforeGrades = parseGrades(configuration, row, data.gradeNames);
        const afterGrades = beforeGrades.map(g => ({ ...g }));
        if (replaceGrade > 0) {
          const replaced = afterGrades.find(g => g.grade === replaceGrade);
          if (!replaced || replaced.count < 1) throw new Error('교체할 등급의 장비가 현재 장착 구성에 없습니다.');
          replaced.count--;
        }
        afterGrades.push({ grade: level + 1, count: 1 });
        if (afterGrades.reduce((sum, g) => sum + g.count, 0) > 9) throw new Error('장착 개수가 최대 슬롯 수를 넘습니다.');
        const before = equipmentEffects(row, beforeGrades, data.gradeNames), after = equipmentEffects(row, afterGrades, data.gradeNames);
        for (let index = 0; index < before.length; index++) {
          const a = before[index], b = after[index]; if (!trackedTypes.has(a.type) || !a.raw && !b.raw) continue;
          const oldFactor = a.raw ? factor(a.raw * enhancer, a.valueType) : 1;
          const newFactor = b.raw ? factor(b.raw * enhancer, b.valueType) : 1;
          recordRatio(a.type,oldFactor,newFactor);
        }
        costs = mergeRequirements(action, level);
        note = '미장착 재고를 한 등급 합성한 뒤 같은 종류의 장착품 1개와 교체하거나 열린 빈 슬롯에 넣는 경로입니다. 현재 장착품은 합성 재료로 쓰지 않습니다. 다른 종류 장비의 교체·추가 슬롯 해금·하위 등급 연쇄 합성은 포함하지 않습니다.';
      } else if (kind === 'eternity') {
        const enhancer = field('targetMultiplier', '현재 이 영원의 함에 적용되는 강화 배율 (없음을 확인한 경우 1)', null, { min: Number.MIN_VALUE, max: Number.MAX_VALUE });
        requireFields();
        for (let index = 0; index < row.TypeList.length; index++) {
          const type = row.TypeList[index]; if (!trackedTypes.has(type)) continue;
          if (row.ValueTypeList[index] === 1) throw new Error('이 영원의 함 가산 효과는 현재 전체 기준값 연결이 필요합니다.');
          recordRatio(type,1,factor(row.ValueList[index] * enhancer,row.ValueTypeList[index]));
        }
        const requirements = new Map();
        for (let index = 1; index <= row.ArtifactCount; index++) {
          const key = `artifact:${row[`Artifact${index}`]}:${row[`Grade${index}`]}`;
          requirements.set(key, (requirements.get(key) || 0) + 1);
        }
        costs = [...requirements].map(([key, count]) => cost(key, Math.log10(count)));
        note = '지정 등급의 미장착 아티팩트를 소모하는 제작입니다. 보유량과 획득 수급량은 재화 입력에서 확인하며, 장착 중인 물건의 효과 손실이나 하위 등급 합성 비용은 포함하지 않습니다.';
      }
      if (!(gainLog10 > 0) || !Number.isFinite(gainLog10)) throw new Error('현재 구성에서 선택한 목표의 상승 효과가 없습니다.');
      const scope = objectiveTypes.every(type => production.has(type)) ? 'production' : 'current';
      candidates.push({ ...base, from: level, to: level + 1, gainLog10, costs, scope, note, effects });
    } catch (error) { blocked.push({ ...base, reason: error.message, needs: [...missing] }); }
    finally { if (fields.length) inputDefinitions.push({ ...base, fields }); }
  }
  return { candidates, blocked, completed, inputDefinitions, resources: data.resources, objectives,
    coverage: `APK ${data.dataVersion} · 계산 대상 투자 ${data.actions.length}개 중 현재 목표 계산 ${candidates.length}개 · 완료 ${completed.length}개 · 상태·조건 확인 ${blocked.length}개` };
}

function addLogs(a, b) {
  if (a === -Infinity) return b;
  if (b === -Infinity) return a;
  const hi = Math.max(a, b); return hi + Math.log1p(10 ** (Math.min(a, b) - hi)) / Math.LN10;
}
function deficit(costLog, balanceLog) {
  if (costLog === -Infinity || balanceLog !== null && balanceLog >= costLog) return -Infinity;
  if (balanceLog === null) return null;
  if (balanceLog === -Infinity) return costLog;
  return costLog + Math.log10(-Math.expm1((balanceLog - costLog) * Math.LN10));
}
export function compareSpecEfficiency(candidates, { resources = {}, mode = 'currency', valuation } = {}) {
  if (!['currency', 'time', 'gem'].includes(mode)) throw new Error('비용 비교 기준을 확인하세요.');
  const ranked = [], unranked = [], excluded = [];
  for (const candidate of candidates) {
    const row = { ...candidate, scoreLog: null, group: 'unranked' };
    try {
      if (!(row.gainLog10 > 0) || !Number.isFinite(row.gainLog10)) throw new Error('효과를 확인할 수 없습니다.');
      const seen = new Set();
      row.costs = row.costs.map(value => {
        if (!value.resource || seen.has(value.resource)) throw new Error('비용 재화가 없거나 중복되었습니다.'); seen.add(value.resource);
        const amountLog10 = logValue(value.amount, '비용');
        if (amountLog10 === null) throw new Error('비용이 미확인입니다.');
        const input = resources[value.resource] || {};
        const balanceLog = logValue(input.balance, '보유량'), incomeLog = mode === 'gem' ? null : logValue(input.incomePerHour, '시간당 수급량');
        const wait = deficit(amountLog10, balanceLog), incomeKnown = incomeLog !== null && incomeLog !== -Infinity;
        return { ...value, amountLog10, balanceLog, incomeLog,
          effortLog: amountLog10 === -Infinity ? -Infinity : incomeKnown ? amountLog10 - incomeLog : null,
          waitLog: wait === -Infinity ? -Infinity : wait !== null && incomeKnown ? wait - incomeLog : null,
          affordable: amountLog10 === -Infinity || balanceLog !== null && balanceLog >= amountLog10 ? true : balanceLog === null ? null : false };
      });
      const execution = logValue(row.executionHours ?? '0', '별도 실행 작업량');
      if (execution === null) throw new Error('실행 작업량을 확인할 수 없습니다.');
      row.effortLog = row.costs.some(c => c.effortLog === null) ? null : row.costs.reduce((sum, c) => addLogs(sum, c.effortLog), execution);
      row.waitLog = row.costs.some(c => c.waitLog === null) ? null : addLogs(Math.max(-Infinity, ...row.costs.map(c => c.waitLog)), execution);
      row.affordable = row.costs.some(c => c.affordable === false) ? false : row.costs.some(c => c.affordable === null) ? null : true;
      const paid = row.costs.filter(c => c.amountLog10 !== -Infinity);
      const scope = row.scope || 'current';
      const comparisonGroup = `${scope}${row.comparisonBasis === 'legacy-power' ? ':legacy-power' : ''}`;
      let denominator = null;
      if (!['current', 'production'].includes(scope)) row.reason = '보상 발생·초기화·기간 효과는 현재 투자와 따로 확인해야 합니다.';
      else if (mode === 'gem') {
        const { costs: quotedCosts, ...quoted } = quoteGemCandidate(row, resources, valuation, row.objective || 'power');
        const originalBasis = row.comparisonBasis;
        Object.assign(row, quoted, { comparisonBasis: originalBasis, effortLog: null, waitLog: null });
        denominator = row.gemCostLog10;
        if (denominator !== null) row.group = `${comparisonGroup}:gem`;
        else row.reason ||= '일부 재료의 보석 환산 근거가 없어 비용·효과만 표시합니다.';
      } else if (mode === 'time') {
        denominator = row.effortLog;
        if (denominator !== null) row.group = `${comparisonGroup}:time`;
        else row.reason = '필요한 모든 재화의 시간당 수급량을 입력하세요.';
      } else if (execution === -Infinity && paid.length <= 1) {
        denominator = paid[0]?.amountLog10 ?? -Infinity; row.group = `${comparisonGroup}:currency:${paid[0]?.resource || 'free'}`;
      } else row.reason = '복수 재화 또는 별도 제작 작업이 있습니다. 보석·마법서 환산 기준에서 비용 근거를 확인하세요.';
      if (denominator !== null) { row.scoreLog = denominator === -Infinity ? Infinity : Math.log10(row.gainLog10) - denominator; ranked.push(row); }
      else unranked.push(row);
    } catch (error) { row.reason = error.message; excluded.push(row); }
  }
  ranked.sort((a, b) => a.group.localeCompare(b.group) || (a.scoreLog === b.scoreLog ? a.id.localeCompare(b.id) : a.scoreLog > b.scoreLog ? -1 : 1));
  return { ranked, unranked, excluded };
}
