import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { renderSharePage, resolveShareTitle } from '../server/share-page.js';

export default async function handler(request, response) {
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.setHeader('Allow', 'GET, HEAD');
    return response.status(405).end();
  }
  const url = new URL(request.url, 'https://guide.invalid');
  const [html, title] = await Promise.all([
    readFile(join(process.cwd(), 'index.html'), 'utf8'),
    resolveShareTitle(url.searchParams),
  ]);
  return response.status(200).end(request.method === 'HEAD' ? undefined : renderSharePage(html, title));
}
