import { CONFIG } from './config';
import { t } from './i18n';

/**
 * Ranking online via API (`/api/scores`), com o `localStorage` como reserva
 * quando a API não responde.
 */
export interface ScoreEntry {
  id: string;
  name: string;
  score: number;
  maxSpeed: number;
  createdAt: number;
}

export interface NewScore {
  name: string;
  score: number;
  maxSpeed: number;
}

export interface LeaderboardBackend {
  top(limit: number): Promise<ScoreEntry[]>;
  submit(score: NewScore, token: string): Promise<ScoreEntry>;
}

export interface Session {
  name: string;
  token: string;
  expiresAt: number;
}

export interface LoginResult {
  session: Session;
  created: boolean;
}

export interface AuthBackend {
  login(name: string, password: string): Promise<LoginResult>;
  whoami(token: string): Promise<string | null>;
  logout(token: string): Promise<void>;
}

export type LoginFailure = 'invalid' | 'wrong-password' | 'rate-limited' | 'offline';

export class LoginError extends Error {
  constructor(readonly reason: LoginFailure) {
    super(`login falhou: ${reason}`);
  }
}

export class AuthRequiredError extends Error {
  constructor() {
    super('é preciso entrar com nick e senha para enviar ao ranking');
  }
}

class ApiError extends Error {
  constructor(
    readonly status: number,
    path: string,
  ) {
    super(`ranking API ${status} em ${path}`);
  }
}

const SEED: ReadonlyArray<Omit<ScoreEntry, 'id' | 'createdAt'>> = [
  { name: 'VEXA-9', score: 152400, maxSpeed: 1338 },
  { name: 'DUSTHAWK', score: 96750, maxSpeed: 1296 },
  { name: 'NOVA LYS', score: 61900, maxSpeed: 1248 },
  { name: 'KORRIN', score: 38400, maxSpeed: 1176 },
  { name: 'MIRA QO', score: 24850, maxSpeed: 1104 },
  { name: 'RASK', score: 15600, maxSpeed: 1020 },
  { name: 'ZETH', score: 9200, maxSpeed: 942 },
  { name: 'TUCA TURBO', score: 5100, maxSpeed: 870 },
  { name: 'GRAXA', score: 2400, maxSpeed: 624 },
  { name: 'NOVATO', score: 900, maxSpeed: 558 },
];

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage indisponível (modo privado etc.): segue só em memória */
  }
}

function safeRemove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* storage indisponível */
  }
}

export function sanitizeName(raw: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, CONFIG.leaderboard.maxNameLength);
  return cleaned.length > 0 ? cleaned.toUpperCase() : t('PILOTO');
}

function isEntry(v: unknown): v is ScoreEntry {
  if (typeof v !== 'object' || v === null) return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e.id === 'string' &&
    typeof e.name === 'string' &&
    typeof e.score === 'number' &&
    Number.isFinite(e.score) &&
    typeof e.maxSpeed === 'number' &&
    typeof e.createdAt === 'number'
  );
}

class LocalBackend implements LeaderboardBackend {
  private cache: ScoreEntry[] | null = null;

  private load(): ScoreEntry[] {
    if (this.cache) return this.cache;
    let list: ScoreEntry[] | null = null;
    const raw = safeGet(CONFIG.storage.scores);
    if (raw) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) list = parsed.filter(isEntry);
      } catch {
        list = null;
      }
    }
    if (!list) {
      const base = Date.now() - 86_400_000;
      list = SEED.map((s, i) => ({ ...s, id: `seed-${i}`, createdAt: base - i * 3_600_000 }));
      safeSet(CONFIG.storage.scores, JSON.stringify(list));
    }
    this.cache = list;
    return list;
  }

  private save(list: ScoreEntry[]): void {
    this.cache = list;
    safeSet(CONFIG.storage.scores, JSON.stringify(list));
  }

  async top(limit: number): Promise<ScoreEntry[]> {
    return [...this.load()]
      .sort((a, b) => b.score - a.score || a.createdAt - b.createdAt)
      .slice(0, limit);
  }

  async submit(score: NewScore): Promise<ScoreEntry> {
    const entry: ScoreEntry = {
      id: `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      name: sanitizeName(score.name),
      score: Math.max(0, Math.floor(score.score)),
      maxSpeed: Math.max(0, Math.round(score.maxSpeed)),
      createdAt: Date.now(),
    };
    const list = [...this.load(), entry]
      .sort((a, b) => b.score - a.score || a.createdAt - b.createdAt)
      .slice(0, CONFIG.leaderboard.keep);
    this.save(list);
    return entry;
  }
}

function isSession(v: unknown): v is Session {
  if (typeof v !== 'object' || v === null) return false;
  const s = v as Record<string, unknown>;
  return typeof s.name === 'string' && typeof s.token === 'string' && typeof s.expiresAt === 'number';
}

const bearer = (token: string): HeadersInit => ({ authorization: `Bearer ${token}` });

class RemoteBackend implements LeaderboardBackend, AuthBackend {
  constructor(
    private readonly baseUrl: string,
    private readonly fallback: LeaderboardBackend,
  ) {}

  private async request(path: string, init?: RequestInit): Promise<unknown> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: { 'content-type': 'application/json', ...init?.headers },
      signal: AbortSignal.timeout(CONFIG.leaderboard.apiTimeoutMs),
    });
    if (!res.ok) throw new ApiError(res.status, path);
    return res.status === 204 ? null : res.json();
  }

  async login(name: string, password: string): Promise<LoginResult> {
    let data: unknown;
    try {
      data = await this.request('/auth/login', { method: 'POST', body: JSON.stringify({ name, password }) });
    } catch (err) {
      if (err instanceof ApiError && err.status === 400) throw new LoginError('invalid');
      if (err instanceof ApiError && err.status === 401) throw new LoginError('wrong-password');
      if (err instanceof ApiError && err.status === 429) throw new LoginError('rate-limited');
      console.warn('[leaderboard] login indisponível:', err);
      throw new LoginError('offline');
    }
    if (!isSession(data)) throw new LoginError('offline');
    const created = (data as { created?: unknown }).created === true;
    return { session: { name: data.name, token: data.token, expiresAt: data.expiresAt }, created };
  }

  async whoami(token: string): Promise<string | null> {
    try {
      const data = await this.request('/auth/me', { headers: bearer(token) });
      const name = (data as { name?: unknown } | null)?.name;
      return typeof name === 'string' ? name : null;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return null;
      throw err;
    }
  }

  async logout(token: string): Promise<void> {
    await this.request('/auth/logout', { method: 'POST', headers: bearer(token) });
  }

  async top(limit: number): Promise<ScoreEntry[]> {
    try {
      const data = await this.request(`/scores?limit=${limit}`);
      if (!Array.isArray(data)) throw new Error('ranking API: resposta inesperada em /scores');
      return data.filter(isEntry);
    } catch (err) {
      console.warn('[leaderboard] usando ranking local:', err);
      return this.fallback.top(limit);
    }
  }

  async submit(score: NewScore, token: string): Promise<ScoreEntry> {
    try {
      const data = await this.request('/scores', {
        method: 'POST',
        headers: bearer(token),
        body: JSON.stringify({ score: score.score, maxSpeed: score.maxSpeed }),
      });
      if (!isEntry(data)) throw new Error('ranking API: resposta inesperada em POST /scores');
      return data;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) throw new AuthRequiredError();
      console.warn('[leaderboard] usando ranking local:', err);
      return this.fallback.submit(score, token);
    }
  }
}

const remote = new RemoteBackend(CONFIG.leaderboard.apiBase, new LocalBackend());
const backend: LeaderboardBackend = remote;
const auth: AuthBackend = remote;

export const leaderboard = {
  top: (limit: number = CONFIG.leaderboard.top): Promise<ScoreEntry[]> => backend.top(limit),

  /** Só envia com sessão: sem nick + senha, nada vai para o ranking (nem o local). */
  async submit(score: NewScore): Promise<ScoreEntry> {
    const session = this.getSession();
    if (!session) throw new AuthRequiredError();
    try {
      return await backend.submit({ ...score, name: session.name }, session.token);
    } catch (err) {
      if (err instanceof AuthRequiredError) this.clearSession();
      throw err;
    }
  },

  getSession(): Session | null {
    const raw = safeGet(CONFIG.storage.session);
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      return isSession(parsed) && parsed.expiresAt > Date.now() ? parsed : null;
    } catch {
      return null;
    }
  },
  clearSession(): void {
    safeRemove(CONFIG.storage.session);
  },

  async login(name: string, password: string): Promise<LoginResult> {
    const result = await auth.login(name.trim(), password);
    safeSet(CONFIG.storage.session, JSON.stringify(result.session));
    this.setPilot(result.session.name);
    return result;
  },
  async logout(): Promise<void> {
    const session = this.getSession();
    this.clearSession();
    if (session) await auth.logout(session.token).catch((err) => console.warn('[leaderboard] logout:', err));
  },
  /** Confere a sessão salva com a API; só a descarta se a API disser que expirou. */
  async verifySession(): Promise<Session | null> {
    const session = this.getSession();
    if (!session) return null;
    try {
      if (await auth.whoami(session.token)) return session;
      this.clearSession();
      return null;
    } catch {
      return session;
    }
  },

  /** Melhor pontuação pessoal deste navegador. */
  getBest(): number {
    const n = Number(safeGet(CONFIG.storage.best));
    return Number.isFinite(n) && n > 0 ? n : 0;
  },
  /** Grava o recorde se for maior; retorna true se bateu o recorde anterior. */
  commitBest(score: number): boolean {
    const prev = this.getBest();
    if (score > prev) {
      safeSet(CONFIG.storage.best, String(Math.floor(score)));
      return true;
    }
    return false;
  },

  getPilot(): string {
    return safeGet(CONFIG.storage.pilot) ?? '';
  },
  setPilot(name: string): void {
    safeSet(CONFIG.storage.pilot, sanitizeName(name));
  },

  getMuted(): boolean {
    return safeGet(CONFIG.storage.muted) === '1';
  },
  setMuted(muted: boolean): void {
    safeSet(CONFIG.storage.muted, muted ? '1' : '0');
  },

  /** Id da nave escolhida (só visual). */
  getShip(): string | null {
    return safeGet(CONFIG.storage.ship);
  },
  setShip(id: string): void {
    safeSet(CONFIG.storage.ship, id);
  },

  /** Id do cenário inicial escolhido no menu. */
  getBiome(): string | null {
    return safeGet(CONFIG.storage.biome);
  },
  setBiome(id: string): void {
    safeSet(CONFIG.storage.biome, id);
  },

  /** Volume (0..100) do motor da nave ou da música; 100 se nunca foi ajustado. */
  getVolume(kind: 'ship' | 'music'): number {
    const raw = safeGet(kind === 'ship' ? CONFIG.storage.volumeShip : CONFIG.storage.volumeMusic);
    const value = raw === null ? NaN : Number(raw);
    return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 100;
  },
  setVolume(kind: 'ship' | 'music', value: number): void {
    safeSet(kind === 'ship' ? CONFIG.storage.volumeShip : CONFIG.storage.volumeMusic, String(value));
  },
};
