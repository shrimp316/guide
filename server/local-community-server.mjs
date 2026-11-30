import http from 'node:http';
import { readFile, realpath, open, mkdir, unlink } from 'node:fs/promises';
import { dirname, resolve, relative, extname, join, sep, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createSessionStore } from './community-session-store.js';
import { createCommunityClient } from './community-client.js';

const siteRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };

async function acquireLock(directory) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, 'server.lock');
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const handle = await open(path, 'wx', 0o600);
      await handle.writeFile(String(process.pid)); await handle.close();
      return async () => { try { await unlink(path); } catch {} };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const pid = Number(await readFile(path, 'utf8'));
      if (!Number.isInteger(pid) || pid <= 0) throw new Error('조회 서버가 시작 중이거나 잠금 파일이 불완전합니다. 잠시 후 다시 실행하세요.');
      let alive = false;
      if (Number.isInteger(pid) && pid > 0) {
        try { process.kill(pid, 0); alive = true; } catch (probe) { if (probe.code !== 'ESRCH') alive = true; }
      }
      if (alive) throw new Error('커뮤니티 조회 서버가 이미 실행 중입니다. 기존 서버를 사용하세요.');
      await unlink(path);
    }
  }
  throw new Error('조회 서버 잠금을 확보하지 못했습니다.');
}

export async function startCommunityServer({ port = 8767, store = createSessionStore(), client } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('올바른 서버 포트를 지정하세요.');
  const unlock = await acquireLock(store.directory);
  const lookupClient = client || createCommunityClient({ loadSession: () => store.load(), saveSession: value => store.save(value), allowAnonymous: true });
  let minute = 0; let requests = 0;
  let boundPort = port;
  const server = http.createServer(async (req, res) => {
    const json = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      if (![ `127.0.0.1:${boundPort}`, `localhost:${boundPort}` ].includes(req.headers.host)) return json(403, { ok: false, message: '로컬 주소로 접속하세요.' });
      if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) return json(403, { ok: false, message: '같은 사이트에서만 조회할 수 있습니다.' });
      if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return json(405, { ok: false, message: 'GET 요청만 지원합니다.' }); }
      const url = new URL(req.url, `http://${req.headers.host}`);
      if (url.pathname === '/api/community-stats') {
        if (req.headers['sec-fetch-site'] === 'cross-site') return json(403, { ok: false, message: '같은 사이트에서만 조회할 수 있습니다.' });
        const currentMinute = Math.floor(Date.now() / 60000);
        if (currentMinute !== minute) { minute = currentMinute; requests = 0; }
        if (++requests > 30) { res.setHeader('Retry-After', '60'); return json(429, { ok: false, message: '조회가 많습니다. 1분 후 다시 시도하세요.' }); }
        const result = await lookupClient.lookup(url.searchParams.get('id'));
        return json(200, { ok: true, ...result });
      }
      const pathname = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
      const parts = pathname.replace(/\\/g, '/').split('/');
      const forbidden = part => part.startsWith('.') || ['server', 'api', 'tests', 'node_modules', 'package.json', 'package-lock.json'].includes(part.toLowerCase());
      if (parts.some(forbidden)) return json(404, { ok: false });
      const file = await realpath(resolve(siteRoot, '.' + pathname));
      const inside = relative(siteRoot, file);
      if (isAbsolute(inside) || inside === '..' || inside.startsWith('..' + sep) || inside.split(sep).some(forbidden)) return json(404, { ok: false });
      const type = mime[extname(file).toLowerCase()];
      if (!type) return json(404, { ok: false });
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body);
    } catch (error) {
      if (['ENOENT', 'EISDIR', 'ENOTDIR'].includes(error.code)) return json(404, { ok: false, message: '페이지를 찾지 못했습니다.' });
      const known = typeof error.code === 'string' && error.code.startsWith('community-');
      return json(known ? error.status || 502 : 500, { ok: false, code: known ? error.code : 'community-server-error', message: known ? error.message : '조회 서버에서 처리하지 못했습니다. 서버 상태를 확인하세요.' });
    }
  });
  try {
    await new Promise((done, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', done); });
  } catch (error) { await unlock(); throw error; }
  boundPort = server.address().port;
  server.once('close', unlock);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT || 8767);
  const server = await startCommunityServer({ port });
  console.log(`커뮤니티 자동 조회: http://127.0.0.1:${port}/calc/growth/index.html`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close(() => process.exit(0)));
}
