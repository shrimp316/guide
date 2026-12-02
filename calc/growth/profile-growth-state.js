// Profile schema v1. Sparse numeric fields are zero only inside a supplied
// numeric record; an absent record or collection is never an observed zero.
const own = (value, key) => Object.hasOwn(value || {}, key);
const integer = value => Number.isSafeInteger(value) && value >= 0;

export function profileCurrentLevel(snapshot, group, id, {key='n', cap=null, historical=false} = {}) {
  if (snapshot?.v !== 1) return null;
  const item = snapshot.g?.[group]?.[id];
  if (!item || typeof item !== 'object' || Array.isArray(item) || own(item, 'd') || !['n','a','b','c',key].some(field => own(item,field))) return null;
  const value = own(item, key) ? item[key] : 0;
  const limit = own(item, 'c') ? item.c : cap;
  if (!integer(value) || limit !== null && limit !== undefined && (!integer(limit) || value > limit)) return null;
  // max(current, best) == 0 proves current == 0. A positive best does not.
  return historical && value > 0 ? null : value;
}

export function profileRecordNumber(snapshot, key, field='n') {
  if (snapshot?.v !== 1) return null;
  const item = snapshot.r?.[key];
  if (typeof item === 'number') return integer(item) ? item : null;
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const numericRecord = Object.keys(item).every(key => ['n','x'].includes(key) && integer(item[key]));
  const value = own(item, field) ? item[field] : numericRecord ? 0 : null;
  return integer(value) ? value : null;
}

// GameData.GetNetworkHubReferValue uses its own enum. Only complete current
// dictionaries are safe here; rank references additionally require mode gates.
export function profileHubReference(snapshot, type, data) {
  const group = {11:'quantum_upgrades',12:'hub_levels',14:'stellar_enhance_levels',15:'hyper_levels'}[type];
  if (!group) return null;
  return profileGroupSum(snapshot,group,['n'],data?.actions?.filter(action=>action.group===group).map(action=>action.row.Id));
}

export function profileGroupSum(snapshot, group, keys=['n'], expectedIds=null) {
  const rows = snapshot?.v === 1 ? snapshot.g?.[group] : null;
  // The expected catalog is required: a partial projection must not silently
  // reduce a total. Include extra observed IDs as the native dictionary does.
  if (!rows || !expectedIds || expectedIds.some(id => !own(rows, id))) return null;
  let total = 0;
  for (const id of Object.keys(rows)) for (const key of keys) {
    const value = profileCurrentLevel(snapshot, group, id, {key});
    if (value === null) return null;
    total += value;
  }
  return integer(total) ? total : null;
}

// GameData.GetUpgradeReferValue 0x3b943f0; native port documented in
// new-world/engine/status/soul_science.js. This enum is NOT NetworkHub.ReferType.
export function profileUpgradeReference(snapshot, type, data) {
  const record = {10:'wall_distance',11:'licence_rank',20:'science_rank',21:'devil_rank',23:'war_rank',26:'cube_rank',28:'dimension_rank',31:'quantum_rank',32:'destiny_rank',34:'doom_rank',36:'enlighten_step',37:'ascension_step',38:'science_rank',42:'dimension_rank'}[type];
  if (record) {
    // science_rank already calls GetScienceRank(status), including bonus 321.
    const value = profileRecordNumber(snapshot, record,type===42?'x':'n');
    // Native type38 (0x3b94fd0) subtracts 1000 even when status is supplied.
    return value === null ? null : Math.max(1, value - (type === 38 ? 1000 : [32,34].includes(type) ? 1 : 0));
  }
  if ([9,12,13,14,15,16,17,18,19].includes(type)) return 1;
  let value = null;
  if (type === 24) {
    const groups = ['innovation_levels','innovation_weapon_levels','innovation_brick_levels'];
    const sums = groups.map(group => profileGroupSum(snapshot, group, ['n'],
      data?.actions?.filter(action => action.group === group && ['innovation','innovationTarget'].includes(action.formula)).map(action => action.row.Id)));
    if (sums.every(n => n !== null)) value = sums.reduce((a,b) => a+b, 0);
  } else if (type === 6 && data?.targets?.Card) {
    value = profileGroupSum(snapshot, 'card_levels', ['n'], data.targets.Card.filter(row => row.Mode !== 10 && row.Grade !== 7).map(row => row.Id));
  } else if ([7,25].includes(type) && data?.targets?.Weapon) {
    value = profileGroupSum(snapshot, type === 7 ? 'soul_upgrade_levels' : 'soul_enhance_levels', ['n','a'],
      data.targets.Weapon.filter(row => !row.IsDefault).map(row => row.Id));
  } else if(type===40&&data?.targets?.Library) {
    value=profileGroupSum(snapshot,'book_levels',['n'],data.targets.Library.filter(row=>Math.floor(row.Id/1000)===25).map(row=>row.Id));
  } else if(type===41&&data?.targets?.Exploration) {
    value=profileGroupSum(snapshot,'sentence_levels',['n'],data.targets.Exploration.map(row=>row.Id));
  } else if([43,44].includes(type)) {
    const group=type===43?'quantum_enhance_levels':'stellar_enhance_levels';
    value=profileGroupSum(snapshot,group,['n'],data?.actions?.filter(action=>action.group===group).map(action=>action.row.Id));
  }
  // Current rank/tier, current research/weapon totals and unlocked fields are
  // intentionally absent: the public fields for those contain best records.
  return value === null ? null : Math.max(1, value);
}
