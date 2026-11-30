import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { createCommunityClient, CommunityError, normalizeCommunityId } from './community-client.js';

const LEASE_MS = 90_000;
const WINDOW_MS = 60_000;
const MAX_REQUESTS = 30;
const encryptionKey = secret => createHash('sha256').update('brick-community-public-v1\0' + secret).digest();

export function sealCommunitySession(value, secret) {
  if (!secret) throw new Error('missing-session-key');
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', encryptionKey(secret), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

export function openCommunitySession(value, secret) {
  if (!secret || typeof value !== 'string' || value.length > 100000) throw new Error('invalid-session');
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length < 29) throw new Error('invalid-session');
  const cipher = createDecipheriv('aes-256-gcm', encryptionKey(secret), bytes.subarray(0, 12));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8'));
}

// A single persistent lease protects session rotation across Vercel instances.
// Never write player snapshots to the credential document or expose this store.
export function createCommunityFirestoreStore(db, clock = Date.now) {
  const ref = db.collection('communityLookup').doc('state');
  return {
    claim(now, leaseId) {
      return db.runTransaction(async tx => {
        const state = (await tx.get(ref)).data() || {};
        if (state.leaseUntil > now) return { acquired: false, reason: 'busy' };
        if (state.retryAt > now) return { acquired: false, reason: 'cooldown' };
        const sameWindow = state.windowStart > now - WINDOW_MS;
        const count = sameWindow ? state.requestCount || 0 : 0;
        if (count >= MAX_REQUESTS) return { acquired: false, reason: 'rate' };
        tx.set(ref, { leaseId, leaseUntil: now + LEASE_MS,
          windowStart: sameWindow ? state.windowStart : now, requestCount: count + 1,
          ...(!state.authEncrypted ? { initializing: true } : {}),
        }, { merge: true });
        return { acquired: true, state };
      });
    },
    update(leaseId, patch) {
      return db.runTransaction(async tx => {
        const state = (await tx.get(ref)).data();
        if (state?.leaseId !== leaseId || state.leaseUntil <= clock()) throw new Error('lease-lost');
        tx.set(ref, patch, { merge: true });
      });
    },
  };
}

export function createPublicCommunityService({ store, secret, fetchImpl = fetch, clock = Date.now }) {
  if (!secret) throw new Error('missing-session-key');
  const inFlight = new Map();
  async function perform(id) {
    const leaseId = randomUUID(), claim = await store.claim(clock(), leaseId);
    if (!claim.acquired) throw new CommunityError(claim.reason === 'rate' ? 'rate-limited' : 'busy',
      claim.reason === 'rate' ? '조회가 많습니다. 1분 후 다시 시도하세요.' : '조회 서버가 처리 중입니다. 잠시 후 다시 시도하세요.', claim.reason === 'rate' ? 429 : 503);
    let failed = false;
    try {
      const state = claim.state;
      if (!state.authEncrypted && state.initializing) throw new CommunityError('auth-session-required', '조회 세션 초기화 상태를 서버에서 확인해야 합니다.', 503);
      const session = state.authEncrypted ? openCommunitySession(state.authEncrypted, secret) : null;
      const client = createCommunityClient({ fetchImpl, now: clock, allowAnonymous: !session, persistAccessToken: true,
        loadSession: async () => session,
        saveSession: value => store.update(leaseId, { authEncrypted: sealCommunitySession(value, secret), initializing: false }),
      });
      return await client.lookup(id);
    } catch (error) {
      failed = true;
      throw error;
    } finally {
      // Expired owners cannot overwrite a new lease. Raw diagnostics may carry
      // credentials, so neither the exception nor upstream bodies are logged.
      await store.update(leaseId, { leaseUntil: 0, retryAt: failed ? clock() + 5000 : 0 }).catch(() => {});
    }
  }
  return function lookup(value) {
    const id = normalizeCommunityId(value);
    if (!inFlight.has(id)) inFlight.set(id, perform(id).finally(() => inFlight.delete(id)));
    return inFlight.get(id);
  };
}

let servicePromise;
async function initializeService() {
  const [{ cert, getApps, initializeApp }, { getFirestore }, { normalizePrivateKey }] = await Promise.all([
    import('firebase-admin/app'), import('firebase-admin/firestore'), import('./official-update-monitor.js'),
  ]);
  const { FIREBASE_PROJECT_ID: projectId, FIREBASE_CLIENT_EMAIL: clientEmail, FIREBASE_PRIVATE_KEY: rawKey } = process.env;
  if (!projectId || !clientEmail || !rawKey) throw new Error('server-not-configured');
  const privateKey = normalizePrivateKey(rawKey);
  const app = getApps()[0] || initializeApp({ credential: cert({ projectId, clientEmail, privateKey }), projectId });
  return createPublicCommunityService({ store: createCommunityFirestoreStore(getFirestore(app)), secret: privateKey });
}

export async function lookupPublicCommunity(id) {
  normalizeCommunityId(id);
  if (!servicePromise) servicePromise = initializeService().catch(error => { servicePromise = undefined; throw error; });
  return (await servicePromise)(id);
}
