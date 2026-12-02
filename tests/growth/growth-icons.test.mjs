import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { getGrowthIcon } from '../../calc/growth/growth-icons.js';

test('item icon resolution preserves source sheet namespaces and legacy wrappers', () => {
  const beast = getGrowthIcon({ id: 'beast:9006:awakening', name: '녹새 각성' });
  assert.equal(beast.kind, 'item');
  assert.match(beast.src, /ui_dv_noxae\.png$/);
  assert.deepEqual(getGrowthIcon({ id: 'existing:beast:9006:awakening:5', name: '녹새 각성' }), beast);
  assert.equal(getGrowthIcon({ id: 'epic:4004' }).kind, 'item');
  assert.match(getGrowthIcon({ id: 'merge:15004' }).src, /ui_af_solar_reactor\.png$/);
  assert.equal(getGrowthIcon({ id: 'ash:15004' }).src, getGrowthIcon({ id: 'merge:15004' }).src);
  assert.equal(getGrowthIcon({ id: 'beast:15004:awakening' }).src, null);
});

test('content fallbacks are explicit and unrecognized input never builds an arbitrary URL', () => {
  for (const id of ['forbidden:26001', 'library-fill:25001', 'archive:codex', 'cosmic-library:313', 'eternity:1', 'common:19071']) {
    assert.equal(getGrowthIcon({ id }).kind, 'content', id);
  }
  assert.match(getGrowthIcon({ id: 'forbidden:26001' }).label, /공통/);
  assert.equal(getGrowthIcon({ id: '../../private', name: '알 수 없음' }).src, null);
  assert.equal(getGrowthIcon({ id: 'unknown', name: '알 수 없음' }).fallback, '알');
});

test('all mapped source-backed sprites exist with intact hashes and cover efficiency actions', async () => {
  const manifest = JSON.parse(await readFile(new URL('../../calc/growth/assets/icon-manifest.json', import.meta.url), 'utf8'));
  const data = JSON.parse(await readFile(new URL('../../calc/growth/spec-efficiency-data.json', import.meta.url), 'utf8'));
  for (const action of data.actions) assert.ok(getGrowthIcon(action).src, action.id);
  for (const [sprite, info] of Object.entries(manifest.sprites)) {
    const bytes = await readFile(new URL(`../../calc/growth/${info.file}`, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), info.sha256, sprite);
    assert.ok(info.spriteResourceId && info.sourceSha256 && info.width > 0 && info.height > 0, sprite);
  }
});

test('related icons distinguish blessing effects and preserve exact supplemental item identities', () => {
  assert.match(getGrowthIcon({ id: 'advanced:Destiny:2', contentId: 'destiny', iconStatTypes: [2] }).src, /ui_bo_power\.png$/);
  assert.match(getGrowthIcon({ id: 'advanced:Destiny:4', contentId: 'destiny', iconStatTypes: [30] }).src, /ui_bo_all_weapon_dmg\.png$/);
  assert.equal(getGrowthIcon({ id: 'supp:weapon:5002', iconStatTypes: [30] }).src, getGrowthIcon({ id: 'epic-weapon:5002' }).src);
  assert.equal(getGrowthIcon({ id: 'supp:equip:15004' }).src, getGrowthIcon({ id: 'merge:15004' }).src);
});

test('every registered content has an existing icon and shared effect assets resolve', async () => {
  const registry = JSON.parse(await readFile(new URL('../../calc/growth/content-registry.json', import.meta.url), 'utf8'));
  const { STAT_ICONS, EXTRA_STAT_ICONS } = await import('../../calc/growth/growth-related-icons.js');
  const icons = [...registry.contents.map(content => getGrowthIcon({ contentId: content.id })), ...Object.values(STAT_ICONS), ...Object.values(EXTRA_STAT_ICONS)];
  for (const icon of icons) {
    assert.ok(icon.src, icon.label);
    const bytes = await readFile(new URL(`../../calc/growth/${icon.src}`, import.meta.url));
    assert.equal(bytes.subarray(1,4).toString(), 'PNG', icon.src);
  }
});
