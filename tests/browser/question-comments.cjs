// Run against scripts/dev-server.mjs with Playwright available. No production writes.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const fixture = `
const posts = {
  question: { title: '차원 탐사 질문', body: '<p>어떻게 시작하나요?</p>', category: 'board-suggest', authorName: '질문자' },
  guide: { title: '테스트 가이드', body: '<p>가이드 본문</p>', category: 'guide-dive', authorName: '작성자' },
};
let authCallback, listener;
let comments = JSON.parse(localStorage.getItem('qa-comments') || '[]');
const user = { uid: 'user-1', displayName: '답변자', email: 'tester@example.com' };
const snapshot = values => ({ forEach: callback => values.forEach(value => callback({ id: value.id, data: () => value })) });
const emit = () => listener?.next(snapshot(comments));
window.qa = {
  failWrite: false, failRead: false, writes: 0, unsubs: 0,
  login: () => { sessionStorage.setItem('qa-login', 'yes'); authCallback(user); },
  logout: () => { sessionStorage.removeItem('qa-login'); authCallback(null); },
  oldListeners: [],
  seedOther: () => { comments.push({ id: 'other', body: '다른 사람 답변', authorUid: 'other', authorName: '다른 사람' }); emit(); },
};
const sdk = {
  onAuthStateChanged: (auth, callback) => { authCallback = callback; queueMicrotask(() => callback(sessionStorage.getItem('qa-login') ? user : null)); return () => {}; },
  signInWithPopup: async () => { window.qa.login(); },
  doc: (db, ...path) => path,
  collection: (db, ...path) => path,
  where: (...args) => args, orderBy: (...args) => args, limit: () => null, query: (...args) => args,
  getDoc: async path => ({ id: path[1], exists: () => path[0] === 'posts' && path.length === 2 && Boolean(posts[path[1]]), data: () => posts[path[1]] }),
  getDocs: async query => snapshot(Object.entries(posts).filter(([,post]) => query[1]?.[1] === 'in' ? query[1][2].includes(post.category) : query[1]?.[0] !== 'category' || post.category === query[1][2]).map(([id, post]) => ({ id, ...post }))),
  onSnapshot: (query, next, error) => {
    if (query[0] === 'users') { queueMicrotask(() => next({ exists: () => false })); return () => {}; }
    const entry = { next, error }; listener = entry; window.qa.oldListeners.push(entry);
    queueMicrotask(() => window.qa.failRead ? error(new Error('read denied')) : next(snapshot(comments)));
    return () => { window.qa.unsubs++; if (listener === entry) listener = null; };
  },
  serverTimestamp: () => 'server-time',
  addDoc: async (path, value) => {
    window.qa.writes++;
    if (window.qa.holdWrite) await new Promise(resolve => window.qa.resolveWrite = resolve);
    if (window.qa.failWrite) throw new Error('write denied');
    comments.push({ id: 'comment-' + Date.now(), ...value });
    localStorage.setItem('qa-comments', JSON.stringify(comments)); emit();
  },
  deleteDoc: async path => { comments = comments.filter(comment => comment.id !== path[3]); localStorage.setItem('qa-comments', JSON.stringify(comments)); emit(); },
};
export const ensureAuth = async () => ({ auth: {}, provider: {}, sdk });
export const ensureFirestore = async () => ({ db: {}, sdk });
export const ensureBoardServices = ensureFirestore;
export const ensureStorage = async () => { throw new Error('Not used'); };
`;

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
  try {
    const context = await browser.newContext();
    await context.route('**/js/firebase-client.js', route => route.fulfill({ contentType: 'text/javascript', body: fixture }));
    await context.route('https://**/*', route => route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    const base = process.env.GUIDE_TEST_URL || 'http://127.0.0.1:8080/';
    await page.goto(base + '#board-suggest');
    await page.locator('#boardList .post-card').first().waitFor();
    assert.equal(await page.locator('#guideTitle').textContent(), '질문게시판');
    assert.match(await page.locator('#boardList').textContent(), /질문하기/);
    await page.locator('[data-post-id="question"]').first().click();
    await page.locator('#postCommentLogin').waitFor();
    assert.equal(await page.locator('#postCommentForm').isVisible(), false);
    await page.locator('[data-board-action="comment-login"]').click();
    await page.locator('#postCommentForm').waitFor();
    await page.locator('#postCommentBody').fill('   ');
    await page.locator('#postCommentSubmit').click();
    assert.equal(await page.evaluate(() => window.qa.writes), 0);
    await page.evaluate(() => { document.getElementById('postCommentBody').value = 'a'.repeat(2001); document.getElementById('postCommentForm').requestSubmit(); });
    assert.equal(await page.evaluate(() => window.qa.writes), 0);
    const answer = '<img src=x onerror="window.injected=true">\n답변입니다.';
    await page.locator('#postCommentBody').fill(answer);
    await page.locator('#postCommentSubmit').click();
    await page.locator('.comment-item').waitFor();
    assert.equal(await page.locator('.comment-body').textContent(), answer);
    assert.equal(await page.locator('#postCommentList img').count(), 0);
    assert.equal(await page.locator('#postCommentBody').inputValue(), '');
    await page.reload();
    await page.locator('.comment-item').waitFor();
    assert.equal(await page.locator('.comment-body').textContent(), answer);
    await page.evaluate(() => window.qa.seedOther());
    assert.equal(await page.locator('[data-board-action="delete-comment"]').count(), 1);
    await page.locator('[data-board-action="delete-comment"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.comment-item').length === 1);
    assert.match(await page.locator('.comment-body').textContent(), /다른 사람/);
    await page.evaluate(() => { window.qa.failWrite = true; });
    await page.locator('#postCommentBody').fill('실패해도 보존할 댓글');
    await page.locator('#postCommentSubmit').click();
    await page.waitForFunction(() => document.getElementById('toast').textContent.includes('등록하지 못'));
    assert.equal(await page.locator('#postCommentBody').inputValue(), '실패해도 보존할 댓글');
    assert.equal(await page.locator('#postCommentSubmit').isEnabled(), true);
    await page.evaluate(() => { window.qa.failWrite = false; window.qa.holdWrite = true; });
    await page.locator('#postCommentSubmit').click();
    await page.waitForFunction(() => Boolean(window.qa.resolveWrite));
    const writes = await page.evaluate(() => window.qa.writes);
    await page.evaluate(() => document.getElementById('postCommentForm').dispatchEvent(new Event('submit', { cancelable: true })));
    assert.equal(await page.evaluate(() => window.qa.writes), writes);
    await page.keyboard.press('Escape');
    await page.locator('[data-post-id="question"]').first().click();
    await page.locator('#postCommentForm').waitFor();
    await page.locator('#postCommentBody').fill('새로 연 질문의 초안');
    await page.evaluate(() => { window.qa.resolveWrite(); window.qa.holdWrite = false; });
    await page.waitForFunction(() => document.querySelectorAll('.comment-item').length === 2);
    assert.equal(await page.locator('#postCommentBody').inputValue(), '새로 연 질문의 초안');
    await page.evaluate(() => window.qa.logout());
    await page.locator('#postCommentLogin').waitFor();
    assert.equal(await page.locator('[data-board-action="delete-comment"]').count(), 0);
    await page.keyboard.press('Escape');
    await page.evaluate(() => { window.qa.failRead = true; });
    await page.locator('[data-post-id="question"]').first().click();
    await page.locator('[data-board-action="retry-comments"]').waitFor();
    await page.evaluate(() => { window.qa.failRead = false; });
    await page.locator('[data-board-action="retry-comments"]').click();
    await page.locator('.comment-item').first().waitFor();
    await page.keyboard.press('Escape');
    await page.evaluate(async () => { const board = await import('/js/board.js'); await board.openPost('guide'); });
    assert.equal(await page.locator('#postComments').isVisible(), false);
    await page.evaluate(() => window.qa.oldListeners[0].next({ forEach: fn => fn({ id: 'stale', data: () => ({ body: 'stale result', authorName: 'stale' }) }) }));
    assert.doesNotMatch(await page.locator('#postCommentList').textContent(), /stale result/);
    assert.ok(await page.evaluate(() => window.qa.unsubs) >= 3);
    assert.deepEqual(errors, []);
    console.log('Question comments browser checks passed: rename, login, validation, escaping, persistence, ownership, deletion, failure recovery, duplicate submit, stale writes/listeners, retry, guide isolation. Firebase is mocked; no production writes.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
