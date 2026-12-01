import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { load } from 'cheerio';
import handler from '../api/share.js';
import { IFRAME_PAGES, SITE_TITLE, shareTitle } from '../js/share-metadata.js';
import { renderSharePage, resolveShareTitle } from './share-page.js';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('calculator links render their names in initial HTML without JavaScript', async () => {
  for (const [page, { title, src }] of Object.entries(IFRAME_PAGES)) {
    const name = await resolveShareTitle(new URLSearchParams({ page }));
    const $ = load(renderSharePage(html, name));
    assert.equal($('title').text(), shareTitle(title));
    assert.equal($('meta[property="og:title"]').attr('content'), shareTitle(title));
    assert.equal($('meta[name="twitter:title"]').attr('content'), shareTitle(title));
    assert.equal($('base').attr('href'), '/');
    if (page.startsWith('calc-')) {
      const direct = load(await readFile(new URL(`../${src}`, import.meta.url), 'utf8'));
      const headTitle = direct('head title').text();
      assert.ok(headTitle, `${src} needs a title inside head`);
      assert.equal(direct('head meta[property="og:title"]').attr('content'), headTitle);
      assert.equal(direct('head meta[name="twitter:title"]').attr('content'), headTitle);
    }
  }
});

test('post preview reads only public title and escapes hostile characters', async () => {
  const title = '\"/><script>alert(1)</script> & 한글';
  let called = false;
  const resolved = await resolveShareTitle(new URLSearchParams({ post: '한글 &?#', title: 'forged' }), async (url, options) => {
    called = true;
    assert.equal(url.origin, 'https://firestore.googleapis.com');
    assert.equal(url.searchParams.get('mask.fieldPaths'), 'title');
    assert.equal(decodeURIComponent(url.pathname.split('/').at(-1)), '한글 &?#');
    assert.equal(options.headers, undefined);
    return { ok: true, json: async () => ({ fields: { title: { stringValue: title }, authorEmail: { stringValue: 'private@example.com' } } }) };
  });
  assert.ok(called);
  const output = renderSharePage(html, resolved);
  const $ = load(output);
  assert.equal($('title').text(), shareTitle(title));
  assert.equal($('meta[property="og:title"]').attr('content'), shareTitle(title));
  assert.equal($('script').filter((_, element) => $(element).text().includes('alert(1)')).length, 0);
  assert.doesNotMatch(output, /private@example\.com|forged/);
});

test('missing, denied, invalid or unavailable posts get a generic safe fallback', async () => {
  for (const status of [404, 403, 500]) {
    assert.equal(await resolveShareTitle(new URLSearchParams({ post: 'missing' }), async () => ({ ok: false, status })), SITE_TITLE);
  }
  assert.equal(await resolveShareTitle(new URLSearchParams({ post: 'offline' }), async () => { throw new Error('offline'); }), SITE_TITLE);
  for (const post of ['', '../users', '..', '.', '\u0000', 'x'.repeat(1501)]) {
    assert.equal(await resolveShareTitle(new URLSearchParams({ post }), () => { throw new Error('must not fetch'); }), SITE_TITLE);
  }
  assert.equal(await resolveShareTitle(new URLSearchParams({ page: '__proto__', title: 'forged' })), SITE_TITLE);
});

test('share HTTP handler supports GET/HEAD and does not cache per-post previews', async () => {
  for (const method of ['GET', 'HEAD', 'POST']) {
    const result = { headers: {}, setHeader(key, value) { this.headers[key] = value; }, status(code) { this.statusCode = code; return this; }, end(body) { this.body = body; return this; } };
    await handler({ method, url: '/share?page=calc-new-world' }, result);
    assert.equal(result.statusCode, method === 'POST' ? 405 : 200);
    assert.equal(result.headers['Cache-Control'], 'no-store');
    if (method === 'GET') assert.match(result.body, /신세계 계산기/);
    else assert.equal(result.body, undefined);
  }
});
