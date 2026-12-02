import { CONFIG } from './config';
import { t } from './i18n';

/**
 * Ranking online via API (`/api/scores`). Sem API não há ranking: nada é
 * gravado no `localStorage`.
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
  runId: string | null;
}

export interface LeaderboardBackend {
  top(limit: number): Promise<ScoreEntry[]>;
  startRun(): Promise<string>;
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

/** Perfil do piloto guardado na API: o que o jogo precisa para abrir como estava em qualquer aparelho. */
export interface Profile {
  ship: string | null;
  biome: string | null;
  lang: string | null;
  bestScore: number;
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

export class RankingUnavailableError extends Error {
  constructor(cause?: unknown) {
    super('ranking online indisponível', { cause });
  }
}

export class ScoreRejectedError extends Error {
  constructor(readonly status: number) {
    super(`pontuação recusada pelo ranking (${status})`);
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

function isSession(v: unknown): v is Session {
  if (typeof v !== 'object' || v === null) return false;
  const s = v as Record<string, unknown>;
  return typeof s.name === 'string' && typeof s.token === 'string' && typeof s.expiresAt === 'number';
}

const bearer = (token: string): HeadersInit => ({ authorization: `Bearer ${token}` });

class RemoteBackend implements LeaderboardBackend, AuthBackend {
  constructor(private readonly baseUrl: string) {}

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

  /** Perfil do piloto da sessão; `null` se a sessão não vale mais. */
  async getProfile(token: string): Promise<Profile | null> {
    let data: unknown;
    try {
      data = await this.request('/profile', { headers: bearer(token) });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return null;
      throw err;
    }
    const p = (data ?? {}) as Record<string, unknown>;
    return {
      ship: typeof p.ship === 'string' ? p.ship : null,
      biome: typeof p.biome === 'string' ? p.biome : null,
      lang: p.lang === 'pt' || p.lang === 'en' ? p.lang : null,
      bestScore: typeof p.bestScore === 'number' && Number.isFinite(p.bestScore) ? p.bestScore : 0,
    };
  }

  /** `keepalive` deixa o envio terminar mesmo se a página estiver fechando. */
  async saveProfile(token: string, patch: { ship?: string; biome?: string; lang?: string }): Promise<void> {
    await this.request('/profile', { method: 'PUT', headers: bearer(token), body: JSON.stringify(patch), keepalive: true });
  }

  async top(limit: number): Promise<ScoreEntry[]> {
    let data: unknown;
    try {
      data = await this.request(`/scores?limit=${limit}`);
    } catch (err) {
      throw new RankingUnavailableError(err);
    }
    if (!Array.isArray(data)) throw new RankingUnavailableError('resposta inesperada em /scores');
    return data.filter(isEntry);
  }

  async startRun(): Promise<string> {
    let data: unknown;
    try {
      data = await this.request('/runs', { method: 'POST' });
    } catch (err) {
      throw new RankingUnavailableError(err);
    }
    const runId = (data as { runId?: unknown } | null)?.runId;
    if (typeof runId !== 'string') throw new RankingUnavailableError('resposta inesperada em POST /runs');
    return runId;
  }

  async submit(score: NewScore, token: string): Promise<ScoreEntry> {
    if (!score.runId) throw new RankingUnavailableError('partida sem bilhete da API');
    let data: unknown;
    try {
      data = await this.request('/scores', {
        method: 'POST',
        headers: bearer(token),
        body: JSON.stringify({ runId: score.runId, score: score.score, maxSpeed: score.maxSpeed }),
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) throw new AuthRequiredError();
      if (err instanceof ApiError && [400, 409, 422].includes(err.status)) throw new ScoreRejectedError(err.status);
      throw new RankingUnavailableError(err);
    }
    if (!isEntry(data)) throw new RankingUnavailableError('resposta inesperada em POST /scores');
    return data;
  }
}

const remote = new RemoteBackend(CONFIG.leaderboard.apiBase);
const backend: LeaderboardBackend = remote;
const auth: AuthBackend = remote;

let currentRun: Promise<string | null> = Promise.resolve(null);

// --- perfil: nave, cenário e idioma do piloto autenticado vão para a API (com um pequeno atraso para juntar trocas) ---
let profileTimer = 0;
let profileDirty = false;

function flushProfile(): void {
  window.clearTimeout(profileTimer);
  if (!profileDirty) return;
  profileDirty = false;
  const session = leaderboard.getSession();
  const ship = safeGet(CONFIG.storage.ship);
  const biome = safeGet(CONFIG.storage.biome);
  const lang = safeGet(CONFIG.storage.lang);
  if (!session || (!ship && !biome && !lang)) return;
  remote
    .saveProfile(session.token, { ...(ship ? { ship } : {}), ...(biome ? { biome } : {}), ...(lang ? { lang } : {}) })
    .catch((err) => console.warn('[leaderboard] perfil não foi salvo:', err));
}

function scheduleProfileSave(): void {
  profileDirty = true;
  window.clearTimeout(profileTimer);
  profileTimer = window.setTimeout(flushProfile, CONFIG.leaderboard.profileSaveDelayMs);
}

// fechou ou recarregou antes do atraso: grava o que estiver pendente
window.addEventListener('pagehide', flushProfile);

export const leaderboard = {
  top: (limit: number = CONFIG.leaderboard.top): Promise<ScoreEntry[]> => backend.top(limit),

  /** Pede à API o bilhete da partida que está começando; o envio do score exige esse bilhete. */
  beginRun(): void {
    currentRun = backend.startRun().catch((err) => {
      console.warn('[leaderboard] partida sem bilhete:', err);
      return null;
    });
  },
  /** Bilhete da última partida iniciada (null se a API não respondeu). */
  takeRun(): Promise<string | null> {
    const run = currentRun;
    currentRun = Promise.resolve(null);
    return run;
  },

  /** Só envia com sessão: sem nick + senha, nada vai para o ranking. */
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

  /**
   * Busca o perfil do piloto autenticado e traz para este aparelho a nave, o cenário, o idioma e o recorde salvos.
   * Devolve `null` sem sessão ou sem API. Perfil ainda vazio (piloto novo) recebe as escolhas deste aparelho.
   */
  async loadProfile(): Promise<Profile | null> {
    const session = this.getSession();
    if (!session) return null;
    let profile: Profile | null;
    try {
      profile = await remote.getProfile(session.token);
    } catch (err) {
      console.warn('[leaderboard] perfil indisponível:', err);
      return null;
    }
    if (!profile) return null;
    if (profile.ship) safeSet(CONFIG.storage.ship, profile.ship);
    if (profile.biome) safeSet(CONFIG.storage.biome, profile.biome);
    if (profile.lang) safeSet(CONFIG.storage.lang, profile.lang);
    if (profile.bestScore > 0) this.commitBest(profile.bestScore);
    if (!profile.ship || !profile.biome || !profile.lang) scheduleProfileSave();
    return profile;
  },

  /** O idioma mudou (já está salvo no navegador): manda junto na próxima gravação do perfil. */
  markProfileDirty(): void {
    scheduleProfileSave();
  },
  /** Idioma salvo neste navegador (pelo jogador ou vindo do perfil). */
  getLang(): string | null {
    return safeGet(CONFIG.storage.lang);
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
    scheduleProfileSave();
  },

  /** Id do cenário inicial escolhido no menu. */
  getBiome(): string | null {
    return safeGet(CONFIG.storage.biome);
  },
  setBiome(id: string): void {
    safeSet(CONFIG.storage.biome, id);
    scheduleProfileSave();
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
