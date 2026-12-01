import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { CONFIG, baseSpeedAt, clamp, damp, laneToX, toKmh } from './config';
import { ParticleSystem, type Fx } from './particles';
import { Podracer } from './podracer';
import type { PodVariant } from './pods';
import type { BiomeId } from './biomes';
import { controls } from './controls';
import { t } from './i18n';
import { World, platformHeightAt, type Obstacle } from './world';
import { GamepadInput } from './gamepad';
import type { SoundEngine } from './audio';

export type GameState = 'MENU' | 'PLAYING' | 'PAUSED' | 'GAMEOVER';
export type PopupKind = 'near' | 'ring' | 'smash' | 'shield' | 'overdrive' | 'combo' | 'zone';
export type FlashKind = 'crash' | 'shield' | 'overdrive' | 'near';

export interface HudData {
  score: number;
  multiplier: number;
  /** 0..1 tempo restante do combo. */
  comboFrac: number;
  kmh: number;
  /** 0..1 carga do turbo. */
  overdrive: number;
  overdriveActive: boolean;
  overdriveReady: boolean;
  shield: boolean;
}

export interface GameResult {
  score: number;
  maxKmh: number;
  distance: number;
  seconds: number;
  nearMisses: number;
  /** Obstáculos baixos pulados. */
  hops: number;
  rings: number;
  smashes: number;
  bestMultiplier: number;
}

export interface GameCallbacks {
  onStateChange(state: GameState, previous: GameState): void;
  onHud(hud: HudData): void;
  onPopup(text: string, kind: PopupKind, side: number): void;
  onFlash(kind: FlashKind): void;
  onGameOver(result: GameResult): void;
  /** Controle pediu para começar a corrida a partir do menu (A / Start). */
  onMenuStart(): void;
  /** Controle pediu para trocar de nave no menu (-1/+1). */
  onMenuShip(dir: number): void;
  /** Controle pediu para trocar o cenário inicial no menu (-1/+1). */
  onMenuBiome(dir: number): void;
  /** Controle pediu para trocar de aba no menu (-1/+1). */
  onMenuTab(dir: number): void;
  /** Controle conectado/desconectado. */
  onGamepad(connected: boolean, name: string): void;
}

const DEG = Math.PI / 180;

export class Game {
  private readonly canvas: HTMLCanvasElement;
  private readonly audio: SoundEngine;
  private readonly cb: GameCallbacks;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private composer: EffectComposer | null = null;
  private readonly fx: Fx;
  private readonly world: World;
  private readonly pod: Podracer;

  private state: GameState = 'MENU';
  private raf = 0;
  private last = 0;
  private timeScale = 1;
  private clock = 0;

  // jogador
  private lane = 0;
  private x = 0;
  private lateralVel = 0;
  /** Altura acima do voo normal (pulo / plataforma). */
  private y = 0;
  private vy = 0;
  private visualVy = 0;
  /** Altura do piso sob o pod (0 = chão, >0 = plataforma/rampa). */
  private floor = 0;
  private grounded = true;
  private coyote = 0;
  private jumpBuffer = 0;

  // corrida
  private elapsed = 0;
  private speed: number = CONFIG.speed.menu;
  private baseSpeed: number = CONFIG.speed.start;
  private score = 0;
  private distance = 0;
  private combo = 0;
  private comboTimer = 0;
  private bestMultiplier = 1;
  private charge = 0;
  private odActive = false;
  private odBlend = 0;
  private odGrace = 0;
  private odWasReady = false;
  private shield = false;
  private invuln = 0;
  private dead = false;
  private crashTimer = 0;
  private gameOverAt = 0;
  private maxSpeed = 0;
  private nearMisses = 0;
  private hops = 0;
  private jumps = 0;
  private rings = 0;
  private smashes = 0;
  private ringChain = 0;
  private ringChainTimer = 0;

  // câmera
  private readonly camPos = new THREE.Vector3(0, CONFIG.camera.height, CONFIG.camera.distance);
  private readonly camLook = new THREE.Vector3(0, 1.5, -CONFIG.camera.lookAhead);
  private readonly camTarget = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();
  private baseFov: number = CONFIG.camera.fov;
  private trauma = 0;
  private shakeT = 0;
  private viewHeight = 1;
  /** Onde a nave deve aparecer no menu (NDC: -1..1), fora do card. */
  private readonly menuFocus = new THREE.Vector2();

  // ponteiro (swipe/tap)
  private pointerId = -1;
  private pointerX = 0;
  private pointerY = 0;
  private pointerTime = 0;
  private pointerMoved = false;
  private pointerVertical = false;
  private pointerLane = false;
  /** Tela de remapear aberta: teclado e controle não viram ação no jogo. */
  private inputLocked = false;

  private readonly pad: GamepadInput;

  constructor(canvas: HTMLCanvasElement, audio: SoundEngine, callbacks: GameCallbacks) {
    this.canvas = canvas;
    this.audio = audio;
    this.cb = callbacks;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, 1, 0.5, 3000);

    this.fx = {
      glow: new ParticleSystem(1400, true),
      dust: new ParticleSystem(900, false),
      ground: new THREE.Color().setRGB(0.72, 0.36, 0.16),
    };
    this.scene.add(this.fx.dust.points, this.fx.glow.points);

    this.world = new World(this.scene, this.renderer, this.fx);
    this.pod = new Podracer(this.fx);
    this.scene.add(this.pod.root);

    if (CONFIG.fx.bloom) this.setupComposer();
    this.resize();

    this.pad = new GamepadInput((connected, name) => this.cb.onGamepad(connected, name));

    window.addEventListener('resize', this.resize);
    window.addEventListener('keydown', this.onKeyDown);
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('blur', this.onBlur);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerCancel);
  }

  // -------------------------------------------------------------------------
  // API pública
  // -------------------------------------------------------------------------

  get currentState(): GameState {
    return this.state;
  }

  /** Inicia o loop de renderização (menu em modo "attract"). */
  run(): void {
    if (this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  /** Começa (ou reinicia instantaneamente) uma corrida. */
  start(): void {
    this.world.reset();
    this.pod.reset();
    this.fx.glow.clear();
    this.fx.dust.clear();

    this.lane = 0;
    this.x = 0;
    this.lateralVel = 0;
    this.resetVertical();
    this.elapsed = 0;
    this.speed = Math.max(Math.min(this.speed, CONFIG.speed.start), CONFIG.speed.menu);
    this.baseSpeed = CONFIG.speed.start;
    this.score = 0;
    this.distance = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.bestMultiplier = 1;
    this.charge = CONFIG.overdrive.startCharge;
    this.odActive = false;
    this.odBlend = 0;
    this.odGrace = 0;
    this.odWasReady = false;
    this.shield = false;
    this.invuln = 0;
    this.dead = false;
    this.crashTimer = 0;
    this.maxSpeed = 0;
    this.nearMisses = 0;
    this.hops = 0;
    this.jumps = 0;
    this.rings = 0;
    this.smashes = 0;
    this.ringChain = 0;
    this.ringChainTimer = 0;
    this.timeScale = 1;
    this.trauma = 0;

    this.audio.setSuspended(false);
    this.audio.launch();
    this.audio.setMusic('run');
    this.setState('PLAYING');
  }

  pause(): void {
    if (this.state !== 'PLAYING' || this.dead) return;
    this.audio.setSuspended(true);
    this.setState('PAUSED');
  }

  resume(): void {
    if (this.state !== 'PAUSED') return;
    this.audio.setSuspended(false);
    this.last = performance.now();
    this.setState('PLAYING');
  }

  togglePause(): void {
    if (this.state === 'PLAYING') this.pause();
    else if (this.state === 'PAUSED') this.resume();
  }

  /** Volta para a tela inicial. */
  /** Posição de tela (NDC -1..1) onde a nave do menu deve ficar, para não ficar atrás do card. */
  setMenuFocus(x: number, y: number): void {
    this.menuFocus.set(clamp(x, -0.9, 0.9), clamp(y, -0.9, 0.9));
  }

  /** Troca a nave (só visual: física, hitbox e balanceamento não mudam). */
  setShip(variant: PodVariant): void {
    this.pod.setVariant(variant);
  }

  /** Trava as ações de teclado e controle enquanto a tela de configurações espera uma tecla/botão. */
  setInputLocked(locked: boolean): void {
    this.inputLocked = locked;
  }

  /** O próximo botão apertado no controle vai para `fn` (remapear); `null` cancela. */
  captureGamepadButton(fn: ((button: number) => void) | null): void {
    if (fn) this.pad.captureNext(fn);
    else this.pad.cancelCapture();
  }

  /** Cenário em que a corrida começa; no menu ele já aparece ao fundo como prévia. */
  setStartBiome(id: BiomeId): void {
    this.world.setStartBiome(id);
  }

  toMenu(): void {
    this.world.reset();
    this.pod.reset();
    this.fx.glow.clear();
    this.fx.dust.clear();
    this.lane = 0;
    this.resetVertical();
    this.odActive = false;
    this.odBlend = 0;
    this.shield = false;
    this.dead = false;
    this.timeScale = 1;
    this.speed = Math.max(this.speed, 10);
    this.audio.setSuspended(false);
    this.audio.setMusic('menu');
    this.setState('MENU');
  }

  moveLane(dir: number): void {
    if (this.state !== 'PLAYING' || this.dead) return;
    const next = clamp(this.lane + Math.sign(dir), CONFIG.lanes.min, CONFIG.lanes.max);
    if (next === this.lane) {
      // batida de leve na borda da pista: feedback sutil
      this.trauma = Math.max(this.trauma, 0.12);
      return;
    }
    this.lane = next;
    this.audio.laneChange();
  }

  /** Pulo (com buffer: apertar um pouco antes de pousar ainda vale). */
  jump(): void {
    if (this.state !== 'PLAYING' || this.dead) return;
    this.jumpBuffer = CONFIG.jump.bufferSeconds;
  }

  /** Descida rápida no ar. */
  dive(): void {
    if (this.state !== 'PLAYING' || this.dead || this.grounded) return;
    this.vy = Math.min(this.vy, CONFIG.jump.diveVelocity);
  }

  private resetVertical(): void {
    this.y = 0;
    this.vy = 0;
    this.visualVy = 0;
    this.floor = 0;
    this.grounded = true;
    this.coyote = 0;
    this.jumpBuffer = 0;
  }

  tryOverdrive(): void {
    if (this.state !== 'PLAYING' || this.dead || this.odActive) return;
    if (this.charge < CONFIG.overdrive.minCharge) return;
    this.odActive = true;
    this.odWasReady = false;
    this.pad.rumble(0.6, 0.9, 350);
    this.audio.overdriveStart();
    this.trauma = Math.max(this.trauma, 0.45);
    this.cb.onFlash('overdrive');
    this.cb.onPopup('OVERDRIVE!', 'overdrive', 0);
  }

  /** Avança a simulação manualmente (testes/depuração). */
  debugStep(dt: number, steps = 1): void {
    for (let i = 0; i < steps; i++) this.tick(Math.min(dt, CONFIG.maxDelta));
  }

  /** Snapshot do estado interno (testes/depuração). */
  debugSnapshot(): Record<string, number | boolean | string> {
    return {
      state: this.state,
      lane: this.lane,
      x: this.x,
      y: this.y,
      floor: this.floor,
      grounded: this.grounded,
      speed: this.speed,
      elapsed: this.elapsed,
      score: Math.floor(this.score),
      combo: this.combo,
      charge: this.charge,
      odActive: this.odActive,
      shield: this.shield,
      dead: this.dead,
      obstacles: this.world.obstacles.filter((o) => o.active).length,
      pickups: this.world.pickups.filter((p) => p.active).length,
    };
  }

  /** Acesso direto ao mundo para testes automatizados. */
  get debugWorld(): World {
    return this.world;
  }

  // -------------------------------------------------------------------------
  // Setup
  // -------------------------------------------------------------------------

  private setupComposer(): void {
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    const composer = new EffectComposer(this.renderer, target);
    composer.addPass(new RenderPass(this.scene, this.camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.5, 1.0));
    composer.addPass(new OutputPass());
    this.composer = composer;
  }

  private readonly resize = (): void => {
    const w = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    if (this.composer) {
      this.composer.setPixelRatio(ratio);
      this.composer.setSize(w, h);
    }
    const aspect = w / h;
    this.camera.aspect = aspect;
    // em telas estreitas (retrato) abre o FOV para manter as 5 faixas visíveis
    const limit = 1.35;
    this.baseFov =
      aspect >= limit
        ? CONFIG.camera.fov
        : clamp((2 * Math.atan((Math.tan((CONFIG.camera.fov * DEG) / 2) * limit) / aspect)) / DEG, CONFIG.camera.fov, 104);
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
    this.viewHeight = h * ratio;
  };

  private setState(next: GameState): void {
    if (next === this.state) return;
    const prev = this.state;
    this.state = next;
    this.cb.onStateChange(next, prev);
  }

  // -------------------------------------------------------------------------
  // Controles
  // -------------------------------------------------------------------------

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');
    const code = e.code;
    if (this.inputLocked) return;

    if (this.state === 'GAMEOVER') {
      if (typing) return;
      if ((code === 'Space' || code === 'Enter') && !e.repeat) {
        e.preventDefault();
        if (this.clock - this.gameOverAt >= CONFIG.fx.restartLockSeconds) this.start();
      } else if (code === 'Escape') {
        this.toMenu();
      }
      return;
    }

    if (this.state === 'PAUSED') {
      if (controls.keyAction(code) === 'pause' || code === 'Escape' || code === 'Space' || code === 'Enter') {
        e.preventDefault();
        this.resume();
      }
      return;
    }

    if (this.state !== 'PLAYING' || typing) return;

    // as teclas de cada ação vêm de `controls` (remapeáveis); Esc sempre pausa
    const action = code === 'Escape' ? 'pause' : controls.keyAction(code);
    if (!action) return;
    e.preventDefault();
    if (action === 'pause') {
      this.pause();
      return;
    }
    if (e.repeat) return;
    switch (action) {
      case 'left':
        this.moveLane(-1);
        break;
      case 'right':
        this.moveLane(1);
        break;
      case 'jump':
        this.jump();
        break;
      case 'dive':
        this.dive();
        break;
      case 'overdrive':
        this.tryOverdrive();
        break;
      default:
        break;
    }
  };

  private readonly onVisibility = (): void => {
    if (document.hidden) this.pause();
  };

  private readonly onBlur = (): void => {
    this.pause();
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (this.pointerId !== -1) return;
    this.pointerId = e.pointerId;
    this.pointerX = e.clientX;
    this.pointerY = e.clientY;
    this.pointerTime = performance.now();
    this.pointerMoved = false;
    this.pointerVertical = false;
    this.pointerLane = false;
    this.audio.init();
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    const dx = e.clientX - this.pointerX;
    const dy = e.clientY - this.pointerY;
    const threshold = 26;
    if (Math.abs(dx) > threshold && Math.abs(dx) > Math.abs(dy)) {
      // um deslize = no máximo uma faixa: para trocar de novo é preciso soltar o dedo
      if (!this.pointerLane) this.moveLane(Math.sign(dx));
      this.pointerLane = true;
      this.pointerMoved = true;
    } else if (Math.abs(dy) > threshold * 1.3 && Math.abs(dy) > Math.abs(dx) && !this.pointerVertical) {
      // para cima = pulo, para baixo = descida rápida (uma vez por gesto)
      if (dy < 0) this.jump();
      else this.dive();
      this.pointerVertical = true;
      this.pointerMoved = true;
    }
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = -1;
    // toque rápido: metade esquerda/direita da tela troca de faixa
    if (!this.pointerMoved && performance.now() - this.pointerTime < 260 && this.state === 'PLAYING') {
      const rect = this.canvas.getBoundingClientRect();
      this.moveLane(e.clientX < rect.left + rect.width / 2 ? -1 : 1);
    }
  };

  private readonly onPointerCancel = (e: PointerEvent): void => {
    if (e.pointerId === this.pointerId) this.pointerId = -1;
  };

  // -------------------------------------------------------------------------
  // Loop principal
  // -------------------------------------------------------------------------

  private readonly loop = (now: number): void => {
    this.raf = requestAnimationFrame(this.loop);
    // deltaTime limitado: trocar de aba não causa salto de física
    const dt = Math.min((now - this.last) / 1000, CONFIG.maxDelta);
    this.last = now;
    if (dt <= 0) return;
    this.tick(dt);
  };

  private pollGamepad(realDt: number): void {
    const a = this.pad.poll(realDt);
    if (this.inputLocked) return;
    switch (this.state) {
      case 'MENU':
        if (a.confirm) this.cb.onMenuStart();
        else if (a.shoulder !== 0) this.cb.onMenuTab(a.shoulder);
        else if (a.lane !== 0) this.cb.onMenuShip(a.lane);
        else if (a.vertical !== 0) this.cb.onMenuBiome(a.vertical);
        break;
      case 'PLAYING':
        if (a.lane !== 0) this.moveLane(a.lane);
        if (a.jump) this.jump();
        if (a.dive) this.dive();
        if (a.overdrive) this.tryOverdrive();
        if (a.pause) this.pause();
        break;
      case 'PAUSED':
        if (a.confirm || a.pause) this.resume();
        else if (a.back) this.toMenu();
        break;
      case 'GAMEOVER':
        if (a.confirm && this.clock - this.gameOverAt >= CONFIG.fx.restartLockSeconds) this.start();
        else if (a.back) this.toMenu();
        break;
      default:
        break;
    }
  }

  private tick(realDt: number): void {
    this.pollGamepad(realDt);
    if (this.state === 'PAUSED') {
      this.render();
      return;
    }
    this.clock += realDt;
    const dt = realDt * this.timeScale;

    switch (this.state) {
      case 'MENU':
        this.updateMenu(dt);
        break;
      case 'PLAYING':
        this.updatePlaying(dt, realDt);
        break;
      case 'GAMEOVER':
        this.updateGameOver(dt);
        break;
      default:
        break;
    }

    this.fx.glow.update(dt, this.speed);
    this.fx.dust.update(dt, this.speed);
    this.updateCamera(dt, realDt);
    this.render();
  }

  private render(): void {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  private get speedNorm(): number {
    const { start, max } = CONFIG.speed;
    return clamp((this.baseSpeed - start) / (max - start), 0, 1.5);
  }

  /** Multiplicador cresce com a raiz da cadeia de near-misses: x2 com 1, x3 com 4, x4 com 9... */
  private get multiplier(): number {
    return Math.min(CONFIG.score.comboMax, 1 + Math.floor(Math.sqrt(this.combo)));
  }

  // -------------------------------------------------------------------------
  // Estados
  // -------------------------------------------------------------------------

  private updateMenu(dt: number): void {
    this.speed += (CONFIG.speed.menu - this.speed) * damp(1.5, dt);
    this.x += (0 - this.x) * damp(4, dt);
    this.lateralVel = 0;
    this.world.update(dt, { speed: this.speed, spawn: false, elapsed: 0, hasShield: false, overdrive: 0 });
    this.pod.update(dt, {
      x: this.x,
      lateralVel: Math.sin(this.clock * 0.7) * 3,
      speedNorm: 0,
      overdrive: 0,
      worldSpeed: this.speed,
      height: this.y,
      floor: this.floor,
      vy: this.visualVy,
      emit: true,
      blink: false,
    });
    this.audio.setEngine(0, 0, 0.4);
  }

  private updateGameOver(dt: number): void {
    this.speed += (0 - this.speed) * damp(3, dt);
    this.world.update(dt, { speed: this.speed, spawn: false, elapsed: this.elapsed, hasShield: false, overdrive: 0 });
    this.pod.update(dt, {
      x: this.x,
      lateralVel: 0,
      speedNorm: 0,
      overdrive: 0,
      worldSpeed: this.speed,
      height: this.y,
      floor: this.floor,
      vy: this.visualVy,
      emit: false,
      blink: false,
    });
    this.audio.setEngine(0, 0, 0);
  }

  private updatePlaying(dt: number, realDt: number): void {
    const od = CONFIG.overdrive;

    if (this.dead) {
      // câmera lenta antes do modal de game over
      this.crashTimer -= realDt;
      this.speed += (0 - this.speed) * damp(3.2, dt);
      this.odBlend += (0 - this.odBlend) * damp(4, realDt);
      this.world.update(dt, { speed: this.speed, spawn: false, elapsed: this.elapsed, hasShield: false, overdrive: 0 });
      this.pod.update(dt, {
        x: this.x,
        lateralVel: 0,
        speedNorm: 0,
        overdrive: 0,
        worldSpeed: this.speed,
        height: this.y,
        floor: this.floor,
        vy: this.visualVy,
        emit: false,
        blink: false,
      });
      this.audio.setEngine(0, 0, 0);
      if (this.crashTimer <= 0) this.finishRun();
      return;
    }

    this.elapsed += dt;

    // --- curva de velocidade (suave, exponencial) ---
    const { max, response, overdriveMult } = CONFIG.speed;
    this.baseSpeed = baseSpeedAt(this.elapsed);

    // --- overdrive ---
    if (this.odActive) {
      this.charge -= od.drainPerSec * dt;
      if (this.charge <= 0) {
        this.charge = 0;
        this.odActive = false;
        this.odGrace = od.graceSeconds;
        this.audio.overdriveEnd();
      }
    } else {
      this.charge = Math.min(1, this.charge + od.passivePerSec * dt);
      this.odGrace = Math.max(0, this.odGrace - dt);
      const ready = this.charge >= od.minCharge;
      if (ready && !this.odWasReady) this.audio.overdriveReady();
      this.odWasReady = ready;
    }
    this.odBlend += ((this.odActive ? 1 : 0) - this.odBlend) * damp(this.odActive ? 6 : 2.6, dt);
    this.invuln = Math.max(0, this.invuln - dt);

    // o ganho do turbo é limitado em velocidades muito altas para o pod continuar controlável
    const targetSpeed = this.baseSpeed + (overdriveMult - 1) * Math.min(this.baseSpeed, max) * this.odBlend;
    this.speed += (targetSpeed - this.speed) * damp(response + this.odBlend * 3, dt);
    this.maxSpeed = Math.max(this.maxSpeed, this.speed);

    // --- movimento lateral (lerp exponencial entre faixas) ---
    const prevX = this.x;
    this.x += (laneToX(this.lane) - this.x) * damp(CONFIG.lanes.sharpness, dt);
    this.lateralVel = (this.x - prevX) / Math.max(dt, 1e-5);

    // --- mundo ---
    this.world.update(dt, {
      speed: this.speed,
      spawn: true,
      elapsed: this.elapsed,
      hasShield: this.shield,
      overdrive: this.odBlend,
    });
    // novo setor / anoiteceu: aviso no HUD
    const note = this.world.takeAnnouncement();
    if (note) this.cb.onPopup(note, 'zone', 0);

    this.handlePlatforms();
    if (this.dead) return;
    this.updateVertical(dt);
    this.handleObstacles();
    if (this.dead) return;
    this.handlePickups(dt);

    // --- pontuação por distância + combo ---
    const travelled = this.speed * dt;
    this.distance += travelled;
    this.score += travelled * CONFIG.score.perUnit * this.scoreMult;
    if (this.combo > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        // perde um nível de multiplicador (não zera tudo de uma vez)
        const level = this.multiplier - 2;
        this.combo = level > 0 ? level * level : 0;
        this.comboTimer = this.combo > 0 ? CONFIG.score.comboDecaySeconds : 0;
      }
    }

    this.pod.update(dt, {
      x: this.x,
      lateralVel: this.lateralVel,
      speedNorm: this.speedNorm,
      overdrive: this.odBlend,
      worldSpeed: this.speed,
      height: this.y,
      floor: this.floor,
      vy: this.visualVy,
      emit: true,
      blink: this.invuln > 0,
    });

    if (this.odActive) this.trauma = Math.max(this.trauma, 0.16);
    this.audio.setEngine(this.speedNorm, this.odBlend, 1);
    this.emitHud();
  }

  private get scoreMult(): number {
    return this.multiplier * (this.odActive ? CONFIG.overdrive.scoreMult : 1);
  }

  private emitHud(): void {
    const comboWindow = this.combo > 0 ? CONFIG.score.comboSeconds : 1;
    this.cb.onHud({
      score: Math.floor(this.score),
      multiplier: this.scoreMult,
      comboFrac: this.combo > 0 ? clamp(this.comboTimer / comboWindow, 0, 1) : 0,
      kmh: toKmh(this.speed),
      overdrive: this.charge,
      overdriveActive: this.odActive,
      overdriveReady: !this.odActive && this.charge >= CONFIG.overdrive.minCharge,
      shield: this.shield,
    });
  }

  // -------------------------------------------------------------------------
  // Colisão por faixa + profundidade, near-miss, coletáveis
  // -------------------------------------------------------------------------

  private handleObstacles(): void {
    const hb = CONFIG.hitbox;
    const laneWidth = CONFIG.lanes.width;
    const lanePos = this.x / laneWidth;
    let nearCount = 0;
    let nearSide = 0;
    let hopCount = 0;

    for (const o of this.world.obstacles) {
      if (!o.active) continue;
      const reachZ = (hb.podHalfDepth + o.halfDepth) * hb.forgiveness;
      const reachX = (hb.podHalfWidth + o.halfWidth) * hb.forgiveness;
      // varredura em Z (prevZ..z) para não atravessar obstáculos em alta velocidade
      const overlapZ = o.z > -reachZ && o.prevZ < reachZ;
      const overlapX = Math.abs(o.x - this.x) < reachX;
      // obstáculos baixos passam por baixo do pod se ele estiver alto o bastante
      const over = this.y >= o.jumpHeight;

      if (overlapZ && overlapX && !over) {
        if (this.odActive || this.odGrace > 0) {
          this.smash(o);
          continue;
        }
        if (this.invuln > 0) {
          this.world.smashObstacle(o);
          continue;
        }
        if (this.shield) {
          this.breakShield(o);
          continue;
        }
        this.crash();
        return;
      }

      if (!o.passed && o.z >= 0) {
        o.passed = true;
        if (overlapX && over) {
          hopCount++;
          continue;
        }
        const gap = lanePos < o.laneMin ? o.laneMin - lanePos : lanePos > o.laneMax ? lanePos - o.laneMax : 0;
        // raspão lateral só conta se o pod estiver na altura do obstáculo
        const level = o.jumpHeight === Infinity || this.y < o.jumpHeight + 1;
        if (gap > 0 && gap <= hb.nearMissLanes && level) {
          nearCount++;
          nearSide = o.x > this.x ? 1 : -1;
        }
      }
    }

    if (nearCount > 0) this.awardNearMiss(nearCount, nearSide);
    if (hopCount > 0) this.awardJumpOver(hopCount);
  }

  /** Passou por cima de um obstáculo baixo: bônus menor, mas alimenta combo e turbo. */
  private awardJumpOver(count: number): void {
    const sc = CONFIG.score;
    const bonus = sc.jumpOver * count * this.scoreMult;
    this.score += bonus;
    this.hops += count;
    const before = this.multiplier;
    this.combo = Math.min((sc.comboMax - 1) ** 2, this.combo + count);
    this.comboTimer = sc.comboSeconds;
    this.bestMultiplier = Math.max(this.bestMultiplier, this.multiplier);
    if (!this.odActive) this.charge = Math.min(1, this.charge + CONFIG.overdrive.jumpOverCharge * count);
    this.audio.nearMiss(this.multiplier);
    this.pad.rumble(0.1, 0.4, 70);
    if (this.multiplier > before) this.cb.onPopup(`COMBO x${this.multiplier}`, 'combo', 0);
    this.cb.onPopup(t('POR CIMA +{n}!', { n: Math.round(bonus) }), 'near', 0);
  }

  // -------------------------------------------------------------------------
  // Pulo, piso e plataformas elevadas
  // -------------------------------------------------------------------------

  /** Calcula o piso sob o pod e resolve subida/colisão com as plataformas. */
  private handlePlatforms(): void {
    const hb = CONFIG.hitbox;
    const pf = CONFIG.platform;
    const reachX = (hb.podHalfWidth + CONFIG.lanes.width / 2 - 0.15) * hb.forgiveness;
    const margin = hb.podHalfDepth * hb.forgiveness;
    let floor = 0;

    for (const p of this.world.platforms) {
      if (!p.active) continue;
      // o pod está em z = 0: zNear é o quanto ele já "entrou" na plataforma
      const d = p.zNear;
      const inZ = d > -margin && d < p.length;
      const inX = Math.abs(p.x - this.x) < reachX;

      if (inZ && inX) {
        const h = d < 0 ? (p.hasRamp ? 0 : p.top) : platformHeightAt(p, 0);
        if (!p.riding) {
          const onRamp = p.hasRamp && d < pf.rampLength;
          // de frente pela rampa sempre sobe; de lado só se já estiver quase na altura do piso
          const frontEntry = !p.wasInZ && p.hasRamp;
          const tolerance = onRamp ? pf.tolerance + 0.7 : pf.tolerance;
          if (frontEntry || this.y + tolerance >= h) {
            p.riding = true;
          } else if (this.odActive || this.odGrace > 0 || this.invuln > 0 || this.shield) {
            // invencível: em vez de bater, é jogado para cima da plataforma
            if (this.shield && !this.odActive && this.odGrace <= 0 && this.invuln <= 0) this.breakShield();
            else this.trauma = Math.max(this.trauma, CONFIG.fx.shakeSmash);
            p.riding = true;
            this.y = Math.max(this.y, h);
            this.vy = 0;
            this.grounded = true;
          } else {
            this.crash();
            return;
          }
        }
        if (p.riding) floor = Math.max(floor, h);
      } else {
        p.riding = false;
      }
      p.wasInZ = inZ;
      p.wasInX = inX;
    }
    this.floor = floor;
  }

  private updateVertical(dt: number): void {
    const j = CONFIG.jump;
    const prevY = this.y;
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);

    if (this.grounded) {
      if (this.y > this.floor + 0.05) {
        // saiu de uma borda: começa a cair (ainda pode pular por um instante)
        this.grounded = false;
        this.vy = 0;
      } else {
        // acompanha o piso (sobe rampas)
        this.y = this.floor;
        this.vy = 0;
        this.coyote = j.coyoteSeconds;
      }
    }

    if (!this.grounded) {
      this.coyote = Math.max(0, this.coyote - dt);
      this.vy -= j.gravity * dt;
      this.y += this.vy * dt;
      if (this.y <= this.floor) {
        const impact = -this.vy;
        this.y = this.floor;
        this.vy = 0;
        this.grounded = true;
        this.coyote = j.coyoteSeconds;
        if (impact > 8) this.onLand(impact);
      }
    }

    if (this.jumpBuffer > 0 && (this.grounded || this.coyote > 0)) {
      this.jumpBuffer = 0;
      this.coyote = 0;
      this.grounded = false;
      this.vy = j.velocity;
      this.jumps += 1;
      this.audio.jump();
      this.puff(8, 0.5);
    }

    const instant = (this.y - prevY) / Math.max(dt, 1e-5);
    this.visualVy += (instant - this.visualVy) * damp(14, dt);
  }

  private onLand(impact: number): void {
    const strength = clamp(impact / 30, 0.2, 1);
    this.trauma = Math.max(this.trauma, 0.12 + strength * 0.14);
    this.audio.land(strength);
    this.pad.rumble(0.25 * strength, 0.1, 60);
    this.puff(Math.round(8 + strength * 10), strength);
  }

  /** Poeira no piso sob o pod (decolagem/pouso). */
  private puff(count: number, strength: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (2 + Math.random() * 6) * (0.6 + strength);
      const tone = 0.85 + Math.random() * 0.3;
      this.fx.dust.emit({
        x: this.x + Math.cos(a) * 1.2,
        y: this.floor + 0.15,
        z: Math.sin(a) * 2,
        vx: Math.cos(a) * sp,
        vy: 0.5 + Math.random() * 2,
        vz: Math.sin(a) * sp * 0.5,
        life: 0.3 + Math.random() * 0.3,
        size: 0.8,
        sizeEnd: 2.4 + strength * 1.6,
        r: this.fx.ground.r * tone,
        g: this.fx.ground.g * tone,
        b: this.fx.ground.b * tone,
        alpha: 0.28,
        worldBound: 0.35,
        drag: 1.5,
      });
    }
  }

  private awardNearMiss(count: number, side: number): void {
    const sc = CONFIG.score;
    const bonus = sc.nearMiss * count * this.scoreMult;
    this.score += bonus;
    this.nearMisses += count;
    const before = this.multiplier;
    this.combo = Math.min((sc.comboMax - 1) ** 2, this.combo + count);
    this.comboTimer = sc.comboSeconds;
    this.bestMultiplier = Math.max(this.bestMultiplier, this.multiplier);
    if (!this.odActive) this.charge = Math.min(1, this.charge + CONFIG.overdrive.nearMissCharge * count);

    this.trauma = Math.max(this.trauma, CONFIG.fx.shakeNearMiss + (count - 1) * 0.12);
    this.pad.rumble(0.2, 0.55, 90);
    this.audio.nearMiss(this.multiplier);
    if (this.multiplier > before) this.cb.onPopup(`COMBO x${this.multiplier}`, 'combo', 0);
    this.cb.onFlash('near');
    const label = count > 1 ? 'DOUBLE NEAR MISS' : 'NEAR MISS';
    this.cb.onPopup(`${label} +${Math.round(bonus)}!`, 'near', count > 1 ? 0 : side);

    // faíscas do lado do obstáculo
    const y = CONFIG.pod.hoverHeight;
    for (let i = 0; i < 14; i++) {
      this.fx.glow.emit({
        x: this.x + side * (1.4 + Math.random() * 0.5),
        y: y + (Math.random() - 0.5) * 1.2,
        z: -2 + Math.random() * 4,
        vx: -side * (2 + Math.random() * 7),
        vy: (Math.random() - 0.3) * 8,
        vz: 12 + Math.random() * 20,
        life: 0.2 + Math.random() * 0.3,
        size: 0.3,
        r: 3,
        g: 2.2,
        b: 0.8,
        gravity: 12,
      });
    }
  }

  private smash(o: Obstacle): void {
    const bonus = CONFIG.score.smash * this.scoreMult;
    this.score += bonus;
    this.smashes += 1;
    this.world.smashObstacle(o);
    this.pad.rumble(0.5, 0.7, 120);
    this.audio.smash();
    this.trauma = Math.max(this.trauma, CONFIG.fx.shakeSmash);
    this.cb.onPopup(`SMASH +${Math.round(bonus)}`, 'smash', 0);
  }

  private breakShield(o?: Obstacle): void {
    this.shield = false;
    this.invuln = CONFIG.shield.invulnSeconds;
    this.pod.setShield(false);
    if (o) this.world.smashObstacle(o);
    this.pad.rumble(0.8, 0.8, 250);
    this.audio.shieldBreak();
    this.trauma = Math.max(this.trauma, CONFIG.fx.shakeShield);
    this.cb.onFlash('shield');
    this.cb.onPopup(t('ESCUDO ABSORVEU!'), 'shield', 0);
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2;
      const b = Math.random() * Math.PI;
      const sp = 8 + Math.random() * 16;
      this.fx.glow.emit({
        x: this.x,
        y: CONFIG.pod.hoverHeight,
        z: 0,
        vx: Math.cos(a) * Math.sin(b) * sp,
        vy: Math.cos(b) * sp,
        vz: Math.sin(a) * Math.sin(b) * sp,
        life: 0.3 + Math.random() * 0.4,
        size: 0.5,
        r: 0.5,
        g: 2.6,
        b: 3,
        drag: 2.5,
      });
    }
  }

  private handlePickups(dt: number): void {
    const hb = CONFIG.hitbox;
    const radius = hb.pickupRadius * (1 + this.odBlend * 0.5);
    this.ringChainTimer -= dt;
    if (this.ringChainTimer <= 0) this.ringChain = 0;

    for (const p of this.world.pickups) {
      if (!p.active) continue;
      if (!(p.z > -2.6 && p.prevZ < 2.6)) continue;
      if (Math.abs(p.x - this.x) > radius) continue;
      if (Math.abs(CONFIG.pod.hoverHeight + this.y - p.y) > hb.pickupHeight) continue;

      this.world.collectPickup(p);
      if (p.kind === 'ring') {
        const sc = CONFIG.score;
        this.rings += 1;
        this.score += sc.ring * this.scoreMult;
        if (!this.odActive) this.charge = Math.min(1, this.charge + CONFIG.overdrive.ringCharge);
        if (this.combo > 0) this.comboTimer = Math.min(sc.comboSeconds, this.comboTimer + sc.comboRingExtend);
        this.ringChain += 1;
        this.ringChainTimer = 1.1;
        this.audio.ring(this.ringChain);
        this.cb.onPopup(`+${Math.round(sc.ring * this.scoreMult)}`, 'ring', 0);
      } else {
        this.shield = true;
        this.pod.setShield(true);
        this.audio.shieldUp();
        this.cb.onPopup(t('ESCUDO ATIVO'), 'shield', 0);
      }
    }
  }

  private crash(): void {
    this.dead = true;
    this.odActive = false;
    this.crashTimer = CONFIG.fx.crashSlowmoSeconds;
    this.timeScale = CONFIG.fx.crashTimeScale;
    this.trauma = CONFIG.fx.shakeCrash;
    this.pod.explode(this.speed);
    this.pad.rumble(1, 1, 550);
    this.audio.crash();
    this.audio.setMusic('crash');
    this.cb.onFlash('crash');
    this.emitHud();
  }

  private finishRun(): void {
    this.timeScale = 1;
    this.gameOverAt = this.clock;
    const result: GameResult = {
      score: Math.floor(this.score),
      maxKmh: toKmh(this.maxSpeed),
      distance: Math.round(this.distance),
      seconds: this.elapsed,
      nearMisses: this.nearMisses,
      hops: this.hops,
      rings: this.rings,
      smashes: this.smashes,
      bestMultiplier: this.bestMultiplier,
    };
    this.audio.setMusic('gameover');
    this.setState('GAMEOVER');
    this.cb.onGameOver(result);
  }

  // -------------------------------------------------------------------------
  // Câmera dinâmica
  // -------------------------------------------------------------------------

  private updateCamera(dt: number, realDt: number): void {
    const cam = CONFIG.camera;
    let follow: number;

    if (this.state === 'MENU') {
      // órbita lenta em torno do pod (modo vitrine)
      const a = Math.sin(this.clock * 0.21) * 0.8 + 0.15;
      const r = 11.5;
      this.camTarget.set(Math.sin(a) * r, 2.7 + Math.sin(this.clock * 0.33) * 0.7, Math.cos(a) * r + 0.6);
      this.lookTarget.set(0, 1.25, -1.2);
      // desloca o enquadramento para o pod aparecer na área livre ao lado/acima do card
      const fx = this.menuFocus.x;
      const fy = this.menuFocus.y;
      if (fx !== 0 || fy !== 0) {
        const dx = this.lookTarget.x - this.camTarget.x;
        const dz = this.lookTarget.z - this.camTarget.z;
        const len = Math.hypot(dx, dz) || 1;
        const tanV = Math.tan((this.camera.fov * DEG) / 2);
        const side = fx * tanV * this.camera.aspect * len;
        this.lookTarget.x -= (-dz / len) * side;
        this.lookTarget.z -= (dx / len) * side;
        this.lookTarget.y -= fy * tanV * len;
      }
      follow = 1.8;
    } else if (this.state === 'GAMEOVER' || this.dead) {
      this.camTarget.set(this.x * 0.5 + Math.sin(this.clock * 0.3) * 2.5, 5.2, 13.5);
      this.lookTarget.set(this.x, 1.2, -3);
      follow = 1.4;
    } else {
      this.camTarget.set(
        this.x * cam.followX,
        cam.height - this.odBlend * 0.5 + this.y * 0.6,
        cam.distance - this.odBlend * 1.3,
      );
      this.lookTarget.set(this.x * 0.86, 1.5 + this.y * 0.45, -cam.lookAhead);
      follow = cam.lag;
    }

    this.camPos.lerp(this.camTarget, damp(follow, realDt));
    this.camLook.lerp(this.lookTarget, damp(follow * 1.2, realDt));

    // screen shake (modelo "trauma")
    this.trauma = Math.max(0, this.trauma - realDt * 1.5);
    const s = this.trauma * this.trauma;
    this.shakeT += realDt * 42;
    const t = this.shakeT;
    const nx = Math.sin(t * 1.13) * Math.sin(t * 0.37 + 1.7);
    const ny = Math.sin(t * 1.31 + 4.2) * Math.sin(t * 0.43 + 0.3);
    const nr = Math.sin(t * 0.97 + 2.1) * Math.sin(t * 0.29 + 5.1);

    this.camera.position.set(this.camPos.x + nx * s * 0.95, this.camPos.y + ny * s * 0.75, this.camPos.z);
    this.camera.lookAt(this.camLook);
    const lean = this.state === 'PLAYING' && !this.dead ? clamp(-this.lateralVel * 0.0016, -0.07, 0.07) : 0;
    this.camera.rotateZ(nr * s * 0.07 + lean);

    // FOV: abre com a velocidade e, principalmente, no overdrive
    const playing = this.state === 'PLAYING' && !this.dead;
    const targetFov =
      this.baseFov +
      (playing ? this.speedNorm * cam.fovSpeedBonus : 0) +
      this.odBlend * (cam.fovOverdrive - cam.fov);
    const fov = this.camera.fov + (targetFov - this.camera.fov) * damp(5, dt > 0 ? realDt : 0);
    if (Math.abs(fov - this.camera.fov) > 0.001) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.fx.glow.setViewport(this.viewHeight, this.camera.fov);
    this.fx.dust.setViewport(this.viewHeight, this.camera.fov);
  }
}
