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
    rampSeconds: 55,
    /** Depois de `endlessAfter` s a velocidade segue subindo linearmente (até `endlessCap` a mais). */
    endlessAfter: 60,
    endlessPerSecond: 0.24,
    endlessCap: 85,
    /** Resposta da velocidade real em direção à velocidade alvo. */
    response: 2.4,
    kmhFactor: 6,
    overdriveMult: 1.5,
  },

  difficulty: {
    /** Janela inicial fácil: 1 obstáculo por onda, espaçamento largo. */
    graceSeconds: 12,
    /** Tempo de corrida em que a densidade chega no máximo. */
    fullSeconds: 95,
    /** Segunda fase: até aqui os padrões continuam ficando mais cruéis. */
    lateSeconds: 260,
    /** Intervalo entre ondas, em segundos de viagem na velocidade base. */
    rowGapStart: 1.25,
    rowGapEnd: 0.58,
    /** Na segunda fase o intervalo continua caindo até aqui. */
    rowGapLate: 0.5,
    /** Folga extra antes/depois de uma onda que obriga a pular (nunca menos que um pulo inteiro). */
    jumpRowGapMult: 1.3,
    jumpRowGapMin: 0.68,
    firstRowZ: 210,
  },

  overdrive: {
    minCharge: 0.3,
    startCharge: 0.1,
    drainPerSec: 0.2,
    /** Carga lenta: ~8 s jogando bem para chegar em 30%, ~25 s para encher. */
    passivePerSec: 0.004,
    ringCharge: 0.008,
    nearMissCharge: 0.025,
    jumpOverCharge: 0.015,
    scoreMult: 2,
    /** Invencibilidade residual quando o turbo acaba. */
    graceSeconds: 0.75,
  },

  jump: {
    /** Apogeu ~3.4 u, ~0.6 s no ar (menor que o intervalo mínimo em volta de uma onda de pulo). */
    velocity: 22.6,
    gravity: 75,
    /** Descida rápida (baixo / S). */
    diveVelocity: -36,
    /** Ainda aceita o pulo logo depois de sair de uma borda. */
    coyoteSeconds: 0.1,
    /** Pulo apertado um pouco antes de pousar é executado ao tocar o chão. */
    bufferSeconds: 0.14,
  },

  platform: {
    height: 2.6,
    rampLength: 16,
    minLength: 70,
    maxLength: 170,
    firstAfter: 16,
    /** Distância (u) mínima/máxima entre o fim de uma plataforma e o início da próxima. */
    cooldownMin: 160,
    cooldownMax: 520,
    rampChance: 0.7,
    /** Quanto o pod pode estar abaixo do topo e ainda "subir" na plataforma. */
    tolerance: 0.6,
    /** Trecho sem obstáculos depois do fim (pouso). */
    landingClear: 55,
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
    jumpOver: 100,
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
    /** Tolerância vertical para pegar coletáveis. */
    pickupHeight: 1.8,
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

  /** Progressão de cenário: troca de bioma e ciclo de dia/noite (em segundos de corrida). */
  biome: {
    seconds: 30,
    dayNightSeconds: 90,
    /** Duração do amanhecer/anoitecer. */
    dayNightFade: 8,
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

  /** Trilha procedural (`src/music.ts`): bus próprio, mixado abaixo dos efeitos. */
  music: {
    /** Volume do bus de música (o master e o mudo continuam valendo). */
    volume: 0.24,
    menuBpm: 92,
    runBpm: 152,
    /** Swing nas semicolcheias ímpares, em fração do passo (0 = reto). */
    menuSwing: 0.16,
    runSwing: 0,
    /** Crossfade entre os temas (s). */
    crossfade: 1.6,
    /** Na largada a vinheta entra na hora e o tema anterior some por baixo dela nesse tempo (s). */
    startFade: 0.5,
    /** Passa-baixa de cada tema (Hz). Na corrida o filtro abre com a velocidade e o turbo. */
    menuCutoff: 3000,
    runCutoff: 3400,
    runCutoffSpeed: 1600,
    runCutoffOverdrive: 3200,
    /** Game over: o tema do menu volta abafado e mais baixo. */
    gameoverCutoff: 600,
    gameoverGain: 0.6,
    /** Na batida o tema da corrida "para a fita" (o tom despenca) nesse tempo. */
    tapeStopSeconds: 0.9,
    /** Wobble de fita (cents) por tema, saturação suave e chiado de fundo do menu. */
    menuWow: 10,
    runWow: 3,
    saturation: 1.6,
    hiss: 0.01,
    /** Sequenciador: intervalo do timer (ms) e quanto agenda à frente no relógio de áudio (s). */
    tickMs: 25,
    lookahead: 0.12,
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
    /** Âmbar = dá para pular por cima. */
    fence: 0xffc21a,
    gold: 0xffc93a,
  },

  storage: {
    pilot: 'infinitypod.pilot',
    session: 'infinitypod.session',
    best: 'infinitypod.best',
    muted: 'infinitypod.muted',
    ship: 'infinitypod.ship',
    biome: 'infinitypod.biome',
    controls: 'infinitypod.controls.v1',
    volumeShip: 'infinitypod.volume.ship',
    volumeMusic: 'infinitypod.volume.music',
    lang: 'infinitypod.lang',
  },

  leaderboard: {
    minNameLength: 3,
    maxNameLength: 12,
    minPasswordLength: 4,
    maxPasswordLength: 128,
    keep: 50,
    top: 10,
    menuPreview: 5,
    /** Linhas do ranking na tela de fim de corrida antes de expandir (o jogador aparece sempre). */
    overPreview: 3,
    apiBase: import.meta.env.VITE_API_BASE ?? '/api',
    apiTimeoutMs: 4000,
    /** Espera depois da última troca de nave/cenário antes de gravar o perfil na API (ms). */
    profileSaveDelayMs: 400,
  },
} as const;

export type LaneIndex = -2 | -1 | 0 | 1 | 2;

export const laneToX = (lane: number): number => lane * CONFIG.lanes.width;
export const toKmh = (speed: number): number => Math.round(speed * CONFIG.speed.kmhFactor);
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Velocidade base (sem turbo) em função do tempo de corrida: exponencial + rampa infinita. */
export function baseSpeedAt(elapsed: number): number {
  const s = CONFIG.speed;
  const curve = s.start + (s.max - s.start) * (1 - Math.exp(-elapsed / s.rampSeconds));
  const endless = Math.min(s.endlessCap, Math.max(0, elapsed - s.endlessAfter) * s.endlessPerSecond);
  return curve + endless;
}
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Fator de suavização independente de framerate. */
export const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
