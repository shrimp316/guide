export function parsePostRoute(hash, search = '') {
  const [page, query = ''] = hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(hash ? query : search);
  const postId = params.get('post');
  // Firestore document IDs cannot contain slashes.
  return { page: page || (postId ? 'guide-all' : params.get('page')) || 'home', postId: validPostId(postId) ? postId : null };
}

export function validPostId(postId) {
  return typeof postId === 'string' && postId.length > 0 && postId !== '.' && postId !== '..'
    && !/[\/\u0000-\u001f\u007f]/.test(postId) && new TextEncoder().encode(postId).length <= 1500;
}

export function buildPostLink(href, postId, page = 'guide-all') {
  const url = new URL(href);
  url.pathname = '/share';
  url.search = new URLSearchParams({ post: postId }).toString();
  url.hash = `${page}?${new URLSearchParams({ post: postId })}`;
  return url.href;
}

export function buildPageLink(href, page, shareable = false) {
  const url = new URL(href);
  url.pathname = shareable ? '/share' : '/';
  url.search = shareable ? new URLSearchParams({ page }).toString() : '';
  url.hash = page === 'home' ? '' : page;
  return url.href;
}

export async function copyPostLink(url) {
  try {
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    // Clipboard permissions may be unavailable in embedded browsers or over HTTP.
    window.prompt('아래 공유 링크를 복사해주세요.', url);
    return false;
  }
}
