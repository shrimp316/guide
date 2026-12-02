import { logValue } from './engine.js';

// ProfileStatistics b/c names matched against the 2.7.3 MasterUpgradeType and
// MasterElementType enums. Bonus multipliers are NOT hourly production rates.
export const PROFILE_BONUS_KEYS = Object.freeze({
  1:'Gold',2:'Power',30:'AllWeaponDmg',31:'AllWeaponSpd',51:'CriDmg',53:'SuperCriDmg',
  70:'WeaponEnhanceBonus',71:'WeaponEnhanceCostDown',113:'Rune',200:'BlockHpDown',
  201:'ResearchCostDown',202:'RankPowerDown',204:'DivineBeastHpDown',300:'PrestigeBonus',
  320:'SciencePoint',340:'Ether',343:'Tachyon',345:'DFuel',350:'DStone',353:'DimensionCreation',
  356:'CollapsePoint',370:'BattleHp',371:'BattleAtk',520:'BlessEnergy',522:'MiracleCrystal',
  527:'RevelationLight',528:'DestinyEnergy',530:'QuantumPoint',542:'Ash',553:'StellarEnergy',
  576:'Qubit',800:'SEnergy',
});
export const PROFILE_RESOURCE_KEYS = Object.freeze({
  '14:0':'Rune','100:0':'Gold','101:0':'Power','102:0':'Soul','105:0':'SciencePoint',
  '107:0':'Ether','108:0':'TruthSeed','110:0':'DStone','112:0':'Tachyon',
  '115:0':'TruthCrystal','119:0':'TruthStone','120:0':'DFuel','121:0':'BlessEnergy',
  '122:0':'MiracleCrystal','123:0':'RevelationLight','124:0':'DestinyEnergy',
  '125:0':'QuantumPoint','127:0':'Ash','130:0':'TimeCrystal','131:0':'TimeStone',
  '135:0':'Dimension','136:0':'CollapsePoint','138:0':'SEnergy','148:0':'StellarEnergy',
  '149:0':'StellarStone','150:0':'StellarCrystal','151:0':'QuantumParticle','152:0':'Qubit',
});
export function profileDecimal(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'object') {
    if (Array.isArray(value) || !Number.isFinite(value.c) || value.c < 0 || !Number.isSafeInteger(value.m ?? 0)) return null;
    value = `${value.c}e${3*(value.m ?? 0)}`;
  }
  if (!['number','string'].includes(typeof value)) return null;
  try { return logValue(value) === null ? null : String(value); } catch { return null; }
}
export function profileBonusDecimal(snapshot, type, context = 'main') {
  if (snapshot?.v !== 1 || context !== 'main') return null;
  const key = PROFILE_BONUS_KEYS[type];
  return key ? profileDecimal(snapshot.b?.[key]) : null;
}
