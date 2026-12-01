import { load } from 'cheerio';
import { IFRAME_PAGES, SITE_DESCRIPTION, SITE_TITLE, shareTitle } from '../js/share-metadata.js';
import { validPostId } from '../js/post-links.js';

export async function resolveShareTitle(params, fetchImpl = fetch) {
  const postId = params.get('post');
  if (postId !== null) {
    if (!validPostId(postId)) return SITE_TITLE;
    try {
      // Anonymous REST reads enforce the same public access rules as a signed-out visitor.
      // Fetch only the title; authors, password hashes and post bodies never enter the preview.
      const endpoint = new URL(`https://firestore.googleapis.com/v1/projects/brick-guide/databases/(default)/documents/posts/${encodeURIComponent(postId)}`);
      endpoint.searchParams.set('mask.fieldPaths', 'title');
      const response = await fetchImpl(endpoint, { signal: AbortSignal.timeout(4000) });
      if (!response.ok) return SITE_TITLE;
      const post = await response.json();
      return shareTitle(post.fields?.title?.stringValue);
    } catch {
      // Missing/private posts and temporary network errors still open the normal app.
      return SITE_TITLE;
    }
  }
  return shareTitle(IFRAME_PAGES[params.get('page')]?.title);
}

export function renderSharePage(html, title) {
  const $ = load(html);
  $('head').prepend('<base href="/">');
  $('title').text(title);
  $('meta[property="og:title"], meta[name="twitter:title"]').attr('content', title);
  $('meta[name="description"], meta[property="og:description"]').attr('content', SITE_DESCRIPTION);
  return $.html();
}
