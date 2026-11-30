import { brotliDecompressSync } from 'node:zlib';
import { createHash } from 'node:crypto';

/**
 * Transport decoder derived from Android 2.7.3 static code.
 * Does not infer response field names, snapshot completeness, current-vs-record
 * semantics or number units. Keep jsonText for lossless numeric preservation.
 * Validated against one authenticated version-1 response on 2026-11-30.
 * Other versions and snapshot semantics still require independent validation.
 */
export function decodeSnapshotPayload(encoded, { maxCompressedBytes = 8 * 1024 * 1024, maxOutputBytes = 16 * 1024 * 1024 } = {}) {
  if (typeof encoded !== 'string' || !encoded.trim()) throw new Error('Snapshot payload must be a non-empty base64 string.');
  for (const limit of [maxCompressedBytes, maxOutputBytes]) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 64 * 1024 * 1024) throw new Error('Decoder size limit must be between 1 byte and 64 MiB.');
  }
  // Bound allocation before removing permitted whitespace.
  if (encoded.length > Math.ceil(maxCompressedBytes / 3) * 4 + 4096) throw new Error('Compressed snapshot exceeds size limit.');
  const compact = encoded.replace(/[\t\n\r ]/g, '');
  if (compact.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) throw new Error('Snapshot payload is not complete standard base64.');
  const compressed = Buffer.from(compact, 'base64');
  if (!compressed.length || compressed.length > maxCompressedBytes) throw new Error('Compressed snapshot size is invalid.');
  if (compressed.toString('base64') !== compact) throw new Error('Snapshot base64 contains invalid padding bits.');
  let result;
  try {
    result = brotliDecompressSync(compressed, { maxOutputLength: maxOutputBytes, info: true });
  } catch {
    throw new Error('Snapshot is not a complete Brotli stream, or exceeds the output limit.');
  }
  if (result.engine.bytesWritten !== compressed.length) throw new Error('Snapshot contains trailing bytes after the Brotli stream.');
  let jsonText;
  let document;
  try {
    jsonText = new TextDecoder('utf-8', { fatal: true }).decode(result.buffer);
    document = JSON.parse(jsonText);
  } catch {
    throw new Error('Snapshot is not valid UTF-8 JSON.');
  }
  if (!document || typeof document !== 'object' || Array.isArray(document)) throw new Error('Snapshot JSON must be an object.');
  return {
    format: 'base64/brotli/utf8-json',
    compressedBytes: compressed.length,
    decompressedBytes: result.buffer.length,
    payloadSha256: createHash('sha256').update(compressed).digest('hex'),
    jsonText,
    document,
  };
}
