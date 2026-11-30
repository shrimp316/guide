import test from 'node:test';
import assert from 'node:assert/strict';
import { brotliCompressSync } from 'node:zlib';
import { createCommunityClient, normalizeCommunityId } from '../../server/community-client.js';

const snapshot = { v: 1, t: 1796042507, r: {}, g: {}, c: { Power: { c: 12, m: 300 } }, b: {}, u: [], x: [] };
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const token = (suffix = 'one') => ({ idToken: `secret-access-${suffix}`, sessionToken: `secret-session-${suffix}`, expiresIn: 3599 });
const stats = (value = snapshot) => json({ status: 'SUCCESS', stats: brotliCompressSync(Buffer.from(JSON.stringify(value))).toString('base64') });
const profile = id => json({ status: 'SUCCESS', communityId: id, nickname: '합성 테스트' });

function harness(overrides = {}) {
  const calls = [];
  const saved = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (url.includes('/authentication/')) return json(token());
    if (url.endsWith('/profile')) return profile(url.split('/').at(-2));
    return stats();
  };
  const client = createCommunityClient({ fetchImpl, allowAnonymous: true, saveSession: async value => { saved.push(value); }, ...overrides });
  return { client, calls, saved };
}

test('ID validation rejects paths, query injection and unverified formats before network access', () => {
  assert.equal(normalizeCommunityId(' n3s0oq '), 'N3S0OQ');
  for (const input of ['', '../abc', 'abc/xy', 'ABC123?', '12345', '1234567', '한글1234', null]) {
    assert.throws(() => normalizeCommunityId(input), { code: 'community-invalid-community-id', status: 400 });
  }
});

test('lookup authenticates normally, returns decoded snapshot and never returns credentials', async () => {
  const { client, calls, saved } = harness();
  const result = await client.lookup('N3S0OQ');
  assert.equal(result.communityId, 'N3S0OQ');
  assert.deepEqual(result.snapshot, snapshot);
  assert.equal(result.snapshotAt, '2026-11-30T12:41:47.000Z');
  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0], { sessionToken: token().sessionToken });
  assert.equal(calls.filter(c => c.url.includes('/authentication/anonymous')).length, 1);
  assert.equal(calls[1].options.headers.Authorization, `Bearer ${token().idToken}`);
  assert.ok(calls.every(c => c.options.redirect === 'error' && c.options.signal));
  assert.doesNotMatch(JSON.stringify(result), /secret-access|secret-session/);
});

test('concurrent identical lookups share auth and upstream requests; different IDs share auth only', async () => {
  const { client, calls } = harness();
  const result = await Promise.all([client.lookup('ABC123'), client.lookup('abc123'), client.lookup('DEF456')]);
  assert.equal(result[0], result[1]);
  assert.equal(calls.filter(c => c.url.includes('/authentication/')).length, 1);
  assert.equal(calls.filter(c => c.url.endsWith('/stats')).length, 2);
});

test('saved session refreshes and persists the rotated token before any lookup', async () => {
  let saved = false;
  const calls = [];
  const client = createCommunityClient({
    loadSession: async () => ({ sessionToken: 'old-session' }),
    saveSession: async value => { assert.equal(value.sessionToken, 'secret-session-rotated'); saved = true; },
    fetchImpl: async (url, options) => {
      calls.push(url);
      if (url.endsWith('/session-token')) {
        assert.deepEqual(JSON.parse(options.body), { sessionToken: 'old-session' });
        return json(token('rotated'));
      }
      assert.equal(saved, true);
      assert.equal(options.headers.Authorization, 'Bearer secret-access-rotated');
      return url.endsWith('/profile') ? profile('abc123') : stats();
    },
  });
  await client.lookup('ABC123');
  assert.equal(calls.some(url => url.endsWith('/anonymous')), false);
});

test('rejected saved session never creates an anonymous replacement and hides upstream errors', async () => {
  const calls = [];
  const client = createCommunityClient({
    allowAnonymous: true, loadSession: async () => ({ sessionToken: 'old-secret' }), saveSession: async () => {},
    fetchImpl: async url => { calls.push(url); return json({ detail: 'secret-token-shown-by-upstream' }, 401); },
  });
  await assert.rejects(client.lookup('ABC123'), error => error.code === 'community-auth-session-rejected' && !error.message.includes('secret'));
  assert.deepEqual(calls.map(url => url.split('/').at(-1)), ['session-token']);
});

test('401 refreshes once and retries using new token, then returns a safe error if still rejected', async () => {
  let authCount = 0;
  const headers = [];
  const client = createCommunityClient({
    allowAnonymous: true, saveSession: async () => {},
    fetchImpl: async (url, options) => {
      if (url.includes('/authentication/')) return json(token(String(++authCount)));
      headers.push(options.headers.Authorization);
      if (url.endsWith('/profile')) return profile('abc123');
      return options.headers.Authorization === 'Bearer secret-access-1' ? json({}, 401) : stats();
    },
  });
  await client.lookup('ABC123');
  assert.equal(authCount, 2);
  assert.ok(headers.includes('Bearer secret-access-2'));
  let deniedRequests = 0;
  const denied = harness({ fetchImpl: async url => url.includes('/authentication/') ? json(token()) : (deniedRequests++, json({ secret: 'bad' }, 401)) }).client;
  await assert.rejects(denied.lookup('ABC123'), { code: 'community-auth-session-rejected' });
  assert.ok(deniedRequests <= 4);
});

test('expired access refreshes the latest saved session token', async () => {
  let time = 1000000;
  const requests = [];
  const client = createCommunityClient({
    initialSession: token('seed'), now: () => time, saveSession: async () => {},
    fetchImpl: async (url, options) => { requests.push({ url, options }); return json(token('new')); },
  });
  assert.equal(await client.getAccessToken(), 'secret-access-seed');
  assert.equal(requests.length, 0);
  time += 3600000;
  assert.equal(await client.getAccessToken(), 'secret-access-new');
  assert.deepEqual(JSON.parse(requests[0].options.body), { sessionToken: 'secret-session-seed' });
});

test('failed persistence blocks stats and retries persisting the rotated session without creating another account', async () => {
  let failures = 1;
  const { client, calls } = harness({ saveSession: async () => { if (failures-- > 0) throw new Error('disk contains a secret'); } });
  await assert.rejects(client.lookup('ABC123'), { code: 'community-auth-store-failed' });
  assert.equal(calls.length, 1);
  await client.lookup('ABC123');
  assert.equal(calls.filter(c => c.url.endsWith('/anonymous')).length, 1);
});

test('privacy, unavailable stats, wrong account, partial data and unsupported versions are explicit', async () => {
  const cases = [
    [() => json({}, 403), 'community-stats-unavailable'],
    [() => json({}, 404), 'community-not-found'],
    [() => json({ status: 'SUCCESS', stats: null }), 'community-stats-unavailable'],
    [() => stats({ ...snapshot, v: 2 }), 'community-stats-version-unsupported'],
    [() => stats({ v: 1, t: snapshot.t, r: {} }), 'community-stats-incomplete'],
    [() => stats({ ...snapshot, t: 'bad' }), 'community-stats-incomplete'],
    [() => json({ status: 'SUCCESS', stats: '!!!' }), 'community-stats-decode-failed'],
  ];
  for (const [respond, code] of cases) {
    const client = harness({ fetchImpl: async url => url.includes('/authentication/') ? json(token()) : url.endsWith('/profile') ? profile('abc123') : respond() }).client;
    await assert.rejects(client.lookup('ABC123'), { code });
  }
  const wrong = harness({ fetchImpl: async url => url.includes('/authentication/') ? json(token()) : url.endsWith('/profile') ? profile('def456') : stats() }).client;
  await assert.rejects(wrong.lookup('ABC123'), { code: 'community-profile-response-invalid' });
});

test('bounded response reading rejects excessive and malformed upstream bodies', async () => {
  for (const response of [new Response('bad json'), new Response(' '.repeat(2 * 1024 * 1024 + 1))]) {
    const client = harness({ fetchImpl: async () => response }).client;
    await assert.rejects(client.getAccessToken(), error => ['community-upstream-response-invalid', 'community-upstream-response-too-large'].includes(error.code));
  }
});

test('unconfigured stores and missing sessions do not create anonymous accounts implicitly', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return json(token()); };
  await assert.rejects(createCommunityClient({ fetchImpl }).getAccessToken(), { code: 'community-auth-store-unconfigured' });
  await assert.rejects(createCommunityClient({ fetchImpl, saveSession: async () => {} }).getAccessToken(), { code: 'community-auth-session-required' });
  assert.equal(calls, 0);
});
