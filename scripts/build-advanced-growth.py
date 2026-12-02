"""Extract verified advanced growth tables (native formula evidence in adapter)."""
import json
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
db = Path(sys.argv[1])
selected = {'SingularityUpgrade', 'SingularityDepth', 'SingularSpace', 'RealityUpgrade',
            'Revelation', 'Destiny', 'OracleSetting', 'Exploration', 'ExplorationSetting',
            'CollapseDrive', 'DimensionBlackHole', 'SuperSingularSpaceSetting'}
tables = {}
for line in (db / 'data/json/records.jsonl').open(encoding='utf-8'):
    record = json.loads(line)
    if record['table_name'] not in selected:
        continue
    values = {}
    for f in json.loads(record['values_json']).values():
        if f['present'] and f['name_confidence'] == f['value_confidence'] == 'A':
            values[f['name']] = f['value']
        elif not f['present'] and f['default_confidence'] == 'A':
            values[f['name']] = f['default_value']
    values['label'] = record['ko_name'] or values.get('Name') or record['record_key']
    tables.setdefault(record['table_name'], []).append(values)
base = json.loads((root / 'calc/growth/full-growth-data.json').read_text(encoding='utf-8'))
source = {**base['source'], 'evidence': ['advanced-growth.js: native addresses in module header']}
data = {'schemaVersion': 1, 'dataVersion': base['dataVersion'], 'source': source,
        'resources': base['resources'], 'statNames': base['statNames'], 'sheets': tables}
(root / 'calc/growth/advanced-growth-data.json').write_text(json.dumps(data, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
print(json.dumps({k: len(v) for k, v in tables.items()}))
