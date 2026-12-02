import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { contentCoverage, filterContentCoverage } from '../../calc/growth/content-coverage.js';
import { GROUP_LABELS } from '../../calc/growth/stat-labels.js';

const registry = { contents: [
  { id: 'weapon', name: '무기 강화', category: '기본 성장', groups: ['weapon_levels'], records: ['weapon_unlocked'], tables: ['Weapon'], calculation: 'unverified', scopeNote: '현재 상태 확인 필요' },
  { id: 'beast', name: '신수 각성', category: '신수', groups: ['beast_list'], records: [], tables: ['DivineBeast'], calculation: 'automatic', scopeNote: '각성 범위' },
] };

test('statistics presence never upgrades unverified coverage to automatic or infers completion', () => {
  const snapshot = { g: { weapon_levels: { 1: { n: 100 } }, beast_list: {} }, r: { weapon_unlocked: { n: 10 } } };
  const rows = contentCoverage(registry, snapshot);
  assert.equal(rows[0].calculation, 'unverified');
  assert.equal(rows[0].calculationLabel, '자동 계산 미지원');
  assert.equal(rows[0].itemCount, 1);
  assert.equal(rows[0].hasRelatedStatistics, true);
  assert.equal(rows[1].itemCount, 0);
  assert.equal(rows[1].hasRelatedStatistics, true);
  assert.equal(Object.hasOwn(rows[1], 'ready'), false);
  assert.equal(Object.hasOwn(rows[1], 'complete'), false);
});

test('coverage is visible before import and searching preserves exact status boundaries', () => {
  const rows = contentCoverage(registry);
  assert.ok(rows.every(row => !row.hasSnapshot && !row.hasRelatedStatistics));
  assert.deepEqual(filterContentCoverage(rows, { calculation: 'automatic' }).map(row => row.id), ['beast']);
  assert.deepEqual(filterContentCoverage(rows, { search: 'weapon' }).map(row => row.id), ['weapon']);
  assert.equal(filterContentCoverage(rows, { search: '무기', calculation: 'automatic' }).length, 0);
  assert.throws(() => contentCoverage({ contents: [registry.contents[0], registry.contents[0]] }), /형식/);
});

test('account lifecycle clears scenarios and full-content section is outside hidden snapshot view', async () => {
  const app = await readFile(new URL('../../calc/growth/app.js', import.meta.url), 'utf8');
  const html = await readFile(new URL('../../calc/growth/index.html', import.meta.url), 'utf8');
  assert.match(app, /function clearAccount\(\)\s*\{[\s\S]*?setContentAccount\(null\)/);
  assert.match(app, /function renderAccount\(data\)\s*\{[\s\S]*?setContentAccount\(data\)/);
  assert.ok(html.indexOf('id="all-content"') < html.indexOf('id="snapshot-view"'));
  assert.match(html, /직접 확인한 값에 근거한 시나리오이며, 게임 공식의 자동 계산과 구분합니다/);
  assert.match(html, /직접 확인한 투자를 통합 추천에도 포함/);
});

test('published inventory covers every imported growth group with explicit calculation scope', async () => {
  const inventory = JSON.parse(await readFile(new URL('../../calc/growth/content-registry.json', import.meta.url), 'utf8'));
  const rows = contentCoverage(inventory);
  const covered = new Set(rows.flatMap(row => row.groups));
  assert.equal(inventory.dataVersion, '2.7.3');
  assert.ok(rows.length > 78);
  for (const key of Object.keys(GROUP_LABELS)) assert.ok(covered.has(key), `${key} missing from content inventory`);
  for (const row of rows) {
    assert.ok(row.name && row.scopeNote, `${row.id}: name/scope required`);
    assert.ok(Array.isArray(row.missingInputs), `${row.id}: missing input declaration required`);
  }
});
