import { profileCurrentLevel } from './profile-growth-state.js';

const VERIFIED_MASTER = '5fbec485cd33d562b7bdc3270fa465546efdb2a0c5582003dcc8ad4d3b2be8c8';
const validLevel = value => Number.isSafeInteger(value) && value >= 0;
const curve = (values, level) => level === 0 ? 1 : values?.[level - 1];

// Native 2.7.3 main RefreshShared: beasts -> ranks -> research -> library.
// The only later additive type-70 effect is Upgrade3093. RankSpecialBonuses
// are challenge-dive-only and storedResearchBonuses are new-world-ice-only.
// Every omitted main-world type-70 modifier is nondecreasing, so the default
// and observed beast main effects alone give a conservative lower bound.
export function beastEnhanceShare(snapshot, data, inputs = {}, {context='main'} = {}) {
  if (context !== 'main' || snapshot?.v !== 1 || data?.dataVersion !== '2.7.3' || data.source?.sha256 !== VERIFIED_MASTER) return null;
  const base = data.settings?.WeaponSetting?.EnhanceDmgBonus;
  if (!(base > 0) || !Number.isFinite(base)) return null;
  const research = data.targets?.Upgrade?.find(row=>row.Id===3093);
  const index = research?.TypeList?.indexOf(70) ?? -1;
  if (index < 0 || research.ValueType !== 1 || research.ValueUpType !== 1) return null;
  const observed = profileCurrentLevel(snapshot,'research_levels',3093);
  const war = profileCurrentLevel(snapshot,'war_research_levels',3093);
  if (observed === null) return null;
  const planned = inputs['full:Upgrade:3093']?.level;
  if (planned !== undefined && planned !== null && planned !== '' && !validLevel(Number(planned))) return null;
  const level = Math.max(observed, Number(planned || 0));
  // War AI's actual cap can exceed master MaxLevel. Never clamp observed n.
  // The audited master Bonus is 16%; no DimensionTech targets research 3093.
  const raw = research.ValueList[index] + research.ValueUpList[index] * level;
  if (raw > 0 && war === null) return null;
  const upper = raw === 0 ? 0 : raw * (1 + 0.16 * war);
  if (!(raw >= 0) || !Number.isFinite(upper)) return null;
  let lowerLog10 = Math.log10(base);
  for (const beast of data.targets?.DivineBeast || []) {
    const i = beast.TypeList.indexOf(70);
    if (i < 0) continue;
    if ((beast.ValueTypeList[i] ?? beast.ValueTypeList[0]) !== 2) return null;
    const n = profileCurrentLevel(snapshot,'beast_list',beast.Id,{cap:5});
    const a = profileCurrentLevel(snapshot,'beast_list',beast.Id,{key:'a',cap:5});
    const b = profileCurrentLevel(snapshot,'beast_list',beast.Id,{key:'b',cap:5});
    if (n === null || n < 1 || n > 5 || a === null || a > 5 || b === null || b > 5 || b > a) continue;
    const cube = data.actions?.find(action=>action.formula==='cube' && action.row.Id===beast.Id);
    const cubeLevel = profileCurrentLevel(snapshot,'golden_cube_beast_levels',beast.Id,{cap:cube?.row.MaxLevel??null});
    const cubeFactor = cube && cubeLevel !== null ? cube.row.Bonus ** cubeLevel : 1;
    const rawLower = (beast.ValueList[i] + beast.ValueUpList[i] * n) * curve(beast.ExBonus,a) * curve(beast.SurgeBonus,b) * cubeFactor;
    // Unknown positive dimension-tech bonuses are omitted from this LOWER
    // bound; this never asserts that an unobserved node is inactive.
    if (!(rawLower >= 0) || !Number.isFinite(rawLower) || cubeFactor < 1) return null;
    lowerLog10 += Math.log1p(rawLower / 100) / Math.LN10;
  }
  const upperLog10 = upper === 0 ? -Infinity : Math.log10(upper);
  // BigNumber.add (0x42d4bf4) adds normalized binary64 mantissas. 2^-55
  // is strictly below half an ULP for every positive normalized mantissa.
  // Use a bound, not an exact equality of a rounded displayed profile total.
  if (upperLog10 - lowerLog10 >= -55 * Math.log10(2)) return null;
  return {value:1,source:'공개통계',readOnly:true,lowerLog10,upperLog10,
    sourceDetail:'프로필·원본 공식의 신수 곱연산 하한과 후속 연구 가산 상한 비교: 가산분이 원본 계산 정밀도보다 작아 적용 비중 1로 자동 판정'};
}
