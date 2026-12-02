"""Extract exact master records used by the supplementary growth adapters."""
import json
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
database = Path(sys.argv[1])
names = {'Card', 'CardLevel', 'UltimateCardLevel', 'Weapon', 'WeaponSetting',
         'SoulMenuSetting', 'SoulAltar', 'ScienceSetting', 'NexusSetting',
         'GoldenCube', 'WorldStoneUpgrade', 'WorldStoneSetting', 'Ark', 'ArkSetting', 'ArkCircuit',
         'MysticCubeSetting', 'DimensionalSystemSetting', 'Artifact', 'DimensionalGear', 'WarAI', 'TachyonSetting'}
sheets = {}
for line in (database / 'data/json/records.jsonl').open(encoding='utf-8'):
    record = json.loads(line)
    if record['table_name'] not in names:
        continue
    values = {}
    for field in json.loads(record['values_json']).values():
        if field['present']:
            if field['name_confidence'] != 'A' or field['value_confidence'] != 'A':
                raise ValueError(f"Unverified field {record['record_key']} {field['name']}")
            values[field['name']] = field['value']
        elif field['default_confidence'] == 'A':
            values[field['name']] = field['default_value']
        else:
            raise ValueError(f"Unverified default {record['record_key']} {field['name']}")
    values['label'] = record['ko_name'] or values.get('Name') or record['record_key']
    values['recordKey'] = record['record_key']
    if record['table_name'].endswith('Setting'):
        sheets[record['table_name']] = values
    else:
        sheets.setdefault(record['table_name'], []).append(values)
enums = json.loads((database / 'data/json/enum_values.json').read_text(encoding='utf-8'))
resources = {f"{r['value']}:0": {'name': r['member_name'], 'snapshotKey': r['member_name']}
             for r in enums if r['type_full_name'] == 'MasterElementType' and 0 < r['value'] < 200}
labels = {'100:0': '골드', '101:0': '파워', '102:0': '영혼', '103:0': '마법서', '105:0': '과학 포인트',
          '109:0': '프리즘 결정', '125:0': '양자 포인트', '132:0': '세계 수정', '153:0': '마나',
          '118:0': '카드 주형', '116:0': '신화 토큰', '25:0': '프리즘 카드', '26:0': '차원 파편'}
for key, label in labels.items():
    resources[key]['name'] = label
grades={str(r['value']):r['member_name'] for r in enums if r['type_full_name']=='MasterExtendedGradeType'}
out = {'schemaVersion': 1, 'dataVersion': '2.7.3', 'sheets': sheets, 'resources': resources, 'gradeNames':grades,
       'dimensionTech': json.loads((root / 'calc/dimension-tech/data.json').read_text(encoding='utf-8')),
       'source': {'records': 'brick_inc_database/data/json/records.jsonl',
                  'formulas': ['calc/new-world/engine/expr_x.js', 'calc/new-world/engine/expr_y.js',
                               'calc/new-world/engine/master.js', 'calc/new-world/engine/status/soul_science.js',
                               'calc/new-world/engine/status/cards_stone.js', 'calc/new-world/engine/world_stone.js']}}
(root / 'calc/growth/supplementary-growth-data.json').write_text(json.dumps(out, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(f"Extracted {sum(len(v) if isinstance(v, list) else 1 for v in sheets.values())} master records")
