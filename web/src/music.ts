/**
 * Trilha sonora procedural "16-bit lo-fi" (zero arquivos): dois temas em Ré menor, com os mesmos timbres
 * (pulsos 12,5/25/50%, triângulo e ruído) e acordes com 7ª/9ª.
 *  - menu: boom-bap lento com swing, bateria abafada, piano de pulso, melodia curta, wobble de fita e chiado.
 *  - corrida: mesma harmonia mais rápida, baixo pulsante, hi-hat constante, arpejo e melodia com mais energia.
 *
 * As notas são agendadas por um sequenciador look-ahead no relógio do AudioContext (o timer só decide
 * quando agendar), então o ritmo não depende do frame rate. Cada tema toca num "deck" com ganho próprio
 * para o crossfade. O `SoundEngine` é dono do player e liga a saída no master: mudo e volume valem aqui.
 */
import { CONFIG } from './config';

/** `crash` = a fita da corrida para (tom despenca); `gameover` = tema do menu abafado. */
export type MusicMode = 'off' | 'menu' | 'run' | 'crash' | 'gameover';

type Wave = OscillatorType | PeriodicWave;

interface Chord {
  /** Nota MIDI do baixo. */
  root: number;
  /** Vozes do acorde (MIDI), já em posição de mão direita. */
  notes: readonly number[];
}

/** Melodia: [compasso, passo (0..15), nota MIDI, duração em passos]. */
type Phrase = readonly (readonly [number, number, number, number])[];

interface Song {
  bpm: number;
  swing: number;
  wow: number;
  chords: readonly Chord[];
  /** Melodia indexada pelo passo absoluto dentro do loop. */
  lead: Map<number, readonly [number, number]>;
  play: (d: Deck, bar: number, i: number, loop: number, t: number, sd: number) => void;
  /** Vinheta tocada antes do passo 0 quando o tema (re)começa, com `introSteps` passos. */
  intro?: (d: Deck, i: number, t: number, sd: number) => void;
  introSteps?: number;
}

interface Deck {
  song: Song;
  /** Entrada das vozes → filtro → fade (crossfade) → bus. */
  input: GainNode;
  send: GainNode;
  filter: BiquadFilterNode;
  fade: GainNode;
  /** Deve tocar (alvo do fade > 0). */
  on: boolean;
  /** O sequenciador ainda agenda notas (fica true durante o fade-out). */
  playing: boolean;
  stopAt: number;
  /** Fita parada: o filtro fica com a rampa da parada até o deck voltar. */
  stopped: boolean;
  step: number;
  next: number;
  cutoff: number;
  voices: { osc: OscillatorNode; end: number }[];
}

interface VoiceOptions {
  t: number;
  note: number;
  dur: number;
  gain: number;
  wave: Wave;
  attack?: number;
  decay?: number;
  sustain?: number;
  release?: number;
  cutoff?: number;
  cutoffEnd?: number;
  send?: number;
  vibrato?: number;
}

const chord = (root: number, ...notes: number[]): Chord => ({ root, notes });
const GM9 = chord(43, 58, 62, 65, 69);
const C9 = chord(48, 58, 62, 64, 67);
const FMAJ9 = chord(41, 57, 60, 64, 67);
const DM9 = chord(38, 53, 57, 60, 64);
const BBMAJ9 = chord(46, 57, 60, 62, 65);
const A7B9 = chord(45, 55, 58, 61, 64);

// corrida: Ré frígio (o Mi bemol do bII dá a tensão) e dominante com 9ª menor puxando de volta
const DM7 = chord(38, 57, 60, 62, 65);
const EBMAJ7 = chord(39, 58, 62, 63, 67);
const BBMAJ7 = chord(46, 58, 62, 65, 69);
const C7 = chord(48, 58, 60, 64, 67);

const MENU_CHORDS = [GM9, C9, FMAJ9, DM9, BBMAJ9, A7B9, DM9, DM9] as const;
/** Seção A (riff sobre pedal frígio) + seção B (melodia longa); o último compasso de cada uma tem riser. */
const RUN_CHORDS = [
  DM7, EBMAJ7, DM7, EBMAJ7, BBMAJ7, C7, A7B9, A7B9,
  GM9, EBMAJ7, BBMAJ7, A7B9, GM9, EBMAJ7, C7, A7B9,
] as const;
/** Oitavas do baixo em semicolcheias. */
const RUN_BASS = [0, 0, 12, 0, 0, 12, 0, 0, 0, 0, 12, 0, 0, 12, 0, 12] as const;
/** Stabs sincopados (3+3+4+2+4). */
const RUN_STABS = new Set([0, 3, 6, 10, 12]);
/** Vinheta da largada: meio compasso antes do tema. */
const STINGER_STEPS = 8;
const STINGER_NOTES = [62, 65, 69, 74, 77, 81] as const;

/** Frase curta e preguiçosa, com respiro no último compasso. */
const MENU_LEAD: Phrase = [
  [0, 6, 74, 2], [0, 8, 72, 2], [0, 10, 69, 5],
  [1, 2, 67, 2], [1, 4, 69, 2], [1, 6, 70, 7],
  [2, 8, 72, 2], [2, 10, 69, 2], [2, 12, 67, 4],
  [3, 0, 69, 9], [3, 12, 64, 2], [3, 14, 65, 2],
  [4, 6, 74, 2], [4, 8, 72, 2], [4, 10, 69, 2], [4, 12, 72, 4],
  [5, 0, 73, 4], [5, 6, 70, 2], [5, 8, 69, 6],
  [6, 4, 76, 2], [6, 6, 74, 2], [6, 8, 69, 8],
];

/** Seção A: riff curto e martelado (Ré–Mi♭); seção B: melodia longa que sobe até o Ré 6. */
const RUN_LEAD: Phrase = [
  [0, 0, 74, 1], [0, 2, 74, 1], [0, 3, 77, 1], [0, 6, 74, 1], [0, 8, 75, 2], [0, 10, 74, 1], [0, 12, 72, 2], [0, 14, 69, 2],
  [1, 0, 75, 1], [1, 2, 75, 1], [1, 3, 79, 1], [1, 6, 75, 1], [1, 8, 77, 2], [1, 10, 75, 1], [1, 12, 74, 2], [1, 14, 70, 2],
  [2, 0, 74, 1], [2, 2, 74, 1], [2, 3, 77, 1], [2, 6, 74, 1], [2, 8, 75, 2], [2, 10, 74, 1], [2, 12, 72, 2], [2, 14, 69, 2],
  [3, 0, 75, 1], [3, 2, 75, 1], [3, 3, 79, 1], [3, 6, 75, 1], [3, 8, 77, 2], [3, 10, 79, 1], [3, 12, 82, 2], [3, 14, 81, 2],
  [4, 0, 77, 2], [4, 2, 74, 2], [4, 4, 70, 2], [4, 6, 74, 2], [4, 8, 77, 4], [4, 12, 81, 4],
  [5, 0, 79, 2], [5, 2, 76, 2], [5, 4, 72, 2], [5, 6, 76, 2], [5, 8, 79, 4], [5, 12, 82, 4],
  [6, 0, 81, 6], [6, 6, 79, 2], [6, 8, 77, 2], [6, 10, 76, 2], [6, 12, 73, 4],
  [8, 0, 74, 3], [8, 3, 77, 3], [8, 6, 81, 2], [8, 8, 79, 4], [8, 12, 77, 2], [8, 14, 79, 2],
  [9, 0, 82, 6], [9, 6, 79, 2], [9, 8, 75, 4], [9, 12, 74, 2], [9, 14, 75, 2],
  [10, 0, 77, 3], [10, 3, 74, 3], [10, 6, 70, 2], [10, 8, 74, 2], [10, 10, 77, 2], [10, 12, 81, 4],
  [11, 0, 79, 4], [11, 4, 76, 4], [11, 8, 73, 4], [11, 12, 76, 4],
  [12, 0, 74, 2], [12, 2, 77, 2], [12, 4, 81, 2], [12, 6, 86, 6], [12, 12, 84, 2], [12, 14, 82, 2],
  [13, 0, 82, 4], [13, 4, 79, 4], [13, 8, 75, 2], [13, 10, 79, 2], [13, 12, 82, 4],
  [14, 0, 84, 3], [14, 3, 82, 3], [14, 6, 79, 2], [14, 8, 76, 4], [14, 12, 79, 4],
  [15, 0, 81, 8], [15, 8, 85, 8],
];

const hz = (note: number): number => 440 * Math.pow(2, (note - 69) / 12);

function indexPhrase(p: Phrase): Map<number, readonly [number, number]> {
  const map = new Map<number, readonly [number, number]>();
  for (const [bar, step, note, len] of p) map.set(bar * 16 + step, [note, len]);
  return map;
}

/** Onda de pulso com `duty` (0..1) por série de Fourier; poucos harmônicos = timbre mais macio. */
function pulseWave(ctx: AudioContext, duty: number, harmonics = 28): PeriodicWave {
  const real = new Float32Array(harmonics + 1);
  const imag = new Float32Array(harmonics + 1);
  for (let n = 1; n <= harmonics; n++) {
    real[n] = (2 / (n * Math.PI)) * Math.sin(2 * Math.PI * n * duty);
    imag[n] = (2 / (n * Math.PI)) * (1 - Math.cos(2 * Math.PI * n * duty));
  }
  return ctx.createPeriodicWave(real, imag);
}

/** Congela o valor atual de um parâmetro em `t` (com fallback para navegadores sem cancelAndHold). */
function hold(p: AudioParam, t: number): void {
  if (typeof p.cancelAndHoldAtTime === 'function') p.cancelAndHoldAtTime(t);
  else {
    const v = p.value;
    p.cancelScheduledValues(t);
    p.setValueAtTime(v, t);
  }
}

export class MusicPlayer {
  private readonly ctx: AudioContext;
  private readonly noise: AudioBuffer;
  private readonly menu: Deck;
  private readonly run: Deck;
  private readonly p12: PeriodicWave;
  private readonly p25: PeriodicWave;
  private readonly p50: PeriodicWave;
  private mode: MusicMode = 'off';
  private speed = 0;
  private overdrive = 0;
  private muted = false;

  constructor(ctx: AudioContext, out: AudioNode, noise: AudioBuffer) {
    const m = CONFIG.music;
    this.ctx = ctx;
    this.noise = noise;
    this.p12 = pulseWave(ctx, 0.125);
    this.p25 = pulseWave(ctx, 0.25);
    this.p50 = pulseWave(ctx, 0.5, 18);

    // cadeia comum: saturação suave (tanh, ganho 1 em sinal baixo) → corta o brilho digital → bus
    const input = ctx.createGain();
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.tanh(m.saturation * x) / m.saturation;
    }
    shaper.curve = curve;
    shaper.oversample = '2x';
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 7000;
    tone.Q.value = 0.5;
    const bus = ctx.createGain();
    bus.gain.value = m.volume;
    input.connect(shaper).connect(tone).connect(bus).connect(out);

    this.menu = this.makeDeck(input, {
      bpm: m.menuBpm,
      swing: m.menuSwing,
      wow: m.menuWow,
      chords: MENU_CHORDS,
      lead: indexPhrase(MENU_LEAD),
      play: (d, bar, i, loop, t, sd) => this.menuStep(d, bar, i, loop, t, sd),
    });
    this.run = this.makeDeck(input, {
      bpm: m.runBpm,
      swing: m.runSwing,
      wow: m.runWow,
      chords: RUN_CHORDS,
      lead: indexPhrase(RUN_LEAD),
      play: (d, bar, i, loop, t, sd) => this.runStep(d, bar, i, loop, t, sd),
      intro: (d, i, t, sd) => this.stinger(d, i, t, sd),
      introSteps: STINGER_STEPS,
    });

    // chiado de fita contínuo, só no deck do menu (some junto com ele)
    const hiss = ctx.createBufferSource();
    hiss.buffer = noise;
    hiss.loop = true;
    const hissFilter = ctx.createBiquadFilter();
    hissFilter.type = 'bandpass';
    hissFilter.frequency.value = 4200;
    hissFilter.Q.value = 0.6;
    const hissGain = ctx.createGain();
    hissGain.gain.value = m.hiss;
    hiss.connect(hissFilter).connect(hissGain).connect(this.menu.filter);
    hiss.start();

    window.setInterval(() => this.tick(), m.tickMs);
  }

  private makeDeck(out: AudioNode, song: Song): Deck {
    const ctx = this.ctx;
    const input = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 0.8;
    filter.frequency.value = 2000;
    const fade = ctx.createGain();
    fade.gain.value = 0;
    input.connect(filter).connect(fade).connect(out);

    // eco em colcheia pontuada, escurecendo a cada repetição
    const send = ctx.createGain();
    const delay = ctx.createDelay(2);
    delay.delayTime.value = (60 / song.bpm / 4) * 3;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.34;
    const dark = ctx.createBiquadFilter();
    dark.type = 'lowpass';
    dark.frequency.value = 1900;
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    send.connect(delay).connect(dark).connect(feedback).connect(delay);
    dark.connect(wet).connect(filter);

    return { song, input, send, filter, fade, on: false, playing: false, stopAt: 0, stopped: false, step: 0, next: 0, cutoff: 0, voices: [] };
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  /** Velocidade (0..1) e turbo (0..1) da corrida: abrem o filtro e reforçam arpejo e pratos. */
  setDrive(speed: number, overdrive: number): void {
    this.speed = speed;
    this.overdrive = overdrive;
  }

  setMode(mode: MusicMode): void {
    if (mode === this.mode) return;
    const prev = this.mode;
    this.mode = mode;
    const x = CONFIG.music.crossfade;
    switch (mode) {
      case 'menu':
        this.fadeIn(this.menu, 1, x);
        this.fadeOut(this.run, x);
        break;
      case 'gameover':
        this.fadeIn(this.menu, CONFIG.music.gameoverGain, x);
        this.fadeOut(this.run, x);
        break;
      case 'run':
        // largada: a vinheta entra já em volume cheio e emenda no tema; o tema anterior sai por baixo dela
        this.fadeIn(this.run, 1, 0.06, true);
        this.fadeOut(this.menu, prev === 'off' ? 0.1 : CONFIG.music.startFade);
        break;
      case 'crash':
        this.tapeStop(this.run);
        this.fadeOut(this.menu, 0.3);
        break;
      case 'off':
        this.fadeOut(this.menu, x);
        this.fadeOut(this.run, x);
        break;
    }
    this.applyTone(true);
  }

  // -------------------------------------------------------------------------
  // Decks e sequenciador
  // -------------------------------------------------------------------------

  private fadeIn(d: Deck, level: number, time: number, restart = false): void {
    const t = this.ctx.currentTime;
    if (!d.playing || restart) {
      d.playing = true;
      d.step = restart ? -(d.song.introSteps ?? 0) : 0;
      d.next = t + 0.08;
      d.cutoff = 0;
    }
    d.on = true;
    d.stopped = false;
    hold(d.fade.gain, t);
    d.fade.gain.setTargetAtTime(level, t, Math.max(0.02, time / 3));
  }

  private fadeOut(d: Deck, time: number): void {
    if (!d.on && !d.playing) return;
    const t = this.ctx.currentTime;
    d.on = false;
    d.stopAt = t + time * 1.6;
    hold(d.fade.gain, t);
    d.fade.gain.setTargetAtTime(0, t, Math.max(0.02, time / 3));
  }

  /** Para a fita: o tom de tudo que está soando despenca, o filtro fecha e o deck para de agendar. */
  private tapeStop(d: Deck): void {
    if (!d.playing) return;
    const t = this.ctx.currentTime;
    const T = CONFIG.music.tapeStopSeconds;
    d.on = false;
    d.playing = false;
    d.stopped = true;
    for (const v of d.voices) {
      if (v.end < t) continue;
      hold(v.osc.detune, t);
      v.osc.detune.linearRampToValueAtTime(-2400, t + T);
    }
    d.voices = [];
    hold(d.filter.frequency, t);
    d.filter.frequency.exponentialRampToValueAtTime(160, t + T);
    hold(d.fade.gain, t);
    d.fade.gain.linearRampToValueAtTime(0, t + T * 1.2);
  }

  /** Alvo do passa-baixa de cada deck (muda com o modo e, na corrida, com velocidade e turbo). */
  private applyTone(force = false): void {
    const m = CONFIG.music;
    const t = this.ctx.currentTime;
    const targets: [Deck, number][] = [
      [this.menu, this.mode === 'gameover' ? m.gameoverCutoff : m.menuCutoff],
      [this.run, m.runCutoff + this.speed * m.runCutoffSpeed + this.overdrive * m.runCutoffOverdrive],
    ];
    for (const [d, target] of targets) {
      if (d.stopped || (!force && Math.abs(target - d.cutoff) < 40)) continue;
      const tau = d.cutoff === 0 ? 0.01 : 0.35;
      d.cutoff = target;
      hold(d.filter.frequency, t);
      d.filter.frequency.setTargetAtTime(target, t, tau);
    }
  }

  private tick(): void {
    const ctx = this.ctx;
    if (ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const ahead = now + CONFIG.music.lookahead;
    for (const d of [this.menu, this.run]) {
      if (!d.playing) continue;
      if (!d.on && now > d.stopAt) {
        d.playing = false;
        continue;
      }
      // timer atrasou (aba em segundo plano): retoma do agora em vez de despejar uma rajada de notas
      if (d.next < now - 0.05) d.next = now + 0.02;
      const sd = 60 / d.song.bpm / 4;
      const bars = d.song.chords.length;
      while (d.next < ahead) {
        const s = d.step;
        if (s < 0) {
          const n = d.song.introSteps ?? 0;
          if (!this.muted && d.song.intro) d.song.intro(d, s + n, d.next, sd);
        } else {
          const i = s % 16;
          const swing = i % 2 === 1 ? d.song.swing * sd : 0;
          if (!this.muted) d.song.play(d, Math.floor(s / 16) % bars, i, Math.floor(s / (16 * bars)), d.next + swing, sd);
        }
        d.step++;
        d.next += sd;
      }
      if (d.voices.length > 48) d.voices = d.voices.filter((v) => v.end > now);
    }
    this.applyTone();
  }

  // -------------------------------------------------------------------------
  // Arranjos
  // -------------------------------------------------------------------------

  private menuStep(d: Deck, bar: number, i: number, loop: number, t: number, sd: number): void {
    const ch = d.song.chords[bar];
    const human = (Math.random() - 0.5) * 0.012;
    t += human;

    // boom-bap abafado: bumbo no 1 e no "e" do 3, caixa no 2 e no 4
    if (i === 0 || i === 10 || (i === 7 && bar % 2 === 1) || (i === 3 && bar % 4 === 2)) this.kick(d, t, i === 0 ? 0.85 : 0.65, 130);
    if (i === 4 || i === 12) this.snare(d, t, 0.38, 1450);
    if (i % 2 === 0) this.hat(d, t, i % 4 === 2 ? 0.075 : 0.05, 0.035, 5600);
    else this.hat(d, t, 0.022, 0.02, 6000);
    if (i === 14 && bar % 2 === 1) this.hat(d, t, 0.06, 0.22, 5600);

    // baixo com mais síncope (antecipa o próximo compasso)
    const nextRoot = d.song.chords[(bar + 1) % d.song.chords.length].root;
    if (i === 0) this.voice(d, { t, note: ch.root, dur: sd * 5, gain: 0.4, wave: 'triangle', attack: 0.01, decay: 0.4, sustain: 0.7, release: 0.1 });
    if (i === 6) this.voice(d, { t, note: ch.root + 12, dur: sd * 1.5, gain: 0.26, wave: 'triangle', release: 0.06 });
    if (i === 10) this.voice(d, { t, note: ch.root, dur: sd * 3, gain: 0.32, wave: 'triangle', release: 0.08 });
    if (i === 15) this.voice(d, { t, note: nextRoot, dur: sd * 1.2, gain: 0.3, wave: 'triangle', release: 0.05 });

    // piano de pulso, com "strum" e um empurrão no fim do compasso
    if (i === 0) this.strum(d, t, ch, sd * 9, 0.06, 0.014);
    if (i === 11) this.strum(d, t, ch, sd * 4, 0.045, 0.01);

    // arpejo discreto em colcheias na segunda metade do loop, para dar movimento
    if (bar >= 4 && i % 2 === 0) {
      const n = ch.notes[(i / 2) % ch.notes.length] + 12;
      this.voice(d, { t, note: n, dur: sd * 1.2, gain: 0.022, wave: this.p12, release: 0.08, cutoff: 2400, send: 0.45 });
    }

    // melodia: três loops sim, um de respiro
    if (loop % 4 !== 3) {
      const n = d.song.lead.get(bar * 16 + i);
      if (n) {
        this.voice(d, {
          t, note: n[0], dur: n[1] * sd, gain: 0.075, wave: this.p25, attack: 0.02, decay: 0.4, sustain: 0.6,
          release: 0.2, cutoff: 2600, cutoffEnd: 1400, send: 0.5, vibrato: 14,
        });
      }
    }

    // estalos de vinil
    if (Math.random() < 0.1) this.hit(d, t + Math.random() * sd, 'highpass', 2400, 0.7, 0.02 + Math.random() * 0.04, 0.004);
  }

  private runStep(d: Deck, bar: number, i: number, _loop: number, t: number, sd: number): void {
    const ch = d.song.chords[bar];
    const drive = this.speed;
    const od = this.overdrive;
    const sectionB = bar >= 8;
    /** Último compasso de cada seção: riser e rufo de caixa no lugar do bumbo. */
    const turn = bar % 8 === 7;

    // prato no começo de cada seção
    if (i === 0 && bar % 8 === 0) this.hit(d, t, 'highpass', 4200, 0.7, 0.1, 1);
    if (turn && i === 0) this.riser(d, t, sd * 16);

    // bateria: bumbo quebrado, caixa forte no 2 e no 4, fantasmas, rufo crescendo na virada
    const kick = i === 0 || i === 7 || i === 10 || (sectionB && i === 2) || (bar % 2 === 1 && i === 14);
    if (kick && !(turn && i >= 8)) this.kick(d, t, i === 0 ? 0.95 : 0.75, 170);
    if (i === 4 || i === 12) this.snare(d, t, 0.55, 1900);
    else if (turn && i >= 8) this.snare(d, t, 0.14 + (i - 8) * 0.05, 1900);
    else if (i === 15 || (sectionB && i === 9)) this.snare(d, t, 0.12, 1900);

    // hi-hat constante em semicolcheias; abre no contratempo na seção B e no turbo
    this.hat(d, t, i % 4 === 2 ? 0.085 : i % 2 === 0 ? 0.06 : 0.035, 0.028, 7500);
    if ((sectionB || od > 0.4) && i % 4 === 2) this.hat(d, t, 0.045 + 0.04 * od, 0.12, 6500);

    // baixo em semicolcheias, pulando oitava, com acento nas colcheias
    const note = ch.root + RUN_BASS[i];
    const accent = i % 2 === 0 ? 1 : 0.7;
    this.voice(d, { t, note, dur: sd * 0.75, gain: 0.3 * accent, wave: 'triangle', attack: 0.003, decay: 0.08, sustain: 0.5, release: 0.03 });
    this.voice(d, { t, note, dur: sd * 0.6, gain: 0.08 * accent, wave: this.p25, release: 0.03, cutoff: 1300 + 900 * drive, cutoffEnd: 300 });

    // stabs curtos e sincopados
    if (RUN_STABS.has(i) && !(turn && i >= 8)) this.strum(d, t, ch, sd * 0.8, 0.042, 0, 3400 + 1500 * od, 0.06);

    // arpejo urgente em semicolcheias (vai e volta em duas oitavas), uma oitava acima na seção B
    const base = sectionB ? 12 : 0;
    const seq = [...ch.notes.map((n) => n + base), ...ch.notes.map((n) => n + base + 12)];
    const k = i < 8 ? i : 15 - i;
    this.voice(d, {
      t, note: seq[k], dur: sd * 0.6, gain: 0.03 * (0.8 + 0.5 * drive + 0.4 * od) * (sectionB ? 0.85 : 1), wave: this.p12,
      release: 0.03, cutoff: 2800 + 2200 * drive, send: 0.25,
    });

    // melodia: riff martelado na seção A, linha longa com vibrato na seção B
    const n = d.song.lead.get(bar * 16 + i);
    if (n) {
      if (sectionB) {
        this.voice(d, {
          t, note: n[0], dur: n[1] * sd * 0.92, gain: 0.07, wave: this.p50, attack: 0.006, decay: 0.2, sustain: 0.8,
          release: 0.06, cutoff: 4200, send: 0.3, vibrato: 20,
        });
      } else {
        this.voice(d, {
          t, note: n[0], dur: n[1] * sd * 0.7, gain: 0.075, wave: this.p25, attack: 0.003, decay: 0.1, sustain: 0.6,
          release: 0.04, cutoff: 3800, send: 0.25,
        });
      }
    }
  }

  /** Vinheta da largada: escala subindo com rufo crescente e um stab, emendando no prato do tema. */
  private stinger(d: Deck, i: number, t: number, sd: number): void {
    if (i === 0) this.riser(d, t, sd * STINGER_STEPS);
    if (i < STINGER_NOTES.length) {
      const note = STINGER_NOTES[i];
      this.voice(d, { t, note, dur: sd * 0.9, gain: 0.085, wave: this.p50, release: 0.04, cutoff: 4200, send: 0.25 });
      this.voice(d, { t, note: note - 12, dur: sd * 0.9, gain: 0.06, wave: this.p25, release: 0.04, cutoff: 2600 });
      this.snare(d, t, 0.16 + i * 0.07, 1900);
    } else if (i === STINGER_NOTES.length) {
      this.kick(d, t, 1, 170);
      this.strum(d, t, DM7, sd * 1.5, 0.06, 0, 4200, 0.08);
      this.voice(d, { t, note: 86, dur: sd * 1.5, gain: 0.08, wave: this.p50, release: 0.06, cutoff: 4500, send: 0.4, vibrato: 25 });
    }
  }

  /** Subida de tensão: ruído com filtro varrendo para cima e um tom subindo, cortados no tempo seguinte. */
  private riser(d: Deck, t: number, len: number): void {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.4;
    f.frequency.setValueAtTime(350, t);
    f.frequency.exponentialRampToValueAtTime(7000, t + len);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.02);
    src.connect(f).connect(g).connect(d.input);
    src.start(t, Math.random() * 0.4);
    src.stop(t + len + 0.04);

    const osc = ctx.createOscillator();
    osc.setPeriodicWave(this.p12);
    osc.frequency.setValueAtTime(hz(50), t);
    osc.frequency.exponentialRampToValueAtTime(hz(86), t + len);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0, t);
    og.gain.linearRampToValueAtTime(0.035, t + len);
    og.gain.linearRampToValueAtTime(0, t + len + 0.02);
    osc.connect(og).connect(d.input);
    osc.start(t);
    osc.stop(t + len + 0.04);
  }

  // -------------------------------------------------------------------------
  // Instrumentos
  // -------------------------------------------------------------------------

  /** Wow de fita: desvio lento de afinação (cents) em função do tempo. */
  private wow(t: number, depth: number): number {
    return (depth * (Math.sin(2 * Math.PI * 0.37 * t) + 0.5 * Math.sin(2 * Math.PI * 0.11 * t + 1.3))) / 1.5;
  }

  private voice(d: Deck, o: VoiceOptions): void {
    const ctx = this.ctx;
    const attack = o.attack ?? 0.005;
    const release = o.release ?? 0.08;
    const dur = Math.max(o.dur, attack + 0.01);
    const end = o.t + dur + release;

    const osc = ctx.createOscillator();
    if (o.wave instanceof PeriodicWave) osc.setPeriodicWave(o.wave);
    else osc.type = o.wave;
    osc.frequency.value = hz(o.note);
    osc.detune.setValueAtTime(this.wow(o.t, d.song.wow), o.t);
    osc.detune.linearRampToValueAtTime(this.wow(end, d.song.wow), end);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0, o.t);
    g.gain.linearRampToValueAtTime(o.gain, o.t + attack);
    g.gain.setTargetAtTime(o.gain * (o.sustain ?? 0.7), o.t + attack, o.decay ?? 0.2);
    g.gain.setTargetAtTime(0, o.t + dur, release / 5);

    let head: AudioNode = osc;
    if (o.cutoff) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.Q.value = 0.7;
      f.frequency.setValueAtTime(o.cutoff, o.t);
      if (o.cutoffEnd) f.frequency.exponentialRampToValueAtTime(o.cutoffEnd, o.t + dur);
      head = osc.connect(f);
    }
    head.connect(g).connect(d.input);
    if (o.send) {
      const s = ctx.createGain();
      s.gain.value = o.send;
      g.connect(s).connect(d.send);
    }
    if (o.vibrato) {
      // vibrato atrasado, como nos chips de 16 bits
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 5.5;
      const depth = ctx.createGain();
      depth.gain.setValueAtTime(0, o.t);
      depth.gain.linearRampToValueAtTime(o.vibrato, o.t + Math.min(0.25, dur));
      lfo.connect(depth).connect(osc.detune);
      lfo.start(o.t);
      lfo.stop(end + 0.02);
    }
    osc.start(o.t);
    osc.stop(end + 0.02);
    d.voices.push({ osc, end });
  }

  private strum(d: Deck, t: number, ch: Chord, dur: number, gain: number, spread: number, cutoff = 1800, release = 0.25): void {
    ch.notes.forEach((note, k) => {
      this.voice(d, {
        t: t + k * spread, note, dur, gain, wave: this.p25, attack: Math.min(0.012, release / 4), decay: 0.35, sustain: 0.55,
        release, cutoff, cutoffEnd: cutoff * 0.4,
      });
    });
  }

  private kick(d: Deck, t: number, gain: number, from: number): void {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.11);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    osc.connect(g).connect(d.input);
    osc.start(t);
    osc.stop(t + 0.32);
  }

  private snare(d: Deck, t: number, gain: number, freq: number): void {
    this.hit(d, t, 'bandpass', freq, 0.8, gain, 0.16);
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(210, t);
    osc.frequency.exponentialRampToValueAtTime(150, t + 0.07);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain * 0.6, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(g).connect(d.input);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  private hat(d: Deck, t: number, gain: number, decay: number, freq: number): void {
    this.hit(d, t, 'highpass', freq, 0.7, gain, decay);
  }

  /** Golpe de ruído filtrado (caixa, pratos, estalos). */
  private hit(d: Deck, t: number, type: BiquadFilterType, freq: number, q: number, gain: number, decay: number): void {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + decay);
    src.connect(f).connect(g).connect(d.input);
    src.start(t, Math.random() * 1.5);
    src.stop(t + decay + 0.02);
  }
}
