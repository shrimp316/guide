// Display labels only. These do not establish current-level semantics or game formulas.
// Verified resource labels follow the Korean text already bundled in new-world/data.json.
// Unknown keys deliberately retain their server spelling.
export const CURRENCY_LABELS = Object.freeze({
  Gold: '골드', Power: '파워', Soul: '영혼', SciencePoint: '과학 포인트',
  Ether: '에테르', Tachyon: '타키온 연료', DFuel: '차원 연료',
  DStone: '차원 에너지', CollapsePoint: '붕괴 포인트',
  DestinyEnergy: '운명 에너지', QuantumPoint: '양자 포인트',
  StellarEnergy: '스텔라 에너지', Rune: '룬',
});

export const BONUS_LABELS = Object.freeze({
  Gold: '골드 획득량 보너스', Power: '파워 획득량 보너스',
  PrestigeBonus: '영혼 획득량 보너스', SciencePoint: '과학 포인트 생산량 보너스',
  Ether: '에테르 생산량 보너스', Tachyon: '타키온 연료 생산량 보너스',
  DFuel: '차원 연료 생산량 보너스', DStone: '차원 에너지 생산량 보너스',
  CollapsePoint: '붕괴 포인트 획득량 보너스', DestinyEnergy: '운명 에너지 생산량 보너스',
  QuantumPoint: '양자 포인트 생산량 보너스', StellarEnergy: '스텔라 에너지 획득량 보너스',
  Rune: '룬 획득량 보너스', WeaponEnhanceCostDown: '무기 구입 및 강화 비용 보너스',
  AllWeaponDmg: '모든 무기 대미지 보너스', WeaponEnhanceBonus: '무기 강화 효과 보너스',
  CriDmg: '치명타 대미지 보너스', SuperCriDmg: '슈퍼 치명타 대미지 보너스',
  ResearchCostDown: '연구 비용 보너스', RankPowerDown: '랭크업에 필요한 파워 보너스',
  BlockHpDown: '모든 벽돌 내구도 보너스', BattleHp: '전투 생명력 보너스',
  BattleAtk: '전투 공격력 보너스',
});

// Section descriptions are translations of server identifiers, not claims about exact
// in-game screen titles. Retain the identifier alongside a label in diagnostic views.
export const GROUP_LABELS = Object.freeze({
  membership_list: '멤버십', booster_levels: '부스터', planet_levels: '행성 채광',
  weapon_levels: '무기 레벨 통계', research_levels: '연구 레벨 통계', beast_list: '신수',
  epic_levels: '에픽 강화', epic_weapon_levels: '에픽 무기 강화', epic_shop_list: '에픽 상점',
  card_levels: '카드 레벨 통계', mythic_levels: '신화 카드',
  soul_upgrade_levels: '영혼 업그레이드 통계', soul_enhance_levels: '영혼 강화 통계',
  science_production: '과학 생산', innovation_levels: '혁신',
  innovation_weapon_levels: '무기 혁신', innovation_brick_levels: '벽돌 혁신',
  corruption_levels: '타락', decay_levels: '부패', curse_levels: '저주',
  learning_bonus: '학습 보너스', war_research_levels: '전쟁 연구', war_altar_levels: '전쟁 제단',
  golden_power_levels: '황금 파워', golden_cube_beast_levels: '황금 큐브 신수',
  golden_cube_innovation_levels: '황금 큐브 혁신', meditation_skills: '명상 기술',
  meditation_max: '명상 상한', meditation_bonus: '명상 보너스',
  truth_path_cells: '진리의 길 칸', truth_path_max: '진리의 길 상한', truth_path_bonus: '진리의 길 보너스',
  truth_research_levels: '진리 연구', mystic_items: '신비 아이템', eternity_list: '영원 항목',
  tachyon_production: '타키온 생산', chaos_levels: '혼돈 강화', zone_dims: '탐사 구역 차원',
  simulation_levels: '시뮬레이션', civil_levels: '문명 단계', book_levels: '서적', forbidden_books: '금서',
  star_sign_distances: '별자리 거리', carriage_levels: '열차', cosmic_lab_levels: '우주 연구소',
  sentence_levels: '문장', blackhole_list: '블랙홀', drive_levels: '드라이브',
  alliance_bonus: '동맹 보너스', scanner_skills: '스캐너 기술', scanner_levels: '스캐너 강화',
  miracle_levels: '기적', revelation_levels: '계시', destiny_vault: '운명 저장고',
  quantum_production: '양자 생산', quantum_upgrades: '양자 업그레이드', hub_levels: '허브',
  element_levels: '원소 레벨 통계', spectro_counts: '스펙트럼', quantum_enhance_levels: '양자 강화',
  stellar_enhance_levels: '스텔라 강화', quantization_levels: '양자화', observer_bonus: '관측 보너스',
  hyper_levels: '하이퍼 강화', system_items: '시스템 아이템', doomfire_levels: '종말의 불꽃',
  ash_mystic_levels: '재: 신비 강화', ash_system_levels: '재: 시스템 강화',
  depth_levels: '심층', singular_research_levels: '특이 연구', singular_enhance_parts: '특이 강화 부위',
  compass_axes: '나침반 축', axis_horizon_list: '축 지평선', reality_list: '현실',
  possibility_list: '가능성', dive_objectives: '다이브 목표', dive_missions: '다이브 임무',
  nw_ranks: '신세계 랭크 통계',
});

export const RECORD_LABELS = Object.freeze({
  rank_max: '최고 랭크', booster_time: '부스터 시간', forge_level: '제련 레벨',
  forge_count: '제련 횟수', weapon_unlocked: '해금 무기', research_tier: '연구 티어',
  field_max: '최고 필드', beast_count: '신수 수', soul_altar_level: '영혼 제단 레벨',
  science_rank: '과학 랭크', devil_rank: '악마 랭크', war_rank: '전쟁 랭크',
  learning_count: '학습 횟수', cube_rank: '큐브 랭크', tree1_nodes: '진리의 나무 1 활성 노드 기록',
  tree2_nodes: '진리의 나무 2 활성 노드 기록', meditation_count: '명상 횟수',
  enlighten_step: '득도 단계', ascension_step: '승천 단계', simulation_core: '시뮬레이션 코어',
  book_made: '제작 서적', codex_level: '코덱스 레벨', voyage_distance: '항해 거리',
  dial_count: '다이얼 횟수', dimension_rank: '차원 랭크', protocol_step: '프로토콜 단계',
  creation_level: '차원 생성 레벨 기록', collapse_level: '차원 붕괴 레벨 기록',
  accel_bonus: '가속 보너스 기록', amplify_bonus: '증폭 보너스', tech_nodes: '차원 기술 활성 노드 기록',
  alliance_scan: '동맹 스캔', connector_count: '연결기 수', connector_max: '연결기 최대값',
  amplifier_step: '증폭기 단계', miracle_count: '기적 횟수', destiny_rank: '운명 랭크',
  quantum_rank: '양자 랭크', overdrive_count: '오버드라이브 횟수', spectro_total: '스펙트럼 합계',
  quantization_cycle: '양자화 주기', observer_cycle: '관측 주기', doom_rank: '종말 랭크',
  rune_burned: '소모 룬', depth_step: '심층 단계', wall_distance: '영겁의 벽 거리',
  licence_rank: '라이선스 랭크', licence_gold: '라이선스 골드', chaos_stage: '혼돈 사원 스테이지 기록',
  lagrange_stage: '라그랑주 포인트 스테이지 기록',
});

// Scope lookup by group: unrelated master sheets reuse the same numeric IDs.
export const GROUP_TABLES = Object.freeze({
  weapon_levels: 'Weapon', epic_weapon_levels: 'Weapon', soul_upgrade_levels: 'Weapon',
  soul_enhance_levels: 'Weapon', innovation_weapon_levels: 'Weapon',
  research_levels: 'Upgrade', epic_levels: 'Upgrade', war_research_levels: 'Upgrade',
  meditation_max: 'Upgrade', truth_path_max: 'Upgrade', chaos_levels: 'Upgrade',
  scanner_levels: 'Upgrade', miracle_levels: 'Upgrade', doomfire_levels: 'Upgrade',
  card_levels: 'Card', mythic_levels: 'Card', beast_list: 'DivineBeast',
  curse_levels: 'DivineBeast', golden_cube_beast_levels: 'DivineBeast',
  innovation_levels: 'Innovation', golden_cube_innovation_levels: 'Innovation',
  innovation_brick_levels: 'Block', decay_levels: 'Block', corruption_levels: 'DevilOrder',
});

export function getStatLabel(section, key) {
  const dictionaries = { c: CURRENCY_LABELS, b: BONUS_LABELS, g: GROUP_LABELS, r: RECORD_LABELS };
  return dictionaries[section]?.[key] || String(key);
}

export function getItemLabel(group, id, masterData) {
  const table = GROUP_TABLES[group];
  if (!table) return String(id);
  const rows = masterData?.sheets?.[table];
  if (!Array.isArray(rows)) return String(id);
  const row = rows.find(item => String(item.Id) === String(id));
  const name = row?.Name && masterData?.text?.[`name_${row.Name}`];
  return typeof name === 'string' && name ? name : String(id);
}
