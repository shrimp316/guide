import { profileCurrentLevel } from './profile-growth-state.js';

const supplied = value => value !== undefined && value !== null && value !== '';
const integer = value => Number.isSafeInteger(value) && value >= 0;
const curve = (values, level) => level === 0 ? 1 : values?.[level - 1];
const entered = (inputs, key) => inputs.__shared?.[key] ?? Object.values(inputs).find(row => supplied(row?.[key]))?.[key];

// Extensions.GetValue 0x415cea8 and AddDivineBeasts 0x3af0430:
// (base + increment * level) * awakening * surge * GoldenCube * AddEnhance.
// AddDimensionTechs 0x3af6f24 is the AddEnhance producer for beast targets.
// Singular enhancement writes battle target 5, NOT ordinary-effect target 6.
export function resolveBeastCurrentEffect(snapshot, data, beastId, type, inputs = {}) {
  const row = data?.targets?.DivineBeast?.find(row => row.Id === Number(beastId));
  const index = row?.TypeList?.indexOf(type) ?? -1;
  const key = `target:DivineBeast:${beastId}:${type}`;
  const label = `현재 ${row?.label || beastId}의 효과 ${type}`;
  const fields = [];
  const read = (fieldKey, fieldLabel, automatic, { min = 0, max = 5, boolean = false, fallback } = {}) => {
    const raw = supplied(automatic) ? automatic : entered(inputs, fieldKey) ?? fallback;
    const value = !supplied(raw) ? null : boolean ? typeof raw === 'boolean' ? raw : null : integer(Number(raw)) && Number(raw) >= min && Number(raw) <= max ? Number(raw) : null;
    fields.push({ key: fieldKey, label: fieldLabel, type: boolean ? 'boolean' : 'number', min, max,
      whole: !boolean, shared: true, value, source: value === null ? '미제공' : supplied(automatic) ? '공개통계' : '사용자입력' });
    return value;
  };
  let value = null;
  if (index >= 0 && Array.isArray(data?.targets?.DimensionTech)) {
    const level = read(`beastLevel:${beastId}`, `${row.label} 현재 레벨`, profileCurrentLevel(snapshot, 'beast_list', beastId, {cap:5}), {min:1});
    const awakening = read(`beastAwakening:${beastId}`, `${row.label} 각성 단계`, profileCurrentLevel(snapshot, 'beast_list', beastId, {key:'a',cap:5}));
    const surge = read(`beastSurge:${beastId}`, `${row.label} 폭주 단계`, profileCurrentLevel(snapshot, 'beast_list', beastId, {key:'b',cap:5}));
    const cube = data.actions?.find(action => action.formula === 'cube' && action.row.Id === Number(beastId));
    const cubeLevel = cube ? read(`beastCubeLevel:${beastId}`, `${row.label} 황금 큐브 강화 단계`, profileCurrentLevel(snapshot, 'golden_cube_beast_levels', beastId, {cap:cube.row.MaxLevel}), {max:cube.row.MaxLevel,fallback:inputs[`full:GoldenCube:${beastId}`]?.level}) : 0;
    let enhancement = 1;
    const nodes = entered(inputs, 'techNodes');
    const nodeIds = typeof nodes === 'string' && /^\s*\d+(?:\s*,\s*\d+)*\s*$/.test(nodes) ? nodes.split(',').map(Number) : null;
    const none = nodeIds?.length === 1 && nodeIds[0] === 0;
    const ids = none ? new Set() : nodeIds && new Set(nodeIds).size === nodeIds.length && nodeIds.every(id=>data.targets.DimensionTechIds?.includes(id)) ? new Set(nodeIds) : null;
    for (const node of data.targets.DimensionTech) {
      for (let i = 0; i < node.TypeList.length; i++) {
        if (node.TypeList[i] !== 382 || node.TargetList[i] !== Number(beastId)) continue;
        // All extracted beast-target nodes are ordinary (non-expansion) nodes.
        if (node.IsExpansion || node.ValueTypeList[i] !== 2) { enhancement = NaN; continue; }
        const active = read(`beastTechActive:${node.Id}`, `${row.label} 차원 기술 ${node.Id} 활성 여부`, ids ? ids.has(node.Id) : null, {boolean:true});
        if (ids) Object.assign(fields.at(-1), {source:'사용자입력',readOnly:true,sourceDetail:'입력한 전체 활성 차원 기술 노드 목록에서 확인'});
        if (active === null) enhancement = NaN;
        else if (active) enhancement *= 1 + node.ValueList[i] / 100;
      }
    }
    if ([level,awakening,surge,cubeLevel].every(n => n !== null) && surge <= awakening) {
      const raw = (row.ValueList[index] + row.ValueUpList[index] * level)
        * curve(row.ExBonus, awakening) * curve(row.SurgeBonus, surge)
        * (cube ? cube.row.Bonus ** cubeLevel : 1) * enhancement;
      if (Number.isFinite(raw) && raw >= 0) value = raw;
    }
  }
  if (value !== null) {
    const source = fields.every(field => field.source === '공개통계') ? '공개통계' : '사용자입력';
    const sourceDetail = `${source === '공개통계' ? '프로필' : '프로필·보충 입력'} 단계와 원본 공식으로 재계산 (레벨·각성·폭주·황금 큐브·대상 차원 기술)`;
    return {value, source, sourceDetail, fields, rawField:{key,label,value,source,sourceDetail,shared:true,type:'number',readOnly:true}, reconstructed:true};
  }
  const manual = entered(inputs, key);
  if (supplied(manual) && Number.isFinite(Number(manual)) && Number(manual) >= 0) {
    const rawField = {key,label,value:Number(manual),source:'사용자입력',sourceDetail:'게임에서 확인한 현재 효과 직접 입력',shared:true,type:'number',min:0};
    return {value:Number(manual),source:'사용자입력',fields:[rawField],rawField,reconstructed:false};
  }
  return {value:null, fields, reason:fields.some(field => field.value === null) ? `${fields.filter(field=>field.value===null).map(field=>field.label).join(' · ')} 확인 필요` : '신수 현재 효과의 원본·단계 확인 필요'};
}
