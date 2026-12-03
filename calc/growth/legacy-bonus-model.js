import { getObjectiveTypes } from './objectives.js';
import { cosmicLibraryGain } from './direct-upgrades.js';
import { libraryFillGain } from './library-upgrades.js';
import { profileCurrentLevel } from './profile-growth-state.js';
import { resolveBeastCurrentEffect } from './beast-current-effects.js';
import { beastEnhanceShare } from './beast-enhance-share.js';

const decreasing = new Set([71,200,201,202,204]);
const curve = (values, level) => level === 0 ? 1 : values[level - 1];
const factor = (value, type) => type === 2 ? 1 + value / 100 : type === 4 ? 1 / value : type === 3 ? value : NaN;

// The legacy preparation planner supplies exact actions and costs. Resolve
// their effects separately against the same current target values used by
// the new adapters, rather than importing its unmodified-beast assumption.
export function resolveLegacyBonuses(candidate, snapshot, sources, inputs = {}) {
  const types = getObjectiveTypes(candidate.objective), effects = new Map(), definitions = new Map();
  const levels = {}, rawValues = new Map(), shareValues = new Map(), inputPatches = {}, stateProvenance = [];
  const read = (id, key, label, { shared = false, max = Infinity, automatic = null } = {}) => {
    const value = automatic ? automatic.value : shared ? inputs.__shared?.[key] ?? Object.values(inputs).find(row => row?.[key] !== undefined)?.[key] : inputs[id]?.[key];
    const definition = definitions.get(id) || { id, name: candidate.name, family: candidate.family, contentId: candidate.contentId, fields: [] };
    if (!definition.fields.some(field => field.key === key)) definition.fields.push({ key, label, value: value ?? null, source: automatic ? automatic.source : value === undefined || value === null || value === '' ? '미제공' : '사용자입력', type: 'number', min: 0, ...(Number.isFinite(max) ? {max} : {}), shared, ...(automatic ? {readOnly:true,sourceDetail:automatic.sourceDetail} : {}) });
    if(automatic)stateProvenance.push({field:key,value,source:automatic.source,sourceDetail:automatic.sourceDetail});
    definitions.set(id, definition);
    if (value === undefined || value === null || value === '' || !Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > max) throw Error(`${label} 확인 필요`);
    return Number(value);
  };
  let phase;
  const add = (type, log) => {
    if (!types.includes(type)) return;
    if (!Number.isFinite(log)) throw Error('기존 투자 효과의 현재 기준값을 확인하세요.');
    // Library/forbidden/codex effects are applied after research3093's
    // additive contribution and multiply the whole resulting type-70 value.
    if (type === 70 && phase === 'beast') {
      const id = 'legacy:bonus:70', key = 'affectedShare:70';
      const share = shareValues.has(type) ? shareValues.get(type) : read(id, key, '현재 무기 강화 효과 중 신수 적용층의 비중 (0~1)', {max:1,automatic:beastEnhanceShare(snapshot,sources.full,inputs)});
      const layer = 10 ** log, total = 1 + share * (layer - 1);
      shareValues.set(type, share * layer / total);
      inputPatches[id] = { [key]: share * layer / total };
      log = Math.log10(total);
    }
    effects.set(type, (effects.get(type) || 0) + log);
  };
  let error;
  try {
    for (const action of candidate.actions || []) {
      const [kind, id, stage] = action.id.split(':'), numeric = Number(id);
      phase=kind;
      if (kind === 'beast') {
        const row = sources.upgrades.beasts.find(row => row.Id === numeric);
        const mainRatio = curve(stage === 'awakening' ? row.ExBonus : row.SurgeBonus, action.to) / curve(stage === 'awakening' ? row.ExBonus : row.SurgeBonus, action.from);
        for (let i = 0; i < row.TypeList.length; i++) {
          const type = row.TypeList[i], vt = row.ValueTypeList[i];
          if (!types.includes(type)) continue;
          if (vt === 2) {
            const key = `target:DivineBeast:${id}:${type}`;
            let raw = rawValues.get(key);
            if (!rawValues.has(key) && sources.full) {
              const current = resolveBeastCurrentEffect(snapshot, sources.full, numeric, type, inputs);
              const definition = definitions.get(`legacy:beast:${id}`) || {id:`legacy:beast:${id}`,name:row.label || candidate.name,family:candidate.family,contentId:candidate.contentId,fields:[]};
              for (const field of [...current.fields, ...(current.reconstructed ? [current.rawField] : [])]) {
                if (!definition.fields.some(value=>value.key===field.key)) definition.fields.push(field);
              }
              definitions.set(definition.id, definition);
              if (current.value === null) throw Error(current.reason);
              raw = current.value;
              stateProvenance.push({field:key,value:raw,source:current.source,sourceDetail:current.sourceDetail});
            }
            if (raw === undefined) raw = read(`legacy:beast:${id}`, key, `현재 ${row.label || id}의 보정이 모두 적용된 효과 ${type}`, {shared:true});
            add(type, Math.log10(factor(raw * mainRatio, vt) / factor(raw, vt)));
            rawValues.set(key, raw * mainRatio);
          } else if (vt === 3 || vt === 4) add(type, Math.log10(mainRatio) * (vt === 4 ? -1 : 1));
          else throw Error('신수 가산 효과 기준은 아직 연결되지 않았습니다.');
        }
        for (const [prefix, threshold] of stage === 'awakening' ? [['Ex3',3],['Ex5',5]] : [['Surge3',3],['Surge4',4],['Surge5',5]]) {
          if (action.from < threshold && action.to >= threshold) add(row[`${prefix}Type`], Math.log10(factor(row[`${prefix}Value`], row[`${prefix}ValueType`])));
        }
      } else if (kind === 'forbidden') {
        const row = sources.additional.forbiddenBooks.find(row => row.Id === numeric);
        row.BonusType.forEach((type, i) => add(type, Math.log10(factor(row.Value[i], row.ValueTypeList[i]))));
      } else if (kind === 'cosmic-library') {
        const row = sources.direct.cosmicLab.find(row => row.Id === numeric), library = sources.direct.libraries.find(value => value.Id === row.Target);
        const count = levels[`library-fill:${library.Id}`] ?? profileCurrentLevel(snapshot,'book_levels',library.Id);
        const gain = cosmicLibraryGain(row, library, action.from, action.to, count);
        library.BonusType.forEach((type, i) => add(type, gain * (library.ValueTypeList[i] === 4 ? -1 : 1)));
      } else if (kind === 'library-fill') {
        const library = sources.additional.libraries.find(row => row.Id === numeric);
        const advanced = sources.direct.cosmicLab.find(row => row.Target === numeric && row.Id > 300 && row.Id < 319);
        // An unverified/empty library is cost-only in the preparation model.
        if (action.from > 0 && advanced && snapshot.g.cosmic_lab_levels?.[advanced.Id]) {
          const level = levels[`cosmic-library:${advanced.Id}`] ?? snapshot.g.cosmic_lab_levels[advanced.Id].n ?? 0;
          const gain = libraryFillGain(library, advanced, level, action.from, action.to);
          library.BonusType.forEach((type, i) => add(type, gain * (library.ValueTypeList[i] === 4 ? -1 : 1)));
        }
      } else if (kind === 'archive' && id === 'codex') {
        const before = sources.archive.codex.find(row => row.Level === action.from), after = sources.archive.codex.find(row => row.Level === action.to);
        for (const library of sources.archive.libraries) if ((levels[`library-fill:${library.Id}`] ?? profileCurrentLevel(snapshot,'book_levels',library.Id)) > 0) {
          add(library.BonusType[0], Math.log10(after.Bonus / before.Bonus) * (library.ValueTypeList[0] === 4 ? -1 : 1));
        }
      } else throw Error('기존 투자의 공유 효과 기준이 연결되지 않았습니다.');
      levels[action.id] = action.to;
    }
  } catch (failure) { error = failure.message; }
  return { bonusEffects: [...effects].map(([type, gainLog10]) => ({type, gainLog10})),
    gainLog10: [...effects].reduce((sum, [type, gain]) => sum + gain * (decreasing.has(type) ? -1 : 1), 0),
    bonusInputPatches: inputPatches, inputDefinitions: [...definitions.values()], stateProvenance, error };
}
