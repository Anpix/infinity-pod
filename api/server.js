import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const PORT = Number(process.env.PORT ?? 8080);
const HOST = process.env.HOST ?? '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR ?? './data';
const MAX_NAME = 16;
const MAX_SCORE = 100_000_000;
const MAX_SPEED = 100_000;
const MAX_LIMIT = 50;
const MAX_BODY = 1024;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 30;

mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(join(DATA_DIR, 'ranking.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA busy_timeout = 2000;
  CREATE TABLE IF NOT EXISTS best_scores (
    name       TEXT PRIMARY KEY,
    score      INTEGER NOT NULL,
    max_speed  INTEGER NOT NULL,
    runs       INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_best_scores_rank ON best_scores (score DESC, created_at ASC);
`);

const selectTop = db.prepare(
  'SELECT name, score, max_speed, created_at FROM best_scores ORDER BY score DESC, created_at ASC LIMIT ?',
);
const selectOne = db.prepare('SELECT name, score, max_speed, created_at FROM best_scores WHERE name = ?');
const selectRank = db.prepare(
  'SELECT COUNT(*) + 1 AS rank FROM best_scores WHERE score > ? OR (score = ? AND created_at < ?)',
);
const upsert = db.prepare(`
  INSERT INTO best_scores (name, score, max_speed, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?)
  ON CONFLICT (name) DO UPDATE SET
    runs       = runs + 1,
    updated_at = excluded.updated_at,
    max_speed  = CASE WHEN excluded.score > score THEN excluded.max_speed ELSE max_speed END,
    created_at = CASE WHEN excluded.score > score THEN excluded.created_at ELSE created_at END,
    score      = MAX(score, excluded.score)
`);
const deleteOne = db.prepare('DELETE FROM best_scores WHERE name = ?');

const toEntry = (row) => ({
  id: `pilot:${row.name}`,
  name: row.name,
  score: Number(row.score),
  maxSpeed: Number(row.max_speed),
  createdAt: Number(row.created_at),
});

const sanitizeName = (raw) => {
  const cleaned = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME)
    .toUpperCase();
  return cleaned.length > 0 ? cleaned : 'PILOTO';
};

const clampInt = (value, max) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.min(Math.floor(n), max);
};

const hits = new Map();
const rateLimited = (ip) => {
  const now = Date.now();
  const bucket = hits.get(ip);
  if (!bucket || now - bucket.start > RATE_WINDOW_MS) {
    hits.set(ip, { start: now, count: 1 });
    return false;
  }
  bucket.count += 1;
  return bucket.count > RATE_MAX;
};
setInterval(() => {
  const now = Date.now();
  for (const [ip, bucket] of hits) if (now - bucket.start > RATE_WINDOW_MS) hits.delete(ip);
}, RATE_WINDOW_MS).unref();

const clientIp = (req) =>
  String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '')
    .split(',')[0]
    .trim();

const send = (res, status, body) => {
  const payload = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(payload),
  });
  res.end(payload);
};

const readJson = (req) =>
  new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('payload too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(Object.assign(new Error('invalid json'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });

const handlers = {
  'GET /health': (_req, res) => send(res, 200, { ok: true }),

  'GET /api/scores': (_req, res, url) => {
    const limit = clampInt(url.searchParams.get('limit') ?? 10, MAX_LIMIT) || 10;
    send(res, 200, selectTop.all(limit).map(toEntry));
  },

  'GET /api/scores/player': (_req, res, url) => {
    const name = sanitizeName(url.searchParams.get('name'));
    const row = selectOne.get(name);
    if (!row) return send(res, 404, { error: 'not found' });
    const { rank } = selectRank.get(row.score, row.score, row.created_at);
    send(res, 200, { ...toEntry(row), rank: Number(rank) });
  },

  'POST /api/scores': async (req, res) => {
    if (rateLimited(clientIp(req))) return send(res, 429, { error: 'too many requests' });
    const body = await readJson(req);
    const score = clampInt(body?.score, MAX_SCORE);
    const maxSpeed = clampInt(body?.maxSpeed ?? 0, MAX_SPEED);
    if (score === null || maxSpeed === null) return send(res, 400, { error: 'score and maxSpeed must be non-negative numbers' });
    const name = sanitizeName(body?.name);
    const now = Date.now();
    upsert.run(name, score, maxSpeed, now, now);
    const row = selectOne.get(name);
    const { rank } = selectRank.get(row.score, row.score, row.created_at);
    send(res, 201, { ...toEntry(row), rank: Number(rank), isBest: Number(row.score) === score && Number(row.created_at) === now });
  },

  'DELETE /api/scores/player': (req, res, url) => {
    const token = process.env.ADMIN_TOKEN;
    if (!token || req.headers.authorization !== `Bearer ${token}`) return send(res, 401, { error: 'unauthorized' });
    const { changes } = deleteOne.run(sanitizeName(url.searchParams.get('name')));
    send(res, changes > 0 ? 204 : 404, changes > 0 ? undefined : { error: 'not found' });
  },
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const handler = handlers[`${req.method} ${url.pathname.replace(/\/+$/, '') || '/'}`];
  if (!handler) return send(res, 404, { error: 'not found' });
  try {
    await handler(req, res, url);
  } catch (err) {
    const status = err?.status ?? 500;
    if (status === 500) console.error(err);
    if (!res.headersSent) send(res, status, { error: status === 500 ? 'internal error' : err.message });
  }
});

server.keepAliveTimeout = 65_000;
server.listen(PORT, HOST, () => console.log(`ranking api on http://${HOST}:${PORT}`));

const shutdown = () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5_000).unref();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
