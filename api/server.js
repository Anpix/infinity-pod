import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';

const PORT = Number(process.env.PORT ?? 8080);
const HOST = process.env.HOST ?? '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR ?? './data';
const MIN_NAME = 3;
const MAX_NAME = 12;
const MAX_SCORE = 100_000_000;
const MAX_SPEED = 100_000;
const MAX_LIMIT = 50;
const MAX_BODY = 1024;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 30;
const LOGIN_RATE_MAX = 10;
const MIN_PASSWORD = 4;
const MAX_PASSWORD = 128;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const RUN_TTL_MS = 30 * 60 * 1000;
const MAX_POINTS_PER_SECOND = Number(process.env.MAX_POINTS_PER_SECOND ?? 4000);
const SCHEMA_VERSION = 2;

const scryptAsync = promisify(scrypt);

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
  CREATE TABLE IF NOT EXISTS runs (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    score      INTEGER NOT NULL,
    max_speed  INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_runs_name ON runs (name, created_at DESC);
  CREATE TABLE IF NOT EXISTS run_tickets (
    token_hash TEXT PRIMARY KEY,
    started_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS pilots (
    name       TEXT PRIMARY KEY,
    salt       BLOB NOT NULL,
    hash       BLOB NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_name ON sessions (name);
  CREATE TABLE IF NOT EXISTS profiles (
    name       TEXT PRIMARY KEY,
    ship       TEXT,
    biome      TEXT,
    lang       TEXT,
    updated_at INTEGER NOT NULL
  );
`);

const { user_version: schemaVersion } = db.prepare('PRAGMA user_version').get();
if (schemaVersion < SCHEMA_VERSION) {
  db.exec('BEGIN');
  if (schemaVersion < 1) db.exec('DELETE FROM best_scores');
  if (schemaVersion < 2) {
    db.exec('INSERT INTO runs (name, score, max_speed, created_at) SELECT name, score, max_speed, created_at FROM best_scores');
  }
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}; COMMIT;`);
}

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
const insertRun = db.prepare('INSERT INTO runs (name, score, max_speed, created_at) VALUES (?, ?, ?, ?)');
const selectRuns = db.prepare(
  'SELECT id, name, score, max_speed, created_at FROM runs WHERE name = ? ORDER BY created_at DESC, id DESC LIMIT ?',
);
const deleteRuns = db.prepare('DELETE FROM runs WHERE name = ?');
const insertTicket = db.prepare('INSERT INTO run_tickets (token_hash, started_at) VALUES (?, ?)');
const takeTicket = db.prepare('DELETE FROM run_tickets WHERE token_hash = ? RETURNING started_at');
const deleteExpiredTickets = db.prepare('DELETE FROM run_tickets WHERE started_at <= ?');
const deleteOne = db.prepare('DELETE FROM best_scores WHERE name = ?');
const selectPilot = db.prepare('SELECT salt, hash FROM pilots WHERE name = ?');
const insertPilot = db.prepare(
  'INSERT INTO pilots (name, salt, hash, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (name) DO NOTHING',
);
const deletePilot = db.prepare('DELETE FROM pilots WHERE name = ?');
const insertSession = db.prepare('INSERT INTO sessions (token_hash, name, created_at, expires_at) VALUES (?, ?, ?, ?)');
const selectSession = db.prepare('SELECT name FROM sessions WHERE token_hash = ? AND expires_at > ?');
const deleteSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
const deletePilotSessions = db.prepare('DELETE FROM sessions WHERE name = ?');
const deleteExpiredSessions = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');
const selectProfile = db.prepare('SELECT ship, biome, lang FROM profiles WHERE name = ?');
const upsertProfile = db.prepare(`
  INSERT INTO profiles (name, ship, biome, lang, updated_at)
  VALUES (?, ?, ?, ?, ?)
  ON CONFLICT (name) DO UPDATE SET
    ship       = COALESCE(excluded.ship, ship),
    biome      = COALESCE(excluded.biome, biome),
    lang       = COALESCE(excluded.lang, lang),
    updated_at = excluded.updated_at
`);
const deleteProfile = db.prepare('DELETE FROM profiles WHERE name = ?');

const toEntry = (row) => ({
  id: `pilot:${row.name}`,
  name: row.name,
  score: Number(row.score),
  maxSpeed: Number(row.max_speed),
  createdAt: Number(row.created_at),
});

const toRun = (row) => ({
  id: `run:${row.id}`,
  name: row.name,
  score: Number(row.score),
  maxSpeed: Number(row.max_speed),
  createdAt: Number(row.created_at),
});

// Perfil do piloto: o que o jogo precisa para abrir como estava (nave, cenário inicial, idioma e recorde).
// O recorde não é copiado: vem de `best_scores`, que já é a fonte da verdade.
const toProfile = (name) => {
  const row = selectProfile.get(name);
  const best = selectOne.get(name);
  return {
    name,
    ship: row?.ship ?? null,
    biome: row?.biome ?? null,
    lang: row?.lang ?? null,
    bestScore: best ? Number(best.score) : 0,
    bestSpeed: best ? Number(best.max_speed) : 0,
  };
};

// ids de nave e de cenário são slugs curtos; a API não conhece a lista, o jogo ignora o que não existir
const slug = (value) => (typeof value === 'string' && /^[a-z0-9_-]{1,24}$/.test(value) ? value : null);

const cleanName = (raw) =>
  String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();

const validName = (name) => name.length >= MIN_NAME && name.length <= MAX_NAME;

const sanitizeName = (raw) => cleanName(raw) || 'PILOTO';

const clampInt = (value, max) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.min(Math.floor(n), max);
};

const hits = new Map();
const rateLimited = (key, max = RATE_MAX) => {
  const now = Date.now();
  const bucket = hits.get(key);
  if (!bucket || now - bucket.start > RATE_WINDOW_MS) {
    hits.set(key, { start: now, count: 1 });
    return false;
  }
  bucket.count += 1;
  return bucket.count > max;
};
setInterval(() => {
  const now = Date.now();
  for (const [ip, bucket] of hits) if (now - bucket.start > RATE_WINDOW_MS) hits.delete(ip);
}, RATE_WINDOW_MS).unref();

const clientIp = (req) =>
  String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '')
    .split(',')[0]
    .trim();

const hashPassword = async (password, salt) => Buffer.from(await scryptAsync(password, salt, 64));
const hashToken = (token) => createHash('sha256').update(token).digest('hex');

const bearer = (req) => /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1] ?? null;

const sessionPilot = (req) => {
  const token = bearer(req);
  return token ? (selectSession.get(hashToken(token), Date.now())?.name ?? null) : null;
};

const createSession = (name) => {
  const now = Date.now();
  const token = randomBytes(32).toString('base64url');
  const expiresAt = now + SESSION_TTL_MS;
  deleteExpiredSessions.run(now);
  insertSession.run(hashToken(token), name, now, expiresAt);
  return { token, expiresAt };
};

const removePilot = (name) => {
  db.exec('BEGIN');
  try {
    const { changes } = deleteOne.run(name);
    deleteRuns.run(name);
    const { changes: accounts } = deletePilot.run(name);
    deletePilotSessions.run(name);
    deleteProfile.run(name);
    db.exec('COMMIT');
    return changes + accounts;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
};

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
    const name = cleanName(url.searchParams.get('name'));
    if (!validName(name)) return send(res, 400, { error: `name must have ${MIN_NAME} to ${MAX_NAME} characters` });
    const row = selectOne.get(name);
    if (!row) return send(res, 404, { error: 'not found' });
    const { rank } = selectRank.get(row.score, row.score, row.created_at);
    send(res, 200, { ...toEntry(row), rank: Number(rank) });
  },

  'GET /api/scores/runs': (_req, res, url) => {
    const name = cleanName(url.searchParams.get('name'));
    if (!validName(name)) return send(res, 400, { error: `name must have ${MIN_NAME} to ${MAX_NAME} characters` });
    const limit = clampInt(url.searchParams.get('limit') ?? 10, MAX_LIMIT) || 10;
    send(res, 200, selectRuns.all(name, limit).map(toRun));
  },

  'POST /api/auth/login': async (req, res) => {
    if (rateLimited(`login:${clientIp(req)}`, LOGIN_RATE_MAX)) return send(res, 429, { error: 'too many requests' });
    const body = await readJson(req);
    const name = cleanName(body?.name);
    const password = typeof body?.password === 'string' ? body.password : '';
    if (!validName(name)) return send(res, 400, { error: `name must have ${MIN_NAME} to ${MAX_NAME} characters` });
    if (password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) {
      return send(res, 400, { error: `password must have ${MIN_PASSWORD} to ${MAX_PASSWORD} characters` });
    }
    if (rateLimited(`login-name:${name}`, LOGIN_RATE_MAX)) return send(res, 429, { error: 'too many requests' });

    let created = false;
    let pilot = selectPilot.get(name);
    if (!pilot) {
      const salt = randomBytes(16);
      const hash = await hashPassword(password, salt);
      created = insertPilot.run(name, salt, hash, Date.now()).changes > 0;
      pilot = selectPilot.get(name);
    }
    if (!created) {
      const hash = await hashPassword(password, pilot.salt);
      if (!timingSafeEqual(hash, Buffer.from(pilot.hash))) return send(res, 401, { error: 'wrong password' });
    }
    send(res, created ? 201 : 200, { name, created, ...createSession(name) });
  },

  'GET /api/auth/me': (req, res) => {
    const name = sessionPilot(req);
    if (!name) return send(res, 401, { error: 'unauthorized' });
    send(res, 200, { name });
  },

  'POST /api/auth/logout': (req, res) => {
    const token = bearer(req);
    if (token) deleteSession.run(hashToken(token));
    send(res, 204);
  },

  'GET /api/profile': (req, res) => {
    const name = sessionPilot(req);
    if (!name) return send(res, 401, { error: 'unauthorized' });
    send(res, 200, toProfile(name));
  },

  'PUT /api/profile': async (req, res) => {
    if (rateLimited(`profile:${clientIp(req)}`)) return send(res, 429, { error: 'too many requests' });
    const name = sessionPilot(req);
    if (!name) return send(res, 401, { error: 'unauthorized' });
    const body = await readJson(req);
    const ship = body?.ship === undefined ? null : slug(body.ship);
    const biome = body?.biome === undefined ? null : slug(body.biome);
    const lang = body?.lang === undefined ? null : slug(body.lang);
    if (
      (body?.ship !== undefined && ship === null) ||
      (body?.biome !== undefined && biome === null) ||
      (body?.lang !== undefined && lang === null)
    ) {
      return send(res, 400, { error: 'ship, biome and lang must be short lowercase ids' });
    }
    if (ship === null && biome === null && lang === null) return send(res, 400, { error: 'nothing to save' });
    upsertProfile.run(name, ship, biome, lang, Date.now());
    send(res, 200, toProfile(name));
  },

  'POST /api/runs': (req, res) => {
    if (rateLimited(`run:${clientIp(req)}`)) return send(res, 429, { error: 'too many requests' });
    const now = Date.now();
    const runId = randomBytes(24).toString('base64url');
    deleteExpiredTickets.run(now - RUN_TTL_MS);
    insertTicket.run(hashToken(runId), now);
    send(res, 201, { runId, startedAt: now });
  },

  'POST /api/scores': async (req, res) => {
    if (rateLimited(clientIp(req))) return send(res, 429, { error: 'too many requests' });
    const name = sessionPilot(req);
    if (!name) return send(res, 401, { error: 'unauthorized' });
    const body = await readJson(req);
    const score = clampInt(body?.score, MAX_SCORE);
    const maxSpeed = clampInt(body?.maxSpeed ?? 0, MAX_SPEED);
    if (score === null || maxSpeed === null) return send(res, 400, { error: 'score and maxSpeed must be non-negative numbers' });
    if (typeof body?.runId !== 'string') return send(res, 400, { error: 'runId is required' });
    const now = Date.now();
    const ticket = takeTicket.get(hashToken(body.runId));
    const elapsedMs = ticket ? now - Number(ticket.started_at) : Infinity;
    if (elapsedMs > RUN_TTL_MS) return send(res, 409, { error: 'run is unknown, already used or expired' });
    if (score > Math.ceil((elapsedMs / 1000) * MAX_POINTS_PER_SECOND)) {
      return send(res, 422, { error: 'score is not plausible for the run duration' });
    }
    db.exec('BEGIN');
    try {
      insertRun.run(name, score, maxSpeed, now);
      upsert.run(name, score, maxSpeed, now, now);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    const row = selectOne.get(name);
    const { rank } = selectRank.get(row.score, row.score, row.created_at);
    send(res, 201, { ...toEntry(row), rank: Number(rank), isBest: Number(row.score) === score && Number(row.created_at) === now });
  },

  'DELETE /api/scores/player': (req, res, url) => {
    const token = process.env.ADMIN_TOKEN;
    if (!token || req.headers.authorization !== `Bearer ${token}`) return send(res, 401, { error: 'unauthorized' });
    const removed = removePilot(sanitizeName(url.searchParams.get('name')));
    send(res, removed > 0 ? 204 : 404, removed > 0 ? undefined : { error: 'not found' });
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
