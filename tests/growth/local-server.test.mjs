import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { startCommunityServer } from '../../server/local-community-server.mjs';
import { createSessionStore } from '../../server/community-session-store.js';

async function temporary(t) {
  const parent = resolve(tmpdir());
  const directory = await mkdtemp(join(parent, 'brick-community-test-'));
  t.after(async () => {
    // Delete only the verified, freshly-created test directory.
    assert.ok(resolve(directory).startsWith(parent + sep + 'brick-community-test-'));
    await rm(directory, { recursive: true, force: true });
  });
  return directory;
}

test('session storage survives round-trip without plaintext tokens on Windows', async t => {
  const directory = await temporary(t);
  const store = createSessionStore(directory);
  assert.equal(await store.load(), null);
  const token = 'synthetic-test-session-only';
  await store.save({ sessionToken: token });
  assert.deepEqual(await store.load(), { sessionToken: token });
  if (process.platform === 'win32') assert.ok(!(await readFile(join(directory, 'session.dpapi'), 'utf8')).includes(token));
  await store.save({ sessionToken: 'rotated-synthetic-token' });
  assert.deepEqual(await store.load(), { sessionToken: 'rotated-synthetic-token' });
});

test('local route serves the app and blocks private files and cross-origin lookups', async t => {
  const directory = await temporary(t);
  let lookups = 0;
  const server = await startCommunityServer({ port: 0, store: { directory }, client: { lookup: async id => { lookups++; return { communityId: id }; } } });
  t.after(() => new Promise(done => server.close(done)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const result = await fetch(base + '/api/community-stats?id=ABC123');
  assert.deepEqual(await result.json(), { ok: true, communityId: 'ABC123' });
  const index = await fetch(base + '/calc/growth/index.html');
  assert.equal(index.status, 200);
  for (const path of ['/SERVER/community-session-store.js', '/server/community-client.js', '/package.json', '/.env']) assert.equal((await fetch(base + path)).status, 404);
  assert.equal((await fetch(base + '/api/community-stats?id=ABC123', { headers: { Origin: 'https://unrelated.example' } })).status, 403);
  assert.equal((await fetch(base + '/api/community-stats?id=ABC123', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
  assert.equal(lookups, 1);
});

test('an empty lock cannot be stolen while another server writes its owner PID', async t => {
  const directory = await temporary(t);
  await writeFile(join(directory, 'server.lock'), '');
  await assert.rejects(startCommunityServer({ port: 0, store: { directory }, client: {} }));
  assert.ok((await readdir(directory)).includes('server.lock'));
});
