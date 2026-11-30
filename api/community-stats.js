import { lookupPublicCommunity } from '../server/community-public.js';
import { CommunityError, normalizeCommunityId } from '../server/community-client.js';

export function createCommunityHandler(lookup = lookupPublicCommunity) {
  return async function handler(request, response) {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET');
      return response.status(405).json({ ok: false, message: 'GET 요청만 지원합니다.' });
    }
    const origin = request.headers.origin;
    if (request.headers['sec-fetch-site'] === 'cross-site' || (origin && origin !== `https://${request.headers.host}` && origin !== `http://${request.headers.host}`)) {
      return response.status(403).json({ ok: false, message: '가이드 사이트에서 조회하세요.' });
    }
    try {
      const id = normalizeCommunityId(request.query?.id);
      const result = await lookup(id);
      // Explicit allowlist even when the upstream service changes later.
      return response.status(200).json({ ok: true, communityId: result.communityId, nickname: result.nickname,
        retrievedAt: result.retrievedAt, snapshotAt: result.snapshotAt, snapshot: result.snapshot });
    } catch (error) {
      if (error instanceof CommunityError) {
        if ([429, 503].includes(error.status)) response.setHeader('Retry-After', error.status === 429 ? '60' : '5');
        return response.status(error.status).json({ ok: false, code: error.code, message: error.message });
      }
      return response.status(503).json({ ok: false, code: 'community-unavailable', message: '조회 서버에 연결하지 못했습니다. 잠시 후 다시 시도하세요.' });
    }
  };
}

export default createCommunityHandler();
