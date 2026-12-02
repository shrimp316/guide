import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { applyStateInputs, knownStateValue, stateInputDefinitions } from '../../calc/growth/state-input-model.js';
const names = { upgrades: 'upgrade', additional: 'additional', direct: 'direct', archive: 'archive' };
const sources = Object.fromEntries(await Promise.all(Object.entries(names).map(async ([key, name]) => [key, JSON.parse(await readFile(new URL(`../../calc/growth/${name}-data.json`, import.meta.url), 'utf8'))])));
const definitions = stateInputDefinitions(sources);
const definition = id => definitions.find(row => row.id === id);
const account = () => ({ communityId: 'ABC123', snapshotAt: '2026-12-02T00:00:00Z', snapshot: { v: 1, c: {}, b: {}, r: { rank_max: { n: 100 }, forge_level: { n: 20 } }, g: { beast_list: {}, book_levels: {}, cosmic_lab_levels: {} } } });

test('present empty integer records supply zero only where the domain permits it', () => {
  const snapshot={v:1,r:{rank_max:{},forge_level:{},codex_level:{}}};
  for(const id of ['record:rank_max','record:forge_level']) {
    const def=definition(id);assert.equal(knownStateValue(snapshot,def,def.fields[0]),0);
    assert.equal(knownStateValue({v:1,r:{}},def,def.fields[0]),null);
  }
  const def=definition('record:codex_level');assert.equal(knownStateValue(snapshot,def,def.fields[0]),null);
});

test('missing state is supplemented in a clone with human-readable provenance and no snapshot mutation', () => {
  const original = account(), copy = structuredClone(original);
  const result = applyStateInputs(original, definitions, [{ id: 'record:codex_level', mode: 'missing', values: { n: '2' } }]);
  assert.deepEqual(original, copy);
  assert.equal(result.snapshot.r.codex_level.n, 2);
  assert.deepEqual(result.growthInputProvenance[0], { contentId: 'record:codex_level', content: '금지된 코덱스', field: '현재 코덱스 단계', key: 'n', value: 2, original: null, source: '사용자 입력' });
  assert.equal(result.growthInputContext.communityId, original.communityId);
  assert.equal(result.growthInputContext.kind, 'manual-supplemented-scenario');
});

test('known values require explicit override and restoring original clears changed-field provenance', () => {
  const original = account();
  const change = { id: 'record:forge_level', mode: 'missing', values: { n: 21 } };
  assert.throws(() => applyStateInputs(original, definitions, [change]), /직접 변경/);
  const changed = { ...change, mode: 'override' };
  const result = applyStateInputs(original, definitions, [changed]);
  assert.equal(result.growthInputProvenance[0].original, 20);
  const reverted = applyStateInputs(original, definitions, [changed, { ...changed, values: { n: 20 } }]);
  assert.equal(reverted.growthInputProvenance.length, 0);
  assert.equal(reverted.growthInputContext.kind, 'original-snapshot');
});

test('highest rank stays explicitly highest rank and cannot act as an arbitrary current-level override', () => {
  assert.equal(definition('record:rank_max').fields[0].label, '달성한 최고 랭크');
  assert.throws(() => applyStateInputs(account(), definitions, [{ id: 'weapon:5001', mode: 'override', values: { n: 20 } }]), /지원하지 않는/);
  assert.throws(() => applyStateInputs(account(), definitions, [{ id: 'record:rank_max', mode: 'override', values: { c: 20 } }]), /정수/);
});

test('absent beast requires explicit level, awakening and surge; known beast omitted counters retain verified defaults', () => {
  const id = definitions.find(row => row.kind === 'beast').id;
  const change = { id, mode: 'missing', values: { n: 3 } };
  assert.throws(() => applyStateInputs(account(), definitions, [change]), /모두 입력/);
  assert.throws(() => applyStateInputs(account(), definitions, [{ ...change, values: { n: 3, a: 1, b: 2 } }]), /폭주/);
  const result = applyStateInputs(account(), definitions, [{ ...change, values: { n: 3, a: 2, b: 1 } }]);
  assert.equal(result.growthInputProvenance.length, 3);
  const existing = account(); existing.snapshot.g.beast_list[id.split(':')[1]] = { n: 3 };
  const def = definition(id);
  assert.equal(knownStateValue(existing.snapshot, def, def.fields[1]), 0);
  assert.throws(() => applyStateInputs(existing, definitions, [{ ...change, values: { a: 1 } }]), /직접 변경/);
});

test('library fill and capacity are supplied together and invalid quantity or expansion step is rejected', () => {
  const def=definition('library:25007');
  assert.equal(knownStateValue({g:{book_levels:{25007:{c:100}}}},def,def.fields.find(field=>field.key==='n')),0);
  assert.equal(knownStateValue({g:{book_levels:{25007:{}}}},def,def.fields.find(field=>field.key==='n')),null);
  const change = { id: 'library:25007', mode: 'missing', values: { n: 100, c: 100 } };
  assert.equal(applyStateInputs(account(), definitions, [change]).snapshot.g.book_levels[25007].n, 100);
  for (const values of [{ n: 100 }, { n: 101, c: 100 }, { n: 100, c: 101 }]) assert.throws(() => applyStateInputs(account(), definitions, [{ ...change, values }]), /수용량/);
});

test('research explicit n is known without c; only omitted n requires a verified cap', () => {
  const def = definition('research:307'), field = def.fields[0];
  const original = account();
  assert.equal(knownStateValue(original.snapshot, def, field), null);
  original.snapshot.g.cosmic_lab_levels[307] = { c: 20 };
  assert.equal(knownStateValue(original.snapshot, def, field), 0);
  original.snapshot.g.cosmic_lab_levels[307] = { n: 5 };
  assert.equal(knownStateValue(original.snapshot, def, field), 5);
  original.snapshot.g.cosmic_lab_levels[307] = {};
  assert.equal(knownStateValue(original.snapshot, def, field), null);
  const result = applyStateInputs(original, definitions, [{ id: def.id, mode: 'missing', values: { n: 5 } }]);
  assert.deepEqual(result.snapshot.g.cosmic_lab_levels[307], { n: 5, c: 20 });
  assert.equal(result.growthInputProvenance[0].capSource, '검증된 마스터 연구 상한');
  assert.throws(() => applyStateInputs(original, definitions, [{ id: def.id, mode: 'missing', values: { n: 21 } }]), /범위/);
});

test('blank, noninteger, nonfinite and unknown-key inputs cannot become zero or mutate unrelated state', () => {
  for (const n of ['', null, true, -1, 1.5, '1e3', 'Infinity', Number.MAX_SAFE_INTEGER + 1]) assert.throws(() => applyStateInputs(account(), definitions, [{ id: 'record:codex_level', mode: 'missing', values: { n } }]));
  const original = account();
  const unchanged = applyStateInputs(original, definitions, []);
  assert.equal(unchanged.growthInputProvenance.length, 0);
  assert.deepEqual(unchanged.snapshot, original.snapshot);
  assert.throws(() => applyStateInputs(original, definitions, [{ id: '__proto__', mode: 'override', values: { n: 1 } }]));
});

test('new account and reset are derived from the supplied original rather than previous scenario state', () => {
  const first = account();
  const supplemented = applyStateInputs(first, definitions, [{ id: 'record:codex_level', mode: 'missing', values: { n: 2 } }]);
  const next = account(); next.communityId = 'OTHER1';
  const reset = applyStateInputs(next, definitions);
  assert.equal(reset.snapshot.r.codex_level, undefined);
  assert.equal(reset.growthInputProvenance.length, 0);
  assert.equal(reset.growthInputContext.communityId, 'OTHER1');
  assert.equal(supplemented.snapshot.r.codex_level.n, 2);
});
