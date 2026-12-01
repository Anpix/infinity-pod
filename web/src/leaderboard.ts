import { CONFIG } from './config';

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
  submit(score: NewScore): Promise<ScoreEntry>;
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

export function sanitizeName(raw: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, CONFIG.leaderboard.maxNameLength);
  return cleaned.length > 0 ? cleaned.toUpperCase() : 'PILOTO';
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

class RemoteBackend implements LeaderboardBackend {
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
    if (!res.ok) throw new Error(`ranking API ${res.status} em ${path}`);
    return res.json();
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

  async submit(score: NewScore): Promise<ScoreEntry> {
    try {
      const data = await this.request('/scores', {
        method: 'POST',
        body: JSON.stringify({ ...score, name: sanitizeName(score.name) }),
      });
      if (!isEntry(data)) throw new Error('ranking API: resposta inesperada em POST /scores');
      return data;
    } catch (err) {
      console.warn('[leaderboard] usando ranking local:', err);
      return this.fallback.submit(score);
    }
  }
}

const backend: LeaderboardBackend = new RemoteBackend(CONFIG.leaderboard.apiBase, new LocalBackend());

export const leaderboard = {
  top: (limit: number = CONFIG.leaderboard.top): Promise<ScoreEntry[]> => backend.top(limit),
  submit: (score: NewScore): Promise<ScoreEntry> => backend.submit(score),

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
