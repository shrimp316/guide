"""Build reviewed growth adapters from exact APK records, including accessor defaults.

Usage: python scripts/build-spec-efficiency.py <brick_inc_database directory>
No network, no source mutation. Native formula evidence is recorded per family.
"""
import json
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
database = Path(sys.argv[1])
tables = {}
for line in (database / 'data/json/records.jsonl').open(encoding='utf-8'):
    record = json.loads(line)
    if record['table_name'] not in {'Upgrade', 'Weapon', 'EpicMenuSetting', 'AshUpgrade', 'Artifact', 'DimensionalGear', 'EternityCube', 'ArtifactSetting', 'DimensionalGearSetting'}:
        continue
    fields = json.loads(record['values_json']).values()
    values = {}
    for field in fields:
        if field['present']:
            if field['name_confidence'] != 'A' or field['value_confidence'] != 'A':
                raise ValueError(f"Unverified field {record['record_key']} {field['name']}")
            values[field['name']] = field['value']
        elif field['default_confidence'] == 'A':
            values[field['name']] = field['default_value']
        else:
            raise ValueError(f"Unknown default {record['record_key']} {field['name']}")
    values['label'] = record['ko_name'] or values.get('Name') or f"{record['table_name']} {values.get('Id', '')}"
    values['recordKey'] = record['record_key']
    tables.setdefault(record['table_name'], []).append(values)

enums = json.loads((database / 'data/json/enum_values.json').read_text(encoding='utf-8'))
grade_names = {str(row['value']): row['member_name'] for row in enums if row['type_full_name'] == 'MasterExtendedGradeType'}
actions = []
for row in tables['Upgrade']:
    if (row['Name'] or '').startswith('ep_'):
        family, content, kind, group = '에픽 종합 강화', 'epic', 'epic', 'epic_levels'
    elif row['Content'] == 'Doomfire':
        family, content, kind, group = '라그나로크 · 종말의 불', 'ragnarok', 'common', 'doomfire_levels'
    elif row['Content'] == 'DropEnhance':
        family, content, kind, group = '혼돈 통제실 · 추가 드랍', 'chaos_chamber', 'common', 'chaos_levels'
        if row['Id'] in [19071, 19072, 19073]:
            family, content = '라그랑주 · 추가 드랍', 'challenge_lagrange'
    else:
        continue
    actions.append({'id': f"{kind}:{row['Id']}", 'family': family, 'contentId': content, 'kind': kind, 'group': group, 'row': row})
for row in tables['Weapon']:
    if row['EpicUpgradeCost'] and float(row['EpicUpgradeCost']) > 0:
        actions.append({'id': f"epic-weapon:{row['Id']}", 'family': '에픽 무기 강화', 'contentId': 'epic_weapon', 'kind': 'epicWeapon', 'group': 'epic_weapon_levels', 'row': row})
equipment = {row['Id']: row for table in ['Artifact', 'DimensionalGear'] for row in tables[table]}
for row in tables['AshUpgrade']:
    artifact = row['Id'] < 20000
    actions.append({'id': f"ash:{row['Id']}", 'family': '재의 대장간 · 아티팩트' if artifact else '재의 대장간 · 차원 장비', 'contentId': 'ash', 'kind': 'ash', 'group': 'ash_mystic_levels' if artifact else 'ash_system_levels', 'row': row, 'equipment': equipment[row['Id']]})
for row in tables['EternityCube']:
    actions.append({'id': f"eternity:{row['Id']}", 'family': '영원의 함 제작', 'contentId': 'eternity', 'kind': 'eternity', 'group': 'eternity_list', 'row': row})
for row in equipment.values():
    artifact = row['Id'] < 20000
    actions.append({'id': f"merge:{row['Id']}", 'family': '아티팩트 합성·장착' if artifact else '차원 장비 합성·장착',
                    'contentId': 'artifacts' if artifact else 'dimensional_gear', 'kind': 'merge', 'group': None,
                    'row': row, 'equipment': row, 'mergeSetting': tables['ArtifactSetting' if artifact else 'DimensionalGearSetting'][0]})

labels = {
    1: ('보석', 'Gem'), 14: ('룬', 'Rune'), 21: ('지도', 'Map'), 22: ('유적 파편', 'RuinShard'),
    23: ('유적석', 'RuinStone'), 26: ('차원 파편', 'DShard'), 27: ('차원 큐브', 'DCube'),
    100: ('골드', 'Gold'), 102: ('영혼', 'Soul'), 105: ('과학 포인트', 'SciencePoint'),
    107: ('에테르', 'Ether'), 109: ('프리즘 결정', 'PrismCrystal'), 110: ('차원 에너지', 'DStone'),
    112: ('타키온', 'Tachyon'), 114: ('프리즘 스톤', 'PrismStone'), 116: ('신화 토큰', 'MysticToken'),
    120: ('차원 연료', 'DFuel'), 127: ('종말의 재', 'Ash'),
}
local = json.loads((root / 'calc/new-world/data.json').read_text(encoding='utf-8'))
item_names = {number: name for name, number in local['enums']['ItemType'].items()}
resources = {f'{key}:0': {'name': name, 'snapshotKey': snapshot} for key, (name, snapshot) in labels.items()}
for action in actions:
    row = action['row']
    if action['kind'] in ['epic', 'epicWeapon']:
        key, name, snapshot = '1:0', '보석', 'Gem'
    elif action['kind'] == 'ash':
        key, name, snapshot = '127:0', '종말의 재', 'Ash'
    elif action['kind'] == 'eternity':
        for index in range(1, row['ArtifactCount'] + 1):
            item, grade = row[f'Artifact{index}'], row[f'Grade{index}']
            resources[f'artifact:{item}:{grade}'] = {'name': f"미장착 {equipment[item]['label']} (등급 {grade})", 'snapshotKey': None}
        continue
    elif action['kind'] == 'merge':
        for grade, field in grade_names.items():
            if f"Value{field.replace('Legendary', 'Legend')}" in row:
                prefix = 'artifact' if row['Id'] < 20000 else 'gear'
                resources[f"{prefix}:{row['Id']}:{grade}"] = {'name': f"미장착 {row['label']} (등급 {grade})", 'snapshotKey': None}
        continue
    else:
        item, item_id = row['CostType'], row['CostId']
        name, snapshot = labels.get(item, (item_names.get(item, str(item)), item_names.get(item)))
        key = f'{item}:{item_id}'
        if item == 21 and item_id == 1:
            name, snapshot = '황금 지도', None
        elif item_id:
            name, snapshot = f'{name} {item_id}', None
    resources[key] = {'name': name, 'snapshotKey': snapshot}

data = {'schemaVersion': 1, 'dataVersion': '2.7.3',
        'source': {'sha256': record['source_sha256'], 'records': 'data/json/records.jsonl',
                   'native': {'epicCost': '0x4144ecc', 'epicValue': '0x415c934', 'epicApply': '0x3aeec44',
                              'epicWeaponCost': '0x4145230', 'commonCost': '0x4142178', 'commonApply': '0x3aee6b0',
                              'ashCost': '0x415737c', 'ashBonus': '0x41628d0', 'ashApply': '0x3af77d8',
                              'equipmentApply': '0x3ae54d8', 'gearApply': '0x3afcdec', 'artifactEquippedValue': '0x414fa10',
                              'mergeCount': '0x414ea64 / 0x41548b4', 'mergeCost': '0x414ea88 / 0x41548d8',
                              'mergeInventoryCheck': '0x3b7185c'}},
        'epicSetting': tables['EpicMenuSetting'][0], 'gradeNames': grade_names,
        'resources': resources, 'actions': actions}
output = root / 'calc/growth/spec-efficiency-data.json'
output.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
from collections import Counter
print(json.dumps({'actions': len(actions), 'families': dict(Counter(a['kind'] for a in actions))}, ensure_ascii=False))
