/**
 * SoundEngine: todo o áudio é sintetizado em tempo real com a Web Audio API (zero arquivos).
 * O AudioContext só é criado em `init()`, que deve ser chamado dentro de um gesto do usuário.
 */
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

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // motor contínuo
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private oscA: OscillatorNode | null = null;
  private oscB: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private whine: OscillatorNode | null = null;
  private whineGain: GainNode | null = null;
  private lfo: OscillatorNode | null = null;
  private lfoDepth: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  private muted: boolean;
  private readonly volume = 0.8;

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

    this.buildEngine(ctx, master);
    if (ctx.state === 'suspended') void ctx.resume();
  }

  private buildEngine(ctx: AudioContext, out: AudioNode): void {
    const engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineGain.connect(out);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    filter.Q.value = 5;

    // "pulsação" característica do motor: tremolo via LFO
    const throb = ctx.createGain();
    throb.gain.value = 0.78;
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 11;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.22;
    lfo.connect(lfoDepth).connect(throb.gain);

    const mix = (osc: OscillatorNode, gain: number): void => {
      const g = ctx.createGain();
      g.gain.value = gain;
      osc.connect(g).connect(filter);
    };
    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.value = 58;
    const oscB = ctx.createOscillator();
    oscB.type = 'sawtooth';
    oscB.frequency.value = 58.6;
    oscB.detune.value = 9;
    const oscSub = ctx.createOscillator();
    oscSub.type = 'square';
    oscSub.frequency.value = 29;
    mix(oscA, 0.34);
    mix(oscB, 0.3);
    mix(oscSub, 0.22);
    filter.connect(throb).connect(engineGain);

    // assobio de turbina
    const whine = ctx.createOscillator();
    whine.type = 'triangle';
    whine.frequency.value = 520;
    const whineGain = ctx.createGain();
    whineGain.gain.value = 0.012;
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
    windGain.gain.value = 0.04;
    wind.connect(windFilter).connect(windGain).connect(engineGain);

    for (const node of [oscA, oscB, oscSub, whine, lfo, wind]) node.start();

    this.engineGain = engineGain;
    this.engineFilter = filter;
    this.oscA = oscA;
    this.oscB = oscB;
    this.oscSub = oscSub;
    this.whine = whine;
    this.whineGain = whineGain;
    this.lfo = lfo;
    this.lfoDepth = lfoDepth;
    this.windFilter = windFilter;
    this.windGain = windGain;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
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
    if (!ctx || !this.engineGain) return;
    const t = ctx.currentTime;
    const k = 0.07;
    const freq = 50 + speed * 62 + overdrive * 48;
    this.oscA!.frequency.setTargetAtTime(freq, t, k);
    this.oscB!.frequency.setTargetAtTime(freq * 1.006, t, k);
    this.oscSub!.frequency.setTargetAtTime(freq * 0.5, t, k);
    this.engineFilter!.frequency.setTargetAtTime(360 + speed * 1500 + overdrive * 2600, t, k);
    this.lfo!.frequency.setTargetAtTime(9 + speed * 13 + overdrive * 16, t, k);
    this.lfoDepth!.gain.setTargetAtTime(0.24 - overdrive * 0.1, t, k);
    this.whine!.frequency.setTargetAtTime(480 + speed * 900 + overdrive * 950, t, k);
    this.whineGain!.gain.setTargetAtTime(0.01 + speed * 0.016 + overdrive * 0.03, t, k);
    this.windFilter!.frequency.setTargetAtTime(700 + speed * 2200 + overdrive * 2500, t, k);
    this.windGain!.gain.setTargetAtTime(0.03 + speed * 0.09 + overdrive * 0.12, t, k);
    this.engineGain.gain.setTargetAtTime(level * (0.2 + speed * 0.14 + overdrive * 0.12), t, 0.1);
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
