import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';

export const REFRESH_MS = 15 * 60_000;
const LEASE_MS = 90_000;
const AUTH_URL = 'https://player-auth.services.api.unity.com/v1/authentication/';
const EVENTS_URL = 'https://api.seasoninggames.services/events?platform=android';
const AUTH_HEADERS = { ProjectId: 'c3c279f2-ba72-4d2a-afdb-711a5ea52736', UnityEnvironment: 'production', 'Content-Type': 'application/json' };
const CACHE_SCHEMA = 3;
const integerValue = value => typeof value === 'string' && /^-?\d+$/.test(value) ? Number(value) : value;

export function normalizeEvents(rows) {
  if (!Array.isArray(rows)) throw new Error('invalid-events');
  return rows.filter(row => row.category === 'NEW_WORLD').map(row => {
    // The API sends signed Int32 seeds as decimal strings. The generator uses
    // their 32-bit pattern; retain the original sign for display and exports.
    const number = integerValue(row.configData?.Number), seed = integerValue(row.configData?.Seed);
    const start = Date.parse(row.startAt), end = Date.parse(row.endAt);
    if (!Number.isInteger(number) || number < 1 || number > 0x7fffffff
        || !Number.isInteger(seed) || seed < -0x80000000 || seed > 0xffffffff
        || !Number.isFinite(start) || !Number.isFinite(end) || end <= start
        || typeof row.eventKey !== 'string' || !/^nw_[a-z0-9_]+$/.test(row.eventKey)) throw new Error('invalid-event');
    return { eventKey: row.eventKey, Number: number, Seed: seed,
      startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString() };
  });
}

export function seal(value, secret) {
  const key = createHash('sha256').update('pioneers-session-v1\0' + secret).digest();
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
}

export function unseal(value, secret) {
  const key = createHash('sha256').update('pioneers-session-v1\0' + secret).digest();
  const bytes = Buffer.from(value, 'base64'), cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8'));
}

function publicState(state, now) {
  // Explicit allowlist: never return the encrypted session, lease or upstream bodies.
  return { checkedAt: state.checkedAt || null,
    stale: !state.checkedAt || now - Date.parse(state.checkedAt) > REFRESH_MS * 2 || Boolean(state.error),
    refreshing: Boolean(state.leaseUntil > now),
    events: (state.events || []).map(e => ({ eventKey: e.eventKey, Number: e.Number, Seed: e.Seed, startAt: e.startAt, endAt: e.endAt })) };
}

async function requestJson(fetcher, url, options = {}) {
  const response = await fetcher(url, { ...options, signal: AbortSignal.timeout(15_000), redirect: 'error' });
  if (!response.ok) throw new Error('upstream-request-failed');
  return response.json();
}

export function createEventService({ store, secret, fetcher = fetch, clock = Date.now }) {
  if (!secret) throw new Error('missing-encryption-key');
  return async function getEvents() {
    const now = clock(), leaseId = randomUUID();
    const claim = await store.claim(now, leaseId, LEASE_MS);
    let state = claim.state;
    if (!claim.acquired) return publicState(state, now);
    try {
      let auth = state.authEncrypted ? unseal(state.authEncrypted, secret) : null;
      if (!auth || auth.expiresAt <= now + 120_000) {
        // An invalid saved session never silently creates another anonymous account.
        const result = await requestJson(fetcher, AUTH_URL + (auth ? 'session-token' : 'anonymous'), {
          method: 'POST', headers: AUTH_HEADERS,
          body: JSON.stringify(auth ? { sessionToken: auth.sessionToken } : {}),
        });
        if (!result.idToken || !result.sessionToken || !(result.expiresIn > 120)) throw new Error('invalid-auth');
        auth = { idToken: result.idToken, sessionToken: result.sessionToken, expiresAt: now + result.expiresIn * 1000 };
        state.authEncrypted = seal(auth, secret);
        // Persist rotated session before the subsequent events request can fail.
        await store.update(leaseId, { authEncrypted: state.authEncrypted });
      }
      const rows = await requestJson(fetcher, EVENTS_URL, { headers: { Authorization: `Bearer ${auth.idToken}`, Accept: 'application/json' } });
      const incoming = normalizeEvents(rows);
      const bySeason = new Map((state.events || []).map(e => [`${e.eventKey}:${e.Number}`, e]));
      for (const event of incoming) bySeason.set(`${event.eventKey}:${event.Number}`, event);
      // Keep a bounded season history. Select active/upcoming by dates in the client.
      state = { ...state, events: [...bySeason.values()].sort((a,b) => Date.parse(b.startAt) - Date.parse(a.startAt)).slice(0, 12),
        checkedAt: new Date(clock()).toISOString(), error: null, leaseUntil: 0, nextAttemptAt: clock() + REFRESH_MS };
      await store.update(leaseId, { events: state.events, checkedAt: state.checkedAt, error: null, leaseUntil: 0, nextAttemptAt: state.nextAttemptAt });
    } catch {
      // No exception text, access token or authentication response enters logs/output.
      state = { ...state, error: 'refresh-failed', leaseUntil: 0 };
      await store.update(leaseId, { error: state.error, leaseUntil: 0, nextAttemptAt: clock() + REFRESH_MS });
    }
    return publicState(state, clock());
  };
}

let service;
export async function getPioneersEvents() {
  if (!service) {
    const [{ cert, getApps, initializeApp }, { getFirestore }, { normalizePrivateKey }] = await Promise.all([
      import('firebase-admin/app'), import('firebase-admin/firestore'), import('./official-update-monitor.js'),
    ]);
    const { FIREBASE_PROJECT_ID: projectId, FIREBASE_CLIENT_EMAIL: clientEmail, FIREBASE_PRIVATE_KEY: rawKey } = process.env;
    if (!projectId || !clientEmail || !rawKey) throw new Error('server-not-configured');
    const privateKey = normalizePrivateKey(rawKey);
    const app = getApps()[0] || initializeApp({ credential: cert({ projectId, clientEmail, privateKey }), projectId });
    const db = getFirestore(app), ref = db.collection('pioneersMonitor').doc('state');
    const store = {
      claim: (now, leaseId, leaseMs) => db.runTransaction(async tx => {
        const state = (await tx.get(ref)).data() || {};
        if (state.leaseUntil > now || (state.schemaVersion === CACHE_SCHEMA && state.nextAttemptAt > now)) return { acquired: false, state };
        tx.set(ref, { schemaVersion: CACHE_SCHEMA, leaseId, leaseUntil: now + leaseMs, nextAttemptAt: now + REFRESH_MS }, { merge: true });
        return { acquired: true, state };
      }),
      update: (leaseId, patch) => db.runTransaction(async tx => {
        if ((await tx.get(ref)).data()?.leaseId !== leaseId) throw new Error('lease-lost');
        tx.set(ref, patch, { merge: true });
      }),
    };
    service = createEventService({ store, secret: privateKey });
  }
  return service();
}
