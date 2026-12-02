import { BONUS_LABELS } from './stat-labels.js';

// Reuse the original game sprites already shipped by the dimension-tech and
// growth calculators. These represent related effects/content, not item portraits.
// Provenance: dimension-tech/tech-assets.json and growth/assets/icon-manifest.json.
const bonus = (sprite, label) => ({ src: `../dimension-tech/assets/tech/ui_bo_${sprite}.png`, label: `${label} 아이콘`, kind: 'related' });
const growth = (sprite, label) => ({ src: `./assets/icons/${sprite}.png`, label: `${label} 연관 아이콘`, kind: 'related' });
export const STAT_ICONS = Object.freeze(Object.fromEntries([
  [1, 'gold', 'Gold'], [2, 'power', 'Power'], [30, 'all_weapon_dmg', 'AllWeaponDmg'],
  [31, 'all_weapon_spd', '무기 발사 속도'], [51, 'cri_dmg', 'CriDmg'], [53, 'super_cri_dmg', 'SuperCriDmg'],
  [70, 'weapon_enhance_bonus', 'WeaponEnhanceBonus'], [71, 'weapon_enhance_cost_down', 'WeaponEnhanceCostDown'],
  [200, 'block_hp_down', 'BlockHpDown'], [201, 'research_cost_down', 'ResearchCostDown'], [202, 'rank_power_down', 'RankPowerDown'],
  [300, 'prestige_bonus', 'PrestigeBonus'], [320, 'science_point', 'SciencePoint'], [340, 'ether', 'Ether'],
  [350, 'dstone', 'DStone'],
].map(([type, sprite, label]) => [type, bonus(sprite, BONUS_LABELS[label] || label)])));
export const EXTRA_STAT_ICONS = Object.freeze({
  343: growth('ui_ep_tachyon_1', '타키온'), 345: growth('ui_ep_d_fuel_1', '차원 연료'),
  356: growth('ui_ep_collapse_1', '붕괴'), 528: growth('ui_ep_destiny_1', '운명'),
  530: growth('ui_ep_quantum_1', '양자'), 542: growth('ui_ep_ash_1', '종말의 재'),
  553: growth('ui_ep_stellar_energy_1', '스텔라'),
});
export const OBJECTIVE_STAT = Object.freeze({ power: 2, weapon: 30, rank: 202, brick: 200, gold: 1,
  science: 320, quantum: 530, dimension: 350, ether: 340, soul: 300, destiny: 528, ash: 542 });
const related = {};
function assign(ids, icon) { for (const id of ids.split(' ')) related[id] = icon; }
assign('weapons soul_weapon singular_enhance', STAT_ICONS[30]);
assign('research truth_research new_world_research', bonus('enhance_research', '연구'));
assign('rank_field new_world_rank', STAT_ICONS[202]);
assign('prestige', STAT_ICONS[300]);
assign('mining', bonus('mining_speed', '채광'));
assign('forge', bonus('forge_speed', '제련'));
assign('beast_base beast_stages', bonus('enhance_divine_beast', '신수'));
assign('epic_shop', growth('ui_icon_content_epic_upgrade_general', '에픽'));
assign('cards new_world_cards', growth('ui_we_trump_card', '카드'));
assign('soul_altar', bonus('enhance_soul_altar', '영혼 제단'));
assign('science innovation', STAT_ICONS[320]);
assign('devil war_ai golden_cube', growth('ui_ep_battle_atk_1', '전투 성장'));
assign('truth_tree truth_path meditation enlighten', bonus('meditation_time', '명상·수련'));
assign('ascension', growth('ui_we_ascension_light', '승천'));
assign('artifacts mystic_cube', bonus('artifact_drop', '아티팩트'));
assign('tachyon', EXTRA_STAT_ICONS[343]);
assign('exploration simulation', STAT_ICONS[350]);
assign('library_prerequisites library_bonus', growth('ui_icon_content_library', '도서관'));
assign('forbidden_books', growth('ui_book', '금서'));
assign('engine_room dimension_progress dimension_tech', STAT_ICONS[350]);
assign('star_sign', growth('ui_dg_cosmo_star', '별자리'));
assign('carriage cosmic_dial', growth('ui_ep_dial_1', '시간'));
assign('time_bureau_library cosmic_lab_other', growth('ui_icon_content_cosmic_lab_time_crystal', '우주 연구'));
assign('cosmic_box', growth('ui_we_dimension_box', '차원 상자'));
assign('tribunal wheel_of_life', STAT_ICONS[300]);
assign('alliance scanner', growth('ui_af_omega_lens', '관측'));
assign('collapse_protocol collapse collapse_drive', EXTRA_STAT_ICONS[356]);
assign('black_hole', growth('ui_we_blackhole', '블랙홀'));
assign('dimensional_gear system_assist', growth('ui_dg_fractal_core', '차원 시스템'));
assign('oracle', growth('ui_ep_revelation_1', '계시'));
assign('destiny', EXTRA_STAT_ICONS[528]);
assign('quantum network_hub overmind', EXTRA_STAT_ICONS[530]);
assign('stellar', EXTRA_STAT_ICONS[553]);
assign('overmind_depths', growth('ui_af_void_core', '심층'));
assign('singularity singular_space reality', growth('ui_we_singular_point', '특이점'));
assign('challenge_wall', bonus('challenge_wall_block_hp_down', '벽 도전'));
assign('challenge_licence', bonus('challenge_licence_gold', '라이선스'));
assign('challenge_chaos challenge_dive', growth('ui_icon_content_chaos_chamber', '혼돈'));
assign('world_stone', growth('ui_we_prism', '세계석'));
assign('world_tree', growth('ui_dv_world_tree', '세계수'));
assign('clock_tower', growth('ui_ep_dial_1', '시간'));
assign('ark', growth('ui_we_ufo', '방주'));
assign('pioneers', { src: '../pioneers/assets/pioneers_icon_ore.png', label: '개척자 광석 아이콘', kind: 'related' });
assign('faith_orders', growth('ui_dv_seraph', '신앙'));
assign('membership boosters shops_rewards content_expansion', growth('ui_ep_gold_1', '성장 지원'));
export const RELATED_CONTENT_ICONS = Object.freeze(related);
export function statIcon(type) { return STAT_ICONS[type] || EXTRA_STAT_ICONS[type]; }
