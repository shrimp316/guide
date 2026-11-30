import { getPioneersEvents } from '../server/pioneers-events.js';

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    return response.status(405).json({ error: 'method-not-allowed' });
  }
  try {
    const result = await getPioneersEvents();
    return response.status(result.checkedAt ? 200 : 503).json(result);
  } catch {
    return response.status(503).json({ error: 'events-unavailable', checkedAt: null, stale: true, events: [] });
  }
}
