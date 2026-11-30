import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { brotliDecompressSync, brotliCompressSync } from 'node:zlib';
import { loadData, initCodec, decodeCode, encodeCode, validateSelection, buildMask, SAMPLE_CODE, suggestPath } from '../../calc/dimension-tech/engine.js';

const data = JSON.parse(await readFile(new URL('../../calc/dimension-tech/data.json', import.meta.url), 'utf8'));
await loadData(data);
await initCodec(await readFile(new URL('../../calc/dimension-tech/vendor/package/pkg.web/brotli_wasm_bg.wasm', import.meta.url)));

test('real game sample: 100 bits and exact export token', async () => {
  const decoded = await decodeCode(SAMPLE_CODE);
  assert.equal(decoded.count, 100);
  assert.equal(decoded.raw, 'effd7cffff3ff8bfff3ff8fff3ff3f');
  assert.equal(decoded.name, '메인');
  assert.equal(await encodeCode(decoded.ids, '메인'), SAMPLE_CODE);
  assert.equal(validateSelection(decoded.ids).valid, true);
});

test('all 120 single bits decode through independent Node Brotli and WASM', async () => {
  for (const node of data.nodes.filter(n => n.circle > 0)) {
    const encoded = await encodeCode([node.id]);
    const compressed = Buffer.from(encoded.match(/\*DT\*([^*]+)\*/)[1], 'base64');
    assert.deepEqual(new Uint8Array(brotliDecompressSync(compressed)), buildMask([node.id]));
    assert.deepEqual((await decodeCode(encoded)).ids, [node.id]);
  }
});

test('general Brotli import accepts compressed, not only stored, payloads', async () => {
  for (const raw of [new Uint8Array(15), new Uint8Array(15).fill(255), Uint8Array.from({ length: 15 }, (_, i) => i * 17)]) {
    const token = `*DT*${brotliCompressSync(raw).toString('base64')}*`;
    const decoded = await decodeCode(token);
    assert.equal(decoded.raw, Buffer.from(raw).toString('hex'));
  }
});

test('canonical data has 121 positions and 60 milestones', () => {
  assert.equal(data.nodes.length, 121);
  assert.equal(new Set(data.nodes.map(n => `${n.x},${n.y}`)).size, 121);
  assert.equal(data.milestones.length, 60);
});

test('sequential gameplay prerequisites, expansion gate and budget', () => {
  assert.equal(validateSelection([16101]).valid, true);
  assert.equal(validateSelection([16102]).valid, false);
  assert.equal(validateSelection([16536]).valid, false);
  assert.deepEqual(validateSelection([16536]).expansionBlockedIds, [16536]);
  assert.equal(validateSelection([16101], 0).overBudget, true);
  assert.equal(validateSelection([99999]).valid, false);
  assert.equal(validateSelection([16101, 16101]).count, 1);
  assert.equal(validateSelection([16001]).count, 0);
});

test('connection helper returns valid directed path', () => {
  const path = suggestPath([], 16201, 100);
  assert.ok(path.ids.includes(16201));
  assert.equal(validateSelection(path.ids).valid, true);
});

test('expansion threshold is 24 previously active nodes, not 24 including itself', () => {
  const normalIds = data.nodes.filter(n => n.circle > 0 && !n.expansion).map(n => n.id);
  const active24 = validateSelection(normalIds).activationOrder.slice(0, 24);
  assert.equal(active24.length, 24);
  const target = data.nodes.find(n => n.expansion && validateSelection([...active24, n.id]).valid);
  assert.ok(target, 'expected at least one adjacent expansion node');
  const below = validateSelection([...active24.slice(0, 23), target.id]);
  assert.ok(below.expansionBlockedIds.includes(target.id));
  assert.equal(validateSelection([...active24, target.id]).valid, true);
});

test('malformed codes fail with readable errors', async () => {
  await assert.rejects(decodeCode('hello'), /DT/);
  await assert.rejects(decodeCode('*DT*abcd*'), /손상/);
  await assert.rejects(decodeCode(`*DT*${brotliCompressSync(Buffer.alloc(2)).toString('base64')}*`), /15바이트/);
});
