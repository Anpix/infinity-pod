/**
 * SoundEngine: todo o áudio é sintetizado em tempo real com a Web Audio API (zero arquivos).
 * O AudioContext só é criado em `init()`, que deve ser chamado dentro de um gesto do usuário.
 * A trilha (`music.ts`) também nasce em `init()`, num bus próprio ligado ao master.
 */
import { MusicPlayer, type MusicMode } from './music';

type OscType = 'sine' | 'square' | 'sawtooth' | 'triangle';

interface ToneOptions {
  type: OscType;
  from: number;
  to?: number;
  duration: number;
  gain: number;
  delay?: number;
  attack?: number;
}

interface NoiseOptions {
  filter: BiquadFilterType;
  from: number;
  to?: number;
  q?: number;
  duration: number;
  gain: number;
  delay?: number;
  attack?: number;
}

/** Curva de um parâmetro do motor: [parado, + por velocidade (0..1), + no turbo (0..1)]. */
type Curve = readonly [number, number, number];

/** Motor "em batidas": em vez de contínuo, o ronco sai em golpes separados (toc.. toc.. toc). */
interface EnginePulse {
  /** Duração relativa de cada batida do ciclo; `[1]` = batida regular (a média deve ficar perto de 1). */
  pattern: readonly number[];
  /** Batidas por segundo. */
  rate: Curve;
  /** Volume entre as batidas (0 = silêncio total) e quanto o turbo preenche esse vão. */
  floor: number;
  floorOverdrive: number;
  /** Fração da batida que o som leva para cair, limitada a `tail` segundos (batida seca). */
  decay: number;
  tail: number;
  /** Queda de tom no início de cada batida, em cents (o "t" do tuc). */
  kick: number;
  /** Volume do estalo de ruído em cada batida. */
  click: number;
}

/** Timbre de um motor. Todos usam o mesmo grafo; só os parâmetros mudam. */
interface EngineVoice {
  /** Formas de onda de A, B e do sub. */
  waves: readonly [OscType, OscType, OscType];
  /** Volume de A, B e do sub. */
  mix: readonly [number, number, number];
  /** Frequência de B e do sub em relação a A. */
  ratioB: number;
  ratioSub: number;
  /** Frequência de A em Hz. */
  freq: Curve;
  filter: 'lowpass' | 'bandpass';
  cutoff: Curve;
  q: number;
  /** Tremolo: forma, velocidade (Hz) e profundidade (0..0.5). */
  lfoWave: OscType;
  lfoRate: Curve;
  lfoDepth: number;
  /** Assobio de turbina. */
  whineWave: OscType;
  whineFreq: Curve;
  whineGain: Curve;
  /** Quanto de vento/ruído entra na mistura (1 = padrão). */
  wind: number;
  /** Ajuste de volume para todos os timbres soarem com a mesma força. */
  gain: number;
  pulse?: EnginePulse;
}

export type EngineVoiceId =
  | 'classic'
  | 'trapaceiro'
  | 'cruzada'
  | 'sentinela'
  | 'tufao'
  | 'quarteto'
  | 'brasa'
  | 'vespa'
  | 'cometa';

/** Um timbre por nave (`PodVariant.voice`). É só som: nenhuma nave anda mais por causa dele. */
export const ENGINE_VOICES: Record<EngineVoiceId, EngineVoice> = {
  // ronco de serra com pulsação rápida (o som original do jogo)
  classic: {
    waves: ['sawtooth', 'sawtooth', 'square'],
    mix: [0.34, 0.3, 0.22],
    ratioB: 1.011,
    ratioSub: 0.5,
    freq: [50, 62, 48],
    filter: 'lowpass',
    cutoff: [360, 1500, 2600],
    q: 5,
    lfoWave: 'sine',
    lfoRate: [9, 13, 16],
    lfoDepth: 0.24,
    whineWave: 'triangle',
    whineFreq: [480, 900, 950],
    whineGain: [0.01, 0.016, 0.03],
    wind: 1,
    gain: 1,
  },
  // motor grande em batidas regulares: toc.. toc.. toc a ~240 por minuto parado, acelerando com a velocidade
  trapaceiro: {
    waves: ['sawtooth', 'square', 'square'],
    mix: [0.4, 0.22, 0.34],
    ratioB: 1.008,
    ratioSub: 0.5,
    freq: [38, 26, 30],
    filter: 'lowpass',
    cutoff: [300, 900, 2200],
    q: 3,
    lfoWave: 'sine',
    lfoRate: [5, 4, 6],
    lfoDepth: 0.08,
    whineWave: 'triangle',
    whineFreq: [300, 500, 700],
    whineGain: [0.004, 0.008, 0.02],
    wind: 0.6,
    gain: 1.4,
    pulse: {
      pattern: [1],
      rate: [4, 5, 6],
      floor: 0.14,
      floorOverdrive: 0.25,
      decay: 0.7,
      tail: 0.2,
      kick: 900,
      click: 0.16,
    },
  },
  // caça: zumbido limpo com bastante jato de ar
  cruzada: {
    waves: ['triangle', 'sawtooth', 'sine'],
    mix: [0.4, 0.12, 0.3],
    ratioB: 2,
    ratioSub: 0.5,
    freq: [72, 60, 55],
    filter: 'lowpass',
    cutoff: [500, 1400, 2400],
    q: 1.2,
    lfoWave: 'sine',
    lfoRate: [3, 2, 4],
    lfoDepth: 0.06,
    whineWave: 'sine',
    whineFreq: [620, 1100, 1300],
    whineGain: [0.014, 0.02, 0.03],
    wind: 2.2,
    gain: 0.85,
  },
  // uivo: duas serras a um semitom uma da outra, por um filtro de banda que sobe com a velocidade
  sentinela: {
    waves: ['sawtooth', 'sawtooth', 'sawtooth'],
    mix: [0.3, 0.3, 0.16],
    ratioB: 1.059,
    ratioSub: 0.5,
    freq: [128, 120, 140],
    filter: 'bandpass',
    cutoff: [620, 1100, 1500],
    q: 2.4,
    lfoWave: 'sawtooth',
    lfoRate: [21, 14, 20],
    lfoDepth: 0.2,
    whineWave: 'sawtooth',
    whineFreq: [780, 1300, 1500],
    whineGain: [0.006, 0.012, 0.02],
    wind: 1.6,
    gain: 1.9,
  },
  // barril: grave e lento, pulsação funda
  tufao: {
    waves: ['sawtooth', 'sawtooth', 'square'],
    mix: [0.36, 0.3, 0.34],
    ratioB: 1.004,
    ratioSub: 0.5,
    freq: [36, 40, 36],
    filter: 'lowpass',
    cutoff: [260, 1000, 2000],
    q: 6,
    lfoWave: 'sine',
    lfoRate: [5.5, 6, 8],
    lfoDepth: 0.42,
    whineWave: 'triangle',
    whineFreq: [240, 420, 500],
    whineGain: [0.006, 0.008, 0.02],
    wind: 1.2,
    gain: 1.15,
  },
  // quatro turbinas pequenas: agudo, em quinta, tremido rápido
  quarteto: {
    waves: ['sawtooth', 'sawtooth', 'square'],
    mix: [0.3, 0.22, 0.12],
    ratioB: 1.497,
    ratioSub: 0.5,
    freq: [92, 90, 70],
    filter: 'lowpass',
    cutoff: [700, 1900, 2800],
    q: 2,
    lfoWave: 'triangle',
    lfoRate: [17, 18, 20],
    lfoDepth: 0.16,
    whineWave: 'triangle',
    whineFreq: [900, 1400, 1300],
    whineGain: [0.014, 0.02, 0.03],
    wind: 0.9,
    gain: 0.95,
  },
  // rosnado: onda quadrada com filtro bem ressonante e tremolo em dente de serra
  brasa: {
    waves: ['square', 'sawtooth', 'square'],
    mix: [0.26, 0.34, 0.26],
    ratioB: 1.01,
    ratioSub: 0.5,
    freq: [56, 58, 52],
    filter: 'lowpass',
    cutoff: [420, 1700, 3000],
    q: 9,
    lfoWave: 'sawtooth',
    lfoRate: [13, 14, 18],
    lfoDepth: 0.3,
    whineWave: 'sawtooth',
    whineFreq: [400, 700, 900],
    whineGain: [0.004, 0.008, 0.02],
    wind: 1,
    gain: 0.9,
  },
  // zumbido de inseto: agudo, estreito e com tremolo muito rápido
  vespa: {
    waves: ['sawtooth', 'sawtooth', 'triangle'],
    mix: [0.3, 0.3, 0.14],
    ratioB: 1.012,
    ratioSub: 2,
    freq: [128, 120, 90],
    filter: 'bandpass',
    cutoff: [900, 1500, 1800],
    q: 1.6,
    lfoWave: 'sine',
    lfoRate: [27, 22, 24],
    lfoDepth: 0.34,
    whineWave: 'square',
    whineFreq: [1100, 1500, 1500],
    whineGain: [0.004, 0.006, 0.012],
    wind: 0.5,
    gain: 2.3,
  },
  // zunido liso de ficção científica: ondas suaves em quinta e assobio em destaque
  cometa: {
    waves: ['triangle', 'sine', 'sine'],
    mix: [0.42, 0.26, 0.3],
    ratioB: 1.5,
    ratioSub: 0.5,
    freq: [82, 70, 60],
    filter: 'lowpass',
    cutoff: [600, 1200, 2200],
    q: 1,
    lfoWave: 'sine',
    lfoRate: [2.2, 1.5, 3],
    lfoDepth: 0.14,
    whineWave: 'sine',
    whineFreq: [900, 1500, 1700],
    whineGain: [0.03, 0.03, 0.04],
    wind: 0.7,
    gain: 0.95,
  },
};

/** Nós do motor contínuo (recriados ao trocar de timbre). */
interface EngineNodes {
  out: GainNode;
  filter: BiquadFilterNode;
  oscA: OscillatorNode;
  oscB: OscillatorNode;
  oscSub: OscillatorNode;
  throb: GainNode;
  lfo: OscillatorNode;
  lfoDepth: GainNode;
  /** Abre e fecha nas batidas dos motores em batidas; fica em 1 nos contínuos. */
  gate: GainNode;
  click: GainNode | null;
  whine: OscillatorNode;
  whineGain: GainNode;
  windFilter: BiquadFilterNode;
  windGain: GainNode;
  sources: AudioScheduledSourceNode[];
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // motor contínuo
  private engine: EngineNodes | null = null;
  private voiceId: EngineVoiceId = 'classic';
  private nextBeat = 0;
  private beat = 0;

  // trilha sonora (o modo pode ser escolhido antes de `init()`)
  private music: MusicPlayer | null = null;
  private musicMode: MusicMode = 'menu';

  private muted: boolean;
  private readonly volume = 0.8;

  // volumes ajustáveis nas configurações (0..1): motor da nave e trilha, cada um no seu bus
  private engineBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private engineVolume = 1;
  private musicVolume = 1;

  constructor(muted = false) {
    this.muted = muted;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  get ready(): boolean {
    return this.ctx !== null;
  }

  /** Inicialização segura: chamar apenas após a primeira interação do usuário. */
  init(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;

    let ctx: AudioContext;
    try {
      ctx = new Ctor();
    } catch {
      return;
    }
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volume;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.knee.value = 12;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    master.connect(limiter).connect(ctx.destination);
    this.master = master;

    const sfx = ctx.createGain();
    sfx.gain.value = 0.9;
    sfx.connect(master);
    this.sfxBus = sfx;

    // ruído branco reutilizável (2 s)
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;

    const engineBus = ctx.createGain();
    engineBus.gain.value = SoundEngine.volumeGain(this.engineVolume);
    engineBus.connect(master);
    this.engineBus = engineBus;
    this.engine = this.buildEngine(ctx, engineBus, ENGINE_VOICES[this.voiceId]);

    const musicBus = ctx.createGain();
    musicBus.gain.value = SoundEngine.volumeGain(this.musicVolume);
    musicBus.connect(master);
    this.musicBus = musicBus;
    this.music = new MusicPlayer(ctx, musicBus, buffer);
    this.music.setMuted(this.muted);
    this.music.setMode(this.musicMode);
    if (ctx.state === 'suspended') void ctx.resume();
  }

  /** O ouvido percebe volume em escala logarítmica: a curva quadrática deixa o controle deslizante uniforme. */
  private static volumeGain(volume: number): number {
    const v = Math.min(1, Math.max(0, volume));
    return v * v;
  }

  /** Volume do motor da nave, 0..1 (1 = mixagem original). Pode ser chamado antes de `init()`. */
  setEngineVolume(volume: number): void {
    this.engineVolume = volume;
    if (this.ctx && this.engineBus) {
      this.engineBus.gain.setTargetAtTime(SoundEngine.volumeGain(volume), this.ctx.currentTime, 0.03);
    }
  }

  /** Volume da trilha sonora, 0..1 (1 = mixagem original). Pode ser chamado antes de `init()`. */
  setMusicVolume(volume: number): void {
    this.musicVolume = volume;
    if (this.ctx && this.musicBus) {
      this.musicBus.gain.setTargetAtTime(SoundEngine.volumeGain(volume), this.ctx.currentTime, 0.03);
    }
  }

  /** Troca o tema da trilha com crossfade. Pode ser chamado antes de `init()` (vale quando o áudio nascer). */
  setMusic(mode: MusicMode): void {
    this.musicMode = mode;
    this.music?.setMode(mode);
  }

  /** Troca o timbre do motor (uma nave = um timbre). Pode ser chamado antes de `init()`. */
  setEngineVoice(id: EngineVoiceId): void {
    if (id === this.voiceId) return;
    this.voiceId = id;
    const ctx = this.ctx;
    if (!ctx || !this.engineBus) return;
    const old = this.engine;
    if (old) {
      // some rápido e para depois, para não estalar
      const t = ctx.currentTime;
      old.out.gain.cancelScheduledValues(t);
      old.out.gain.setTargetAtTime(0, t, 0.03);
      for (const src of old.sources) src.stop(t + 0.25);
      window.setTimeout(() => old.out.disconnect(), 500);
    }
    this.engine = this.buildEngine(ctx, this.engineBus, ENGINE_VOICES[id]);
  }

  private buildEngine(ctx: AudioContext, out: AudioNode, v: EngineVoice): EngineNodes {
    const engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineGain.connect(out);

    const filter = ctx.createBiquadFilter();
    filter.type = v.filter;
    filter.frequency.value = v.cutoff[0];
    filter.Q.value = v.q;

    // "pulsação" característica do motor: tremolo via LFO
    const throb = ctx.createGain();
    throb.gain.value = 1 - v.lfoDepth;
    const lfo = ctx.createOscillator();
    lfo.type = v.lfoWave;
    lfo.frequency.value = v.lfoRate[0];
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = v.lfoDepth;
    lfo.connect(lfoDepth).connect(throb.gain);

    const gate = ctx.createGain();
    gate.gain.value = v.pulse ? v.pulse.floor : 1;

    const voice = (type: OscType, freq: number, gain: number): OscillatorNode => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = gain;
      osc.connect(g).connect(filter);
      return osc;
    };
    const oscA = voice(v.waves[0], v.freq[0], v.mix[0]);
    const oscB = voice(v.waves[1], v.freq[0] * v.ratioB, v.mix[1]);
    const oscSub = voice(v.waves[2], v.freq[0] * v.ratioSub, v.mix[2]);
    filter.connect(throb).connect(gate).connect(engineGain);

    // assobio de turbina
    const whine = ctx.createOscillator();
    whine.type = v.whineWave;
    whine.frequency.value = v.whineFreq[0];
    const whineGain = ctx.createGain();
    whineGain.gain.value = v.whineGain[0];
    whine.connect(whineGain).connect(engineGain);

    // vento (ruído filtrado)
    const wind = ctx.createBufferSource();
    wind.buffer = this.noiseBuffer;
    wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 900;
    windFilter.Q.value = 0.8;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.04 * v.wind;
    wind.connect(windFilter).connect(windGain).connect(engineGain);

    const sources: AudioScheduledSourceNode[] = [oscA, oscB, oscSub, whine, lfo, wind];

    // estalo de cada batida (só nos motores em batidas)
    let click: GainNode | null = null;
    if (v.pulse) {
      const tick = ctx.createBufferSource();
      tick.buffer = this.noiseBuffer;
      tick.loop = true;
      const tickFilter = ctx.createBiquadFilter();
      tickFilter.type = 'bandpass';
      tickFilter.frequency.value = 1700;
      tickFilter.Q.value = 1.2;
      click = ctx.createGain();
      click.gain.value = 0.0001;
      tick.connect(tickFilter).connect(click).connect(engineGain);
      sources.push(tick);
    }

    for (const node of sources) node.start();
    this.nextBeat = 0;
    this.beat = 0;

    return {
      out: engineGain,
      filter,
      oscA,
      oscB,
      oscSub,
      throb,
      lfo,
      lfoDepth,
      gate,
      click,
      whine,
      whineGain,
      windFilter,
      windGain,
      sources,
    };
  }

  /** Agenda as próximas batidas do motor em batidas um pouco à frente do relógio de áudio. */
  private schedulePulses(e: EngineNodes, p: EnginePulse, rate: number, overdrive: number, now: number): void {
    if (this.nextBeat < now) this.nextBeat = now + 0.02;
    const floor = Math.min(0.85, p.floor + overdrive * p.floorOverdrive);
    const attack = 0.006;
    while (this.nextBeat < now + 0.12) {
      const at = this.nextBeat;
      // irregularidade mínima em cima do padrão: motor, não metrônomo
      const step = (p.pattern[this.beat % p.pattern.length] / rate) * (0.97 + Math.random() * 0.06);
      this.beat++;
      const decay = Math.max(0.02, Math.min(p.tail, step * p.decay) - attack);
      e.gate.gain.setValueAtTime(floor, at);
      e.gate.gain.linearRampToValueAtTime(1, at + attack);
      e.gate.gain.exponentialRampToValueAtTime(floor, at + attack + decay);
      const drop = Math.min(0.07, step * 0.5);
      for (const osc of [e.oscA, e.oscSub]) {
        osc.detune.setValueAtTime(p.kick, at);
        osc.detune.linearRampToValueAtTime(0, at + drop);
      }
      if (e.click) {
        e.click.gain.setValueAtTime(0.0001, at);
        e.click.gain.linearRampToValueAtTime(p.click, at + 0.003);
        e.click.gain.exponentialRampToValueAtTime(0.0001, at + Math.min(0.04, step * 0.8));
      }
      this.nextBeat = at + step;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.music?.setMuted(muted);
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /** Pausa/retoma todo o áudio (pause do jogo, aba em segundo plano). */
  setSuspended(suspended: boolean): void {
    if (!this.ctx) return;
    if (suspended && this.ctx.state === 'running') void this.ctx.suspend();
    else if (!suspended && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  /**
   * Atualiza o ronco do motor.
   * @param speed 0..1 (velocidade base normalizada)
   * @param overdrive 0..1 (blend do turbo)
   * @param level 0..1 volume geral do motor (0 = desligado, ~0.35 no menu)
   */
  setEngine(speed: number, overdrive: number, level: number): void {
    const ctx = this.ctx;
    const e = this.engine;
    if (!ctx || !e) return;
    // a trilha acompanha a corrida: velocidade e turbo abrem o filtro e reforçam o arpejo
    this.music?.setDrive(speed, overdrive);
    const v = ENGINE_VOICES[this.voiceId];
    const t = ctx.currentTime;
    const k = 0.07;
    const at = (c: Curve): number => c[0] + speed * c[1] + overdrive * c[2];
    const freq = at(v.freq);
    e.oscA.frequency.setTargetAtTime(freq, t, k);
    e.oscB.frequency.setTargetAtTime(freq * v.ratioB, t, k);
    e.oscSub.frequency.setTargetAtTime(freq * v.ratioSub, t, k);
    e.filter.frequency.setTargetAtTime(at(v.cutoff), t, k);
    e.lfo.frequency.setTargetAtTime(at(v.lfoRate), t, k);
    const depth = v.lfoDepth * (1 - overdrive * 0.4);
    e.lfoDepth.gain.setTargetAtTime(depth, t, k);
    e.throb.gain.setTargetAtTime(1 - depth, t, k);
    e.whine.frequency.setTargetAtTime(at(v.whineFreq), t, k);
    e.whineGain.gain.setTargetAtTime(at(v.whineGain), t, k);
    e.windFilter.frequency.setTargetAtTime(700 + speed * 2200 + overdrive * 2500, t, k);
    e.windGain.gain.setTargetAtTime((0.03 + speed * 0.09 + overdrive * 0.12) * v.wind, t, k);
    e.out.gain.setTargetAtTime(level * v.gain * (0.2 + speed * 0.14 + overdrive * 0.12), t, 0.1);
    if (v.pulse && level > 0) this.schedulePulses(e, v.pulse, at(v.pulse.rate), overdrive, t);
  }

  // -------------------------------------------------------------------------
  // Blocos de síntese
  // -------------------------------------------------------------------------

  private tone(o: ToneOptions): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus || this.muted) return;
    const t0 = ctx.currentTime + (o.delay ?? 0);
    const attack = o.attack ?? 0.005;
    const osc = ctx.createOscillator();
    osc.type = o.type;
    osc.frequency.setValueAtTime(o.from, t0);
    if (o.to !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.to), t0 + o.duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(o.gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.duration);
    osc.connect(g).connect(this.sfxBus);
    osc.start(t0);
    osc.stop(t0 + o.duration + 0.03);
  }

  private noise(o: NoiseOptions): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus || !this.noiseBuffer || this.muted) return;
    const t0 = ctx.currentTime + (o.delay ?? 0);
    const attack = o.attack ?? 0.005;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = o.filter;
    filter.Q.value = o.q ?? 1;
    filter.frequency.setValueAtTime(o.from, t0);
    if (o.to !== undefined) filter.frequency.exponentialRampToValueAtTime(Math.max(10, o.to), t0 + o.duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(o.gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.duration);
    src.connect(filter).connect(g).connect(this.sfxBus);
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + o.duration + 0.03);
  }

  // -------------------------------------------------------------------------
  // Efeitos
  // -------------------------------------------------------------------------

  /** Whoosh da troca de faixa. */
  laneChange(): void {
    this.noise({ filter: 'bandpass', from: 500, to: 2600, q: 1.6, duration: 0.17, gain: 0.3, attack: 0.03 });
    this.tone({ type: 'sine', from: 240, to: 130, duration: 0.12, gain: 0.07 });
  }

  /** Bipe agudo ascendente; sobe de tom com o combo. */
  nearMiss(combo: number): void {
    const base = 880 * Math.pow(1.06, Math.min(combo, 10));
    this.tone({ type: 'square', from: base, to: base * 1.5, duration: 0.09, gain: 0.11 });
    this.tone({ type: 'square', from: base * 1.5, to: base * 2.25, duration: 0.13, gain: 0.11, delay: 0.075 });
    this.noise({ filter: 'highpass', from: 3000, to: 7000, duration: 0.14, gain: 0.07 });
  }

  /** Anel: "ding" que sobe de tom em sequência. */
  ring(chain: number): void {
    const step = Math.min(chain, 12);
    const f = 1046 * Math.pow(2, step / 12);
    this.tone({ type: 'sine', from: f, duration: 0.22, gain: 0.16 });
    this.tone({ type: 'triangle', from: f * 2, duration: 0.14, gain: 0.07, delay: 0.012 });
  }

  shieldUp(): void {
    const notes = [523, 659, 784, 1046, 1318];
    notes.forEach((f, i) => this.tone({ type: 'triangle', from: f, duration: 0.3, gain: 0.12, delay: i * 0.055 }));
    this.noise({ filter: 'bandpass', from: 1200, to: 5200, q: 3, duration: 0.5, gain: 0.08, attack: 0.1 });
  }

  shieldBreak(): void {
    this.tone({ type: 'sawtooth', from: 900, to: 90, duration: 0.42, gain: 0.2 });
    this.noise({ filter: 'bandpass', from: 4200, to: 500, q: 2, duration: 0.45, gain: 0.3 });
    this.tone({ type: 'sine', from: 150, to: 45, duration: 0.3, gain: 0.3 });
  }

  /** Roar grave do turbo. */
  overdriveStart(): void {
    this.tone({ type: 'sawtooth', from: 50, to: 190, duration: 0.7, gain: 0.26, attack: 0.04 });
    this.tone({ type: 'square', from: 38, to: 95, duration: 0.8, gain: 0.2, attack: 0.04 });
    this.noise({ filter: 'lowpass', from: 220, to: 3400, q: 1.4, duration: 0.85, gain: 0.34, attack: 0.06 });
    this.tone({ type: 'sine', from: 620, to: 1900, duration: 0.5, gain: 0.05, delay: 0.05 });
  }

  overdriveEnd(): void {
    this.tone({ type: 'sawtooth', from: 210, to: 60, duration: 0.5, gain: 0.14 });
    this.noise({ filter: 'lowpass', from: 2600, to: 240, duration: 0.5, gain: 0.16 });
  }

  /** Turbo pronto para uso. */
  overdriveReady(): void {
    this.tone({ type: 'triangle', from: 660, duration: 0.1, gain: 0.09 });
    this.tone({ type: 'triangle', from: 990, duration: 0.16, gain: 0.09, delay: 0.09 });
  }

  /** Obstáculo destruído durante o turbo. */
  smash(): void {
    this.noise({ filter: 'lowpass', from: 2400, to: 180, duration: 0.3, gain: 0.42 });
    this.tone({ type: 'sine', from: 170, to: 50, duration: 0.24, gain: 0.34 });
  }

  /** Colisão/explosão: ruído branco filtrado + impacto grave. */
  crash(): void {
    this.noise({ filter: 'lowpass', from: 5200, to: 90, q: 0.7, duration: 1.5, gain: 0.85 });
    this.noise({ filter: 'bandpass', from: 1800, to: 240, q: 1.2, duration: 0.7, gain: 0.4, delay: 0.03 });
    this.tone({ type: 'sine', from: 130, to: 26, duration: 1.0, gain: 0.7 });
    this.tone({ type: 'sawtooth', from: 320, to: 40, duration: 0.5, gain: 0.22 });
  }

  /** Pulo: impulso curto ascendente. */
  jump(): void {
    this.tone({ type: 'triangle', from: 210, to: 520, duration: 0.16, gain: 0.13 });
    this.noise({ filter: 'bandpass', from: 700, to: 2400, q: 1.2, duration: 0.2, gain: 0.2, attack: 0.02 });
  }

  /** Pouso: baque grave proporcional à queda (0..1). */
  land(strength: number): void {
    this.tone({ type: 'sine', from: 120, to: 48, duration: 0.16, gain: 0.16 + strength * 0.2 });
    this.noise({ filter: 'lowpass', from: 900, to: 160, duration: 0.14, gain: 0.1 + strength * 0.16 });
  }

  uiClick(): void {
    this.tone({ type: 'triangle', from: 720, to: 1080, duration: 0.08, gain: 0.1 });
  }

  /** Arrancada no início da corrida. */
  launch(): void {
    this.noise({ filter: 'bandpass', from: 300, to: 2400, q: 1.2, duration: 0.6, gain: 0.26, attack: 0.08 });
    this.tone({ type: 'sawtooth', from: 70, to: 150, duration: 0.5, gain: 0.14, attack: 0.05 });
  }
}
