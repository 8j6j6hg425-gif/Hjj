// NBA Game Theory Predictor server: static PWA + one JSON state endpoint + scheduler.
// Zero framework, Node >= 20.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import * as store from './store.js';
import { startScheduler, runRefresh } from './scheduler.js';
import { useFixtures } from './fixtures.js';
import { liveGame } from './live.js';

const PORT = Number(process.env.PORT || 8788);
const PUBLIC_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

if (process.env.NBA_FIXTURE_DIR) {
  useFixtures(process.env.NBA_FIXTURE_DIR);
  console.warn(`[server] FIXTURE MODE: feeds read from ${process.env.NBA_FIXTURE_DIR}`);
}

function sendJson(req, res, status, body) {
  const raw = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const etag = `"${crypto.createHash('sha1').update(raw).digest('base64url')}"`;
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache', ETag: etag, 'Access-Control-Allow-Origin': '*', Vary: 'Accept-Encoding' };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
  if (/\bgzip\b/.test(req.headers['accept-encoding'] || '') && raw.length > 1024) {
    res.writeHead(status, { ...headers, 'Content-Encoding': 'gzip' });
    return res.end(zlib.gzipSync(raw));
  }
  res.writeHead(status, headers);
  res.end(raw);
}

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || !path.extname(rel)) rel = '/index.html';
  const file = path.join(PUBLIC_DIR, path.normalize(rel));
  if (!file.startsWith(PUBLIC_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('Not found');
  }
  const ext = path.extname(file);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' || rel === '/sw.js' ? 'no-cache' : 'public, max-age=3600' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/api/state' && req.method === 'GET') {
      const f = path.join(store.dataDir(), 'state.json');
      const raw = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
      if (!raw) return sendJson(req, res, 503, { error: 'No data yet. The first refresh is still running or failed.', meta: store.read('meta.json') });
      return sendJson(req, res, 200, raw);
    }
    const live = /^\/api\/live\/(\d{4,12})$/.exec(url.pathname);
    if (live && req.method === 'GET') {
      try {
        const data = await liveGame(live[1]);
        return data ? sendJson(req, res, 200, data) : sendJson(req, res, 404, { error: 'game not in feed' });
      } catch (e) {
        return sendJson(req, res, 502, { error: `live feed unavailable: ${e.message}` });
      }
    }
    if (url.pathname === '/api/health') {
      const s = store.read('state.json');
      return sendJson(req, res, 200, { ok: true, generatedAt: s?.generatedAt || null, day: s?.day || null, meta: store.read('meta.json') });
    }
    if (url.pathname === '/api/refresh' && req.method === 'POST') {
      const token = process.env.NBA_ADMIN_TOKEN;
      if (!token || req.headers.authorization !== `Bearer ${token}`) return sendJson(req, res, 401, { error: 'unauthorized' });
      runRefresh('manual', { republish: url.searchParams.get('republish') === '1' }).catch(() => {});
      return sendJson(req, res, 202, { started: true });
    }
    if (url.pathname.startsWith('/api/')) return sendJson(req, res, 404, { error: 'not found' });
    return serveStatic(req, res, url.pathname);
  } catch (e) {
    console.error(e);
    return sendJson(req, res, 500, { error: 'server error' });
  }
});

server.listen(PORT, () => {
  console.log(`[server] NBA Game Theory Predictor on http://localhost:${PORT}`);
  if (process.env.NBA_NO_SCHEDULER !== '1') startScheduler();
});
