// All fixtures in these tests are synthetic. No game-server fixture was captured.
import test from 'node:test';
import assert from 'node:assert/strict';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { decodeSnapshotPayload } from './community-decoder.js';

const encode = value => brotliCompressSync(Buffer.from(value)).toString('base64');

test('synthetic Brotli JSON round trip preserves exact raw numeric text', () => {
  const jsonText = '{"Version":1,"synthetic":true,"number":9007199254740993,"name":"가상 입력"}';
  const result = decodeSnapshotPayload(encode(jsonText));
  assert.equal(result.jsonText, jsonText);
  assert.equal(result.document.synthetic, true);
  assert.equal(result.format, 'base64/brotli/utf8-json');
});

test('rejects truncated, invalid and wrong-compression payloads', () => {
  const encoded = encode('{"synthetic":true}');
  assert.throws(() => decodeSnapshotPayload(encoded.slice(0, -4)));
  assert.throws(() => decodeSnapshotPayload('***'));
  assert.throws(() => decodeSnapshotPayload(''));
  assert.throws(() => decodeSnapshotPayload(gzipSync(Buffer.from('{}')).toString('base64')));
  const trailing = Buffer.concat([Buffer.from(encoded, 'base64'), Buffer.from([0, 1])]).toString('base64');
  assert.throws(() => decodeSnapshotPayload(trailing), /trailing bytes/);
});

test('rejects invalid UTF-8, non-JSON and non-object JSON', () => {
  assert.throws(() => decodeSnapshotPayload(brotliCompressSync(Buffer.from([255])).toString('base64')), /UTF-8 JSON/);
  for (const value of ['null', '42', '[]', 'not json']) assert.throws(() => decodeSnapshotPayload(encode(value)));
});

test('enforces compressed and decompressed byte limits', () => {
  const large = encode(JSON.stringify({ synthetic: true, text: 'A'.repeat(10000) }));
  assert.throws(() => decodeSnapshotPayload(large, { maxOutputBytes: 128 }), /output limit/);
  assert.throws(() => decodeSnapshotPayload(large, { maxCompressedBytes: 1 }));
  assert.throws(() => decodeSnapshotPayload(large, { maxOutputBytes: Infinity }));
});

test('permits normal base64 line wrapping', () => {
  const wrapped = encode('{"synthetic":true}').replace(/.{4}/g, '$&\r\n');
  assert.equal(decodeSnapshotPayload(wrapped).document.synthetic, true);
});
