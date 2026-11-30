import { decodeSnapshotPayload } from './community-decoder.js';

// Public project configuration from the Android 2.7.3 package, not a credential.
export const COMMUNITY_PROJECT_ID = 'c3c279f2-ba72-4d2a-afdb-711a5ea52736';
const AUTH_ORIGIN = 'https://player-auth.services.api.unity.com';
const GAME_ORIGIN = 'https://api.seasoninggames.services';
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const REFRESH_MARGIN_MS = 60_000;

export class CommunityError extends Error {
  constructor(code, message, status = 502, upstreamStatus) {
    super(message);
    this.name = 'CommunityError';
    this.code = code.startsWith('community-') ? code : `community-${code}`;
    this.status = status;
    if (upstreamStatus !== undefined) this.upstreamStatus = upstreamStatus;
  }
}

export function normalizeCommunityId(value) {
  // Six alphanumeric characters is the verified 2.7.3 community ID format.
  if (typeof value !== 'string' || !/^[a-z0-9]{6}$/i.test(value.trim())) {
    throw new CommunityError('invalid-community-id', '커뮤니티 ID는 영문·숫자 6자리로 입력하세요.', 400);
  }
  return value.trim().toUpperCase();
}

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

async function readBoundedJSON(response) {
  const declaredLength = Number(response.headers.get('content-length'));
  if (declaredLength > MAX_RESPONSE_BYTES) {
    await response.body?.cancel().catch(() => {});
    throw new CommunityError('upstream-response-too-large', '서버 응답 크기가 지원 범위를 초과했습니다.');
  }
  const chunks = [];
  let size = 0;
  const reader = response.body?.getReader();
  if (!reader) throw new CommunityError('upstream-response-invalid', '서버 응답이 비어 있습니다.');
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new CommunityError('upstream-response-too-large', '서버 응답 크기가 지원 범위를 초과했습니다.');
      }
      chunks.push(value);
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size));
    const data = JSON.parse(text);
    if (!object(data)) throw new Error('Not an object');
    return data;
  } catch (error) {
    if (error instanceof CommunityError) throw error;
    throw new CommunityError('upstream-response-invalid', '서버 응답을 읽을 수 없습니다.');
  } finally {
    reader.releaseLock();
  }
}

/**
 * Server-only authenticated reader. Never sends auth tokens to its lookup caller.
 * The caller supplies a persistent, private session store and serializes use of
 * that store across processes. An invalid saved session is never replaced by
 * creating another anonymous player implicitly.
 */
export function createCommunityClient({
  fetchImpl = fetch,
  loadSession = async () => null,
  saveSession,
  allowAnonymous = false,
  now = Date.now,
  initialSession = null,
  persistAccessToken = false,
} = {}) {
  let loaded = false;
  let sessionToken = null;
  let accessToken = null;
  let expiresAt = 0;
  let pendingCommit = null;
  let authInFlight = null;
  const lookups = new Map();

  async function requestJSON(url, options) {
    let response;
    try {
      response = await fetchImpl(url, {
        ...options,
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new CommunityError('upstream-unreachable', '게임 서버에 연결하지 못했습니다. 잠시 후 다시 시도하세요.', 503);
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new CommunityError('upstream-http-error', '게임 서버가 요청을 처리하지 못했습니다.', 502, response.status);
    }
    return readBoundedJSON(response);
  }

  function prepareSession(data) {
    if (!object(data) || typeof data.idToken !== 'string' || !data.idToken
      || typeof data.sessionToken !== 'string' || !data.sessionToken
      || !Number.isFinite(data.expiresIn) || data.expiresIn <= 0) {
      throw new CommunityError('auth-response-invalid', '조회 세션의 인증 응답이 올바르지 않습니다.', 503);
    }
    let expiry = now() + Math.min(data.expiresIn, 3600) * 1000;
    // A seeded response can already be several minutes old. The HTTPS-issued
    // token's expiry caps, but never extends, the expiresIn-based lifetime.
    try {
      const claims = JSON.parse(Buffer.from(data.idToken.split('.')[1], 'base64url').toString('utf8'));
      if (Number.isFinite(claims.exp)) expiry = Math.min(expiry, claims.exp * 1000);
    } catch { /* Opaque mock tokens and malformed claims cannot extend lifetime. */ }
    return { sessionToken: data.sessionToken, idToken: data.idToken, expiresAt: expiry };
  }

  async function commitPending() {
    if (!pendingCommit) return;
    try {
      await saveSession(persistAccessToken ? { ...pendingCommit } : { sessionToken: pendingCommit.sessionToken });
    } catch {
      // Keep the rotated response in memory so a retry persists it before
      // another refresh; retrying an old session token would be incorrect.
      throw new CommunityError('auth-store-failed', '조회 세션을 안전하게 저장하지 못했습니다.', 503);
    }
    sessionToken = pendingCommit.sessionToken;
    accessToken = pendingCommit.idToken;
    expiresAt = pendingCommit.expiresAt;
    pendingCommit = null;
  }

  async function authenticate(forceRefresh) {
    if (typeof saveSession !== 'function') {
      throw new CommunityError('auth-store-unconfigured', '서버의 조회 세션 저장소가 설정되지 않았습니다.', 503);
    }
    if (!loaded) {
      if (initialSession) {
        pendingCommit = prepareSession(initialSession);
      } else {
        let saved;
        try { saved = await loadSession(); }
        catch { throw new CommunityError('auth-store-failed', '저장된 조회 세션을 읽지 못했습니다.', 503); }
        if (saved !== null && saved !== undefined) {
          if (!object(saved) || typeof saved.sessionToken !== 'string' || !saved.sessionToken) {
            throw new CommunityError('auth-session-invalid', '저장된 조회 세션이 올바르지 않습니다.', 503);
          }
          sessionToken = saved.sessionToken;
          if (persistAccessToken && typeof saved.idToken === 'string' && saved.idToken
            && Number.isFinite(saved.expiresAt)) {
            accessToken = saved.idToken;
            expiresAt = Math.min(saved.expiresAt, now() + 3600_000);
          }
        }
      }
      loaded = true;
      initialSession = null;
    }
    await commitPending();
    if (!forceRefresh && accessToken && now() < expiresAt - REFRESH_MARGIN_MS) return accessToken;
    if (!sessionToken && !allowAnonymous) {
      throw new CommunityError('auth-session-required', '서버의 조회 세션을 먼저 연결해야 합니다.', 503);
    }
    const refresh = Boolean(sessionToken);
    let data;
    try {
      data = await requestJSON(`${AUTH_ORIGIN}/v1/authentication/${refresh ? 'session-token' : 'anonymous'}`, {
        method: 'POST',
        headers: { ProjectId: COMMUNITY_PROJECT_ID, UnityEnvironment: 'production', 'Content-Type': 'application/json' },
        body: JSON.stringify(refresh ? { sessionToken } : {}),
      });
    } catch (error) {
      if (error instanceof CommunityError && error.upstreamStatus >= 400 && error.upstreamStatus < 500) {
        throw new CommunityError(refresh ? 'auth-session-rejected' : 'auth-signin-rejected', '조회 세션 인증이 거절되었습니다. 서버의 세션 연결을 확인하세요.', 503);
      }
      throw error;
    }
    pendingCommit = prepareSession(data);
    await commitPending();
    return accessToken;
  }

  function getAccessToken(forceRefresh = false) {
    if (authInFlight) return authInFlight;
    authInFlight = authenticate(forceRefresh).finally(() => { authInFlight = null; });
    return authInFlight;
  }

  async function authenticatedGET(path) {
    let token = await getAccessToken();
    try {
      return await requestJSON(`${GAME_ORIGIN}${path}`, { headers: { Authorization: `Bearer ${token}` } });
    } catch (error) {
      if (!(error instanceof CommunityError) || error.upstreamStatus !== 401) throw error;
    }
    // If a concurrent request already replaced the rejected token, reuse it.
    token = await getAccessToken(token === accessToken);
    return requestJSON(`${GAME_ORIGIN}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  }

  async function performLookup(id) {
    const route = `/users/community/${id.toLowerCase()}`;
    let profile;
    let response;
    try {
      [profile, response] = await Promise.all([authenticatedGET(`${route}/profile`), authenticatedGET(`${route}/stats`)]);
    } catch (error) {
      if (error instanceof CommunityError) {
        if (error.upstreamStatus === 404) throw new CommunityError('community-not-found', '해당 커뮤니티 ID의 프로필을 찾지 못했습니다.', 404);
        if (error.upstreamStatus === 403) throw new CommunityError('stats-unavailable', '통계가 비공개이거나 이 조회 세션에서 접근할 수 없습니다.', 403);
        if (error.upstreamStatus === 401) throw new CommunityError('auth-session-rejected', '통계 서버가 조회 세션 인증을 거절했습니다.', 503);
        if (error.upstreamStatus === 429) throw new CommunityError('upstream-rate-limited', '조회가 많아 잠시 제한되었습니다. 잠시 후 다시 시도하세요.', 429);
      }
      throw error;
    }
    if (profile.status !== 'SUCCESS' || typeof profile.communityId !== 'string'
      || profile.communityId.toUpperCase() !== id) {
      throw new CommunityError('profile-response-invalid', '조회한 계정과 프로필 응답이 일치하지 않습니다.');
    }
    if (response.status !== 'SUCCESS' || typeof response.stats !== 'string' || !response.stats) {
      throw new CommunityError('stats-unavailable', '전체 통계를 가져올 수 없습니다. 통계 공개 상태를 확인하세요.', 403);
    }
    let snapshot;
    try {
      snapshot = decodeSnapshotPayload(response.stats, { maxCompressedBytes: 1024 * 1024, maxOutputBytes: 8 * 1024 * 1024 }).document;
    } catch {
      throw new CommunityError('stats-decode-failed', '통계 데이터 형식을 해석하지 못했습니다.');
    }
    if (snapshot.v !== 1) throw new CommunityError('stats-version-unsupported', '지원하지 않는 통계 버전입니다.');
    if (!Number.isSafeInteger(snapshot.t) || snapshot.t <= 0 || snapshot.t > 8640000000000
      || !['r', 'g', 'c', 'b'].every(key => object(snapshot[key]))
      || !Object.values(snapshot.r).every(object)
      || !Object.values(snapshot.g).every(group => object(group) && Object.values(group).every(object))
      || (snapshot.u !== undefined && !Array.isArray(snapshot.u))
      || (snapshot.x !== undefined && !Array.isArray(snapshot.x))) {
      throw new CommunityError('stats-incomplete', '전체 통계에 필요한 항목이 없거나 잘못되었습니다. 북마크 통계로 대체하지 않습니다.');
    }
    return {
      communityId: id,
      nickname: typeof profile.nickname === 'string' ? profile.nickname.slice(0, 200) : '',
      retrievedAt: new Date(now()).toISOString(),
      snapshotAt: new Date(snapshot.t * 1000).toISOString(),
      snapshot,
    };
  }

  function lookup(value) {
    const id = normalizeCommunityId(value);
    if (lookups.has(id)) return lookups.get(id);
    const result = performLookup(id).finally(() => { lookups.delete(id); });
    lookups.set(id, result);
    return result;
  }

  return { lookup, getAccessToken };
}
