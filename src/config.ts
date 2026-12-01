/**
 * Constantes de balanceamento do jogo. Tudo que é "número mágico" mora aqui.
 * Unidades: distância em unidades de mundo (u), tempo em segundos, velocidade em u/s.
 */
export const CONFIG = {
  /** Clamp do deltaTime: evita saltos de física ao trocar de aba. */
  maxDelta: 0.05,

  lanes: {
    indices: [-2, -1, 0, 1, 2] as readonly number[],
    min: -2,
    max: 2,
    width: 3.4,
    /** Quanto maior, mais seca a troca de faixa (suavização exponencial). */
    sharpness: 16,
  },

  speed: {
    menu: 42,
    start: 84,
    max: 150,
    /** Constante de tempo (s) da curva exponencial start -> max. */
    rampSeconds: 95,
    /** Resposta da velocidade real em direção à velocidade alvo. */
    response: 2.4,
    kmhFactor: 6,
    overdriveMult: 1.5,
  },

  difficulty: {
    /** Janela inicial fácil: 1 obstáculo por onda, espaçamento largo. */
    graceSeconds: 15,
    /** Tempo de corrida em que a densidade chega no máximo. */
    fullSeconds: 150,
    /** Intervalo entre ondas, em segundos de viagem na velocidade base. */
    rowGapStart: 1.3,
    rowGapEnd: 0.66,
    firstRowZ: 210,
  },

  overdrive: {
    minCharge: 0.3,
    startCharge: 0.2,
    drainPerSec: 0.2,
    passivePerSec: 0.012,
    ringCharge: 0.05,
    nearMissCharge: 0.14,
    scoreMult: 2,
    /** Invencibilidade residual quando o turbo acaba. */
    graceSeconds: 0.75,
  },

  shield: {
    invulnSeconds: 1.2,
    firstAfter: 20,
    intervalMin: 24,
    intervalMax: 42,
  },

  score: {
    perUnit: 0.3,
    ring: 50,
    nearMiss: 150,
    smash: 100,
    /** Multiplicador máximo (x9 exige 64 near-misses encadeados). */
    comboMax: 9,
    comboSeconds: 4,
    comboDecaySeconds: 2.5,
    comboRingExtend: 0.35,
  },

  hitbox: {
    podHalfWidth: 1.0,
    podHalfDepth: 2.1,
    /** < 1 perdoa raspões (0.85 = 15% mais generosa para o jogador). */
    forgiveness: 0.85,
    pickupRadius: 1.9,
    /** Distância máxima (em faixas) até a borda do obstáculo para contar "fina". */
    nearMissLanes: 1.4,
  },

  camera: {
    fov: 65,
    fovOverdrive: 85,
    fovSpeedBonus: 5,
    height: 4.5,
    distance: 10.8,
    lookAhead: 16,
    followX: 0.72,
    lag: 6,
  },

  world: {
    spawnZ: 340,
    despawnZ: 30,
    fogDensity: 0.0048,
    groundWidth: 80,
    groundLength: 600,
    groundTile: 80,
    chunkLength: 60,
    chunkCount: 9,
  },

  pod: {
    hoverHeight: 1.3,
  },

  fx: {
    bloom: true,
    shakeNearMiss: 0.3,
    shakeShield: 0.7,
    shakeSmash: 0.4,
    shakeCrash: 1,
    crashSlowmoSeconds: 0.8,
    crashTimeScale: 0.16,
    /** Bloqueio de restart logo após o game over (evita reinício acidental). */
    restartLockSeconds: 0.6,
  },

  colors: {
    fog: 0xe58a4c,
    skyHorizon: 0xe58a4c,
    skyMid: 0xc4472a,
    skyTop: 0x33123a,
    sun: 0xffd9a0,
    cyan: 0x3df2ff,
    amber: 0xffb347,
    hazard: 0xff3a2a,
    barrier: 0xff2d7a,
    gold: 0xffc93a,
  },

  storage: {
    pilot: 'infinitypod.pilot',
    scores: 'infinitypod.scores.v1',
    best: 'infinitypod.best',
    muted: 'infinitypod.muted',
  },

  leaderboard: {
    maxNameLength: 16,
    keep: 50,
    top: 10,
    menuPreview: 5,
  },
} as const;

export type LaneIndex = -2 | -1 | 0 | 1 | 2;

export const laneToX = (lane: number): number => lane * CONFIG.lanes.width;
export const toKmh = (speed: number): number => Math.round(speed * CONFIG.speed.kmhFactor);
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Fator de suavização independente de framerate. */
export const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
