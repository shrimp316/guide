"""Extract additional growth actions without guessing absent master fields.

Usage: python scripts/build-full-growth-data.py <brick_inc_database>
Formula implementations/evidence live in full-growth-adapters.js. An extracted
record is not, by itself, a claim that the corresponding formula is supported.
"""
import json
import sys
from collections import Counter
from pathlib import Path

root = Path(__file__).resolve().parents[1]
database = Path(sys.argv[1])
selected = {'Upgrade', 'Innovation', 'InnovationSetting', 'DevilOrder', 'DevilOrderSetting',
            'WarAI', 'GoldenCube', 'GoldenCubePower', 'GoldenCubeSetting', 'TruthUpgrade',
            'QuantumUpgrade', 'NetworkHub', 'CosmicLab', 'RoyalCarriage', 'CosmicBoxUpgrade',
            'OvermindStellar', 'OvermindHyper', 'OvermindQuantum', 'Weapon', 'WeaponSetting', 'DivineBeast', 'SoulAltar', 'Block', 'StarSign', 'Card', 'Library', 'Exploration', 'DimensionTech'}
tables = {}
for line in (database / 'data/json/records.jsonl').open(encoding='utf-8'):
    record = json.loads(line)
    if record['table_name'] not in selected:
        continue
    values, unknown = {}, []
    for field in json.loads(record['values_json']).values():
        if field['present'] and field['name_confidence'] == field['value_confidence'] == 'A':
            values[field['name']] = field['value']
        elif not field['present'] and field['default_confidence'] == 'A':
            values[field['name']] = field['default_value']
        else:
            unknown.append(field['name'])
    values.update(label=record['ko_name'] or values.get('Name') or f"{record['table_name']} {values.get('Id', '')}",
                  recordKey=record['record_key'])
    if unknown:
        values['unknownFields'] = unknown
    tables.setdefault(record['table_name'], []).append(values)

registry = json.loads((root / 'calc/growth/content-registry.json').read_text(encoding='utf-8'))
families = {row['id']: row for row in registry['contents']}
legacy = json.loads((root / 'calc/growth/spec-efficiency-data.json').read_text(encoding='utf-8'))
existing_upgrade = {a['row']['Id'] for a in legacy['actions'] if a['kind'] in ['common', 'epic']}
direct = json.loads((root / 'calc/growth/direct-data.json').read_text(encoding='utf-8'))
existing_cosmic = {row['Id'] for row in direct.get('cosmicLab', [])}
actions = []

def add(table, row, content, group, formula, **extra):
    actions.append({'id': f"full:{table}:{row['Id']}", 'contentId': content,
                    'family': families[content]['name'], 'group': group, 'table': table,
                    'formula': formula, 'row': row, **extra})

common = {'Miracle': ('oracle', 'miracle_levels'),
          'DimensionalAllianceConnector': ('alliance', None),
          'Meditation': ('meditation', 'meditation_max'),
          'TruthPathUpgrade': ('truth_path', 'truth_path_max'),
          'DimensionalAllianceScanner': ('scanner', 'scanner_levels')}
for row in tables['Upgrade']:
    if row['Id'] in existing_upgrade or row.get('IsTierBasic'):
        continue
    if row['Content'] is None:
        add('Upgrade', row, 'research', 'research_levels', 'research', currentIsHistorical=True)
    elif row['Content'] in common:
        content, group = common[row['Content']]
        # Future skill rewards are supplied by the existing training adapter;
        # adding their cap bonuses again would double-count their effect.
        if content in ['meditation', 'truth_path', 'scanner']:
            continue
        add('Upgrade', row, content, group, 'upgrade')

for table, content, group, formula in [
    ('TruthUpgrade', 'truth_research', 'truth_research_levels', 'truth'),
    ('QuantumUpgrade', 'quantum', 'quantum_upgrades', 'quantum'),
    ('NetworkHub', 'network_hub', 'hub_levels', 'hub'),
    ('RoyalCarriage', 'carriage', 'carriage_levels', 'carriage'),
    ('CosmicBoxUpgrade', 'cosmic_box', None, 'cosmicBox'),
    ('OvermindStellar', 'overmind', 'stellar_enhance_levels', 'stellar'),
    ('OvermindHyper', 'overmind_depths', 'hyper_levels', 'hyper'),
    ('OvermindQuantum', 'overmind', 'quantum_enhance_levels', 'overmindQuantum'),
]:
    for row in tables[table]:
        add(table, row, content, group, formula)
for row in tables['CosmicLab']:
    if row['Id'] not in existing_cosmic:
        add('CosmicLab', row, 'cosmic_lab_other', 'cosmic_lab_levels', 'cosmic')
for row in tables['Innovation']:
    kind = row['Id'] // 1000
    if 2900 <= row['Id'] < 3000:
        continue
    add('Innovation', row, 'innovation', {11: 'innovation_levels', 5: 'innovation_weapon_levels', 2: 'innovation_brick_levels'}.get(kind),
        'innovation' if kind == 11 else 'innovationTarget')
for row in tables['DevilOrder']:
    if row['IsNewWorld']:
        continue
    add('DevilOrder', row, 'devil', {0: 'corruption_levels', 2: 'decay_levels', 9: 'curse_levels'}.get(row['Id'] // 1000), 'devil')
for row in tables['WarAI']:
    add('WarAI', row, 'war_ai', 'war_altar_levels' if row['TargetType'] == 232 else 'war_research_levels', 'war')
for row in tables['GoldenCube']:
    if row['Id'] // 1000 not in [9, 11]:
        continue
    add('GoldenCube', row, 'golden_cube', 'golden_cube_beast_levels' if row['Id'] // 1000 == 9 else 'golden_cube_innovation_levels', 'cube')

enums = json.loads((database / 'data/json/enum_values.json').read_text(encoding='utf-8'))
item_enum = json.loads((root / 'calc/new-world/data.json').read_text(encoding='utf-8'))['enums']['ItemType']
items = {value: name for name, value in item_enum.items()}
stats = {str(e['value']): e['member_name'] for e in enums if e['type_full_name'] == 'MasterUpgradeType'}
resources = dict(legacy['resources'])
for item, name in items.items():
    resources.setdefault(f'{item}:0', {'name': name, 'snapshotKey': name})
resources.update({'100:0': {'name': '골드', 'snapshotKey': 'Gold'},
                  '115:0': {'name': '진리의 결정', 'snapshotKey': None},
                  '125:0': {'name': '양자 포인트', 'snapshotKey': 'QuantumPoint'}})
data = {'schemaVersion': 1, 'dataVersion': '2.7.3',
        'source': {'sha256': registry['source']['sourceSha256'], 'records': 'data/json/records.jsonl',
                   'evidence': ['calc/new-world/engine/expr_x.js', 'calc/new-world/engine/expr_y.js',
                                'calc/new-world/engine/status/soul_science.js', 'full-growth-adapters.js']},
        'families': list(families.values()), 'actions': actions, 'resources': resources, 'statNames': stats,
        'settings': {k: v[0] for k, v in tables.items() if k.endswith('Setting')},
        'targets': {k: v for k, v in tables.items() if k in ['Upgrade', 'Innovation', 'DivineBeast', 'Weapon', 'QuantumUpgrade', 'SoulAltar', 'Block', 'StarSign', 'Card', 'Library', 'Exploration']}}
# AddDimensionTechs is the only AddEnhance producer; only these nodes can
# change a DivineBeast's ordinary raw effect (singular enhancement is battle-only).
data['targets']['DimensionTech'] = [row for row in tables['DimensionTech'] if 382 in row['TypeList']]
data['targets']['DimensionTechIds'] = [row['Id'] for row in tables['DimensionTech'] if row['Circle'] > 0]
(root / 'calc/growth/full-growth-data.json').write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'actions': len(actions), 'formulas': dict(Counter(a['formula'] for a in actions))}, ensure_ascii=False))
