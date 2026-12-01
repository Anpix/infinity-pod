import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CONFIG, baseSpeedAt, clamp, laneToX, lerp } from './config';
import { getGlowTexture, hdr, type Fx } from './particles';

// ---------------------------------------------------------------------------
// Tipos públicos
// ---------------------------------------------------------------------------

export type ObstacleKind = 'pillar' | 'debris' | 'barrier' | 'fence';

export interface Obstacle {
  kind: ObstacleKind;
  object: THREE.Group;
  active: boolean;
  laneMin: number;
  laneMax: number;
  x: number;
  z: number;
  prevZ: number;
  halfWidth: number;
  halfDepth: number;
  /** Altura do pod (acima do voo normal) a partir da qual ele passa por cima. Infinity = não dá para pular. */
  jumpHeight: number;
  /** Já cruzou o Z do jogador (near-miss avaliado). */
  passed: boolean;
}

/** Trecho elevado da pista: ocupa uma faixa, pode ter rampa de acesso. */
export interface Platform {
  object: THREE.Group;
  active: boolean;
  lane: number;
  x: number;
  /** Z da borda de entrada (a que chega primeiro no jogador). */
  zNear: number;
  length: number;
  hasRamp: boolean;
  top: number;
  // estado controlado pelo jogo (colisão/apoio)
  riding: boolean;
  wasInZ: boolean;
  wasInX: boolean;
}

/** Altura do piso da plataforma no Z informado (0 fora dela; rampa sobe linearmente). */
export function platformHeightAt(p: Platform, z: number): number {
  const d = p.zNear - z;
  if (d < 0 || d > p.length) return 0;
  const ramp = CONFIG.platform.rampLength;
  if (p.hasRamp && d < ramp) return (p.top * d) / ramp;
  return p.top;
}

export type PickupKind = 'ring' | 'shield';

export interface Pickup {
  kind: PickupKind;
  object: THREE.Group;
  active: boolean;
  x: number;
  /** Altura base (anéis sobre plataformas/arcos de pulo ficam mais altos). */
  y: number;
  z: number;
  prevZ: number;
  phase: number;
}

export interface WorldFrame {
  speed: number;
  /** Gera ondas de obstáculos/coletáveis (false no menu). */
  spawn: boolean;
  /** Tempo de corrida, usado na curva de dificuldade. */
  elapsed: number;
  hasShield: boolean;
  overdrive: number;
}

// ---------------------------------------------------------------------------
// Helpers procedurais
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash3(x: number, y: number, z: number, seed: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 19.19) * 43758.5453;
  return s - Math.floor(s);
}

/** Desloca vértices radialmente (em XZ). Determinístico por posição => sem rachaduras nas costuras. */
function displaceRadial(geo: THREE.BufferGeometry, amount: number, seed: number): void {
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const kx = Math.round(x * 100);
    const ky = Math.round(y * 100);
    const kz = Math.round(z * 100);
    const h1 = hash3(kx, ky, kz, seed);
    const h2 = hash3(kx + 7, ky - 3, kz + 11, seed);
    const len = Math.hypot(x, z) || 1;
    const d = (h1 - 0.5) * 2 * amount;
    p.setXYZ(i, x + (x / len) * d, y + (h2 - 0.5) * amount * 0.7, z + (z / len) * d);
  }
}

/** Jitter livre em XYZ (para blocos/vigas). */
function jitter(geo: THREE.BufferGeometry, amount: number, seed: number): void {
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const kx = Math.round(x * 100);
    const ky = Math.round(y * 100);
    const kz = Math.round(z * 100);
    p.setXYZ(
      i,
      x + (hash3(kx, ky, kz, seed) - 0.5) * 2 * amount,
      y + (hash3(kx + 5, ky + 9, kz - 4, seed) - 0.5) * 2 * amount,
      z + (hash3(kx - 8, ky + 2, kz + 6, seed) - 0.5) * 2 * amount,
    );
  }
}

/** Pinta estratos horizontais (vertex colors) estilo arenito. */
function paintStrata(
  geo: THREE.BufferGeometry,
  palette: THREE.Color[],
  band: number,
  seed: number,
  topTint?: { color: THREE.Color; from: number },
): void {
  const p = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const wobble = hash3(Math.round(x * 0.4), 0, Math.round(z * 0.4), seed) * 0.7;
    const idx = Math.floor(y / band + wobble);
    const pick = Math.floor(hash3(idx, 17, 3, seed) * palette.length) % palette.length;
    c.copy(palette[pick]);
    const shade = 0.9 + hash3(Math.round(x * 50), Math.round(y * 50), Math.round(z * 50), seed + 1) * 0.2;
    c.multiplyScalar(shade * (y < 1.6 ? 0.72 : 1));
    if (topTint && y > topTint.from) c.lerp(topTint.color, 0.7);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function paintFlat(geo: THREE.BufferGeometry, color: THREE.Color, variance: number, rng: () => number): void {
  const count = geo.attributes.position.count;
  const colors = new Float32Array(count * 3);
  const k = 1 - variance / 2 + rng() * variance;
  for (let i = 0; i < count; i++) {
    colors[i * 3] = color.r * k;
    colors[i * 3 + 1] = color.g * k;
    colors[i * 3 + 2] = color.b * k;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function flat(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  return geo.index ? geo.toNonIndexed() : geo;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts.map(flat), false);
  if (!merged) throw new Error('Falha ao mesclar geometrias procedurais');
  merged.computeVertexNormals();
  merged.computeBoundingSphere();
  return merged;
}

const palette = (hexes: number[]): THREE.Color[] => hexes.map((h) => new THREE.Color(h));

const CANYON_PALETTE = palette([0xb04e27, 0xcf7a3d, 0x8f3a1f, 0xd9935a, 0xa5482a, 0xbd6331]);
const PILLAR_PALETTE = palette([0x4a2418, 0x62301c, 0x361a12, 0x73391f]);

// ---------------------------------------------------------------------------
// Texturas procedurais (Canvas 2D offscreen)
// ---------------------------------------------------------------------------

function makeGroundTexture(): THREE.CanvasTexture {
  const S = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d')!;
  const rng = mulberry32(1337);
  const ppu = S / CONFIG.world.groundWidth;
  const laneW = CONFIG.lanes.width * ppu;
  const cx = S / 2;

  // base: pista clara no centro, margens mais escuras
  const base = ctx.createLinearGradient(0, 0, S, 0);
  base.addColorStop(0, '#8a4524');
  base.addColorStop(0.3, '#b9713c');
  base.addColorStop(0.5, '#d39a5c');
  base.addColorStop(0.7, '#b9713c');
  base.addColorStop(1, '#8a4524');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);

  // granulado
  for (let i = 0; i < 16000; i++) {
    const light = rng() < 0.5;
    ctx.fillStyle = light ? `rgba(255,226,170,${0.04 + rng() * 0.1})` : `rgba(70,28,10,${0.05 + rng() * 0.12})`;
    const s = 1 + rng() * 2.5;
    ctx.fillRect(rng() * S, rng() * S, s, s);
  }

  // ondulações transversais (dão a leitura de velocidade)
  for (let i = 0; i < 30; i++) {
    const y0 = rng() * S;
    const amp = 3 + rng() * 9;
    const freq = 0.004 + rng() * 0.012;
    const phase = rng() * 10;
    const thick = 2 + rng() * 5;
    for (const wrap of [-S, 0, S]) {
      ctx.beginPath();
      for (let x = 0; x <= S; x += 16) {
        const y = y0 + wrap + Math.sin(x * freq + phase) * amp;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.lineWidth = thick;
      ctx.strokeStyle = `rgba(74,30,12,${0.1 + rng() * 0.14})`;
      ctx.stroke();
      ctx.beginPath();
      for (let x = 0; x <= S; x += 16) {
        const y = y0 + wrap + thick * 0.9 + Math.sin(x * freq + phase) * amp;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = `rgba(255,224,170,${0.08 + rng() * 0.1})`;
      ctx.stroke();
    }
  }

  // riscos longitudinais de areia/poeira
  for (let i = 0; i < 520; i++) {
    const inTrack = rng() < 0.7;
    const x = inTrack ? cx + (rng() - 0.5) * laneW * 5.6 : rng() * S;
    const y = rng() * S;
    const len = 50 + rng() * 380;
    const w = 1 + rng() * 2.6;
    const light = rng() < 0.55;
    ctx.fillStyle = light ? `rgba(255,232,180,${0.05 + rng() * 0.16})` : `rgba(80,32,12,${0.06 + rng() * 0.16})`;
    ctx.fillRect(x, y, w, len);
    if (y + len > S) ctx.fillRect(x, y - S, w, len);
  }

  // acostamento escurecido
  ctx.fillStyle = 'rgba(60,20,8,0.26)';
  ctx.fillRect(0, 0, cx - laneW * 2.5, S);
  ctx.fillRect(cx + laneW * 2.5, 0, S, S);

  // guias de faixa (tracejado) e bordas da pista
  const dash = S / 8;
  for (let b = -2.5; b <= 2.5; b += 1) {
    const x = cx + b * laneW;
    const edge = Math.abs(b) === 2.5;
    if (edge) {
      ctx.fillStyle = 'rgba(40,14,6,0.55)';
      ctx.fillRect(x - 5, 0, 10, S);
      ctx.fillStyle = 'rgba(255,196,110,0.75)';
      ctx.fillRect(x - 2, 0, 4, S);
    } else {
      for (let y = 0; y < S; y += dash) {
        ctx.fillStyle = 'rgba(50,18,8,0.4)';
        ctx.fillRect(x - 3.5, y, 7, dash * 0.58);
        ctx.fillStyle = 'rgba(255,238,196,0.62)';
        ctx.fillRect(x - 1.5, y + 2, 3, dash * 0.58 - 4);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, CONFIG.world.groundLength / CONFIG.world.groundTile);
  return tex;
}

function makeHazardTexture(): THREE.CanvasTexture {
  const S = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d')!;
  // centro escuro (ancora o obstáculo no chão claro) + anel quente que estoura no bloom
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(20,4,2,0.78)');
  g.addColorStop(0.5, 'rgba(34,6,3,0.6)');
  g.addColorStop(0.66, 'rgba(120,22,10,0.75)');
  g.addColorStop(0.76, 'rgba(255,255,255,1)');
  g.addColorStop(0.86, 'rgba(160,40,20,0.45)');
  g.addColorStop(1, 'rgba(60,10,5,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBarrierTexture(): THREE.CanvasTexture {
  const W = 64;
  const H = 128;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const rng = mulberry32(77);
  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  ctx.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 16) {
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.fillRect(0, y, W, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fillRect(0, y + 3, W, 2);
  }
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.15 + rng() * 0.4})`;
    ctx.fillRect(Math.floor(rng() * W), Math.floor(rng() * H), 2, 4 + rng() * 10);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

// ---------------------------------------------------------------------------
// Céu
// ---------------------------------------------------------------------------

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uHorizon;
uniform vec3 uMid;
uniform vec3 uTop;
uniform vec3 uSun;
uniform vec3 uSunDir;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.26, h));
  col = mix(col, uTop, smoothstep(0.2, 0.8, h));
  float sd = max(dot(d, uSunDir), 0.0);
  float above = smoothstep(-0.01, 0.07, d.y);
  col += uSun * (pow(sd, 700.0) * 5.0 + pow(sd, 48.0) * 0.5 + pow(sd, 7.0) * 0.2) * mix(0.12, 1.0, above);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const SUN_DIR = new THREE.Vector3(-0.26, 0.17, -1).normalize();

// ---------------------------------------------------------------------------
// Mundo
// ---------------------------------------------------------------------------

interface WallChunk {
  mesh: THREE.Mesh;
}

interface Arch {
  mesh: THREE.Mesh;
  active: boolean;
}

const STREAK_COUNT = 70;
const RING_Y = 1.45;

interface PlatformParts {
  body: THREE.Mesh;
  deck: THREE.Mesh;
  deckTex: THREE.Texture;
  ramp: THREE.Mesh;
  front: THREE.Mesh;
  decal: THREE.Mesh;
  stripL: THREE.Mesh;
  stripR: THREE.Mesh;
}

type LaneKind = 'low' | 'high';

export class World {
  readonly obstacles: Obstacle[] = [];
  readonly pickups: Pickup[] = [];
  readonly platforms: Platform[] = [];
  private readonly platformParts: PlatformParts[] = [];

  private readonly scene: THREE.Scene;
  private readonly fx: Fx;

  private readonly groundTex: THREE.CanvasTexture;
  private readonly barrierTex: THREE.CanvasTexture;
  private readonly chunks: WallChunk[] = [];
  private readonly arches: Arch[] = [];
  private readonly streaks: THREE.LineSegments;
  private readonly streakData: Float32Array;
  private readonly streakMat: THREE.LineBasicMaterial;

  private readonly rockMat: THREE.MeshLambertMaterial;
  private readonly pillarMat: THREE.MeshLambertMaterial;
  private readonly debrisMat: THREE.MeshStandardMaterial;
  private readonly hazardMat: THREE.MeshBasicMaterial;
  private readonly barrierHazardMat: THREE.MeshBasicMaterial;
  private readonly sheetMat: THREE.MeshBasicMaterial;
  private readonly postMat: THREE.MeshStandardMaterial;
  private readonly barrierGlowMat: THREE.MeshBasicMaterial;
  private readonly fenceHazardMat: THREE.MeshBasicMaterial;
  private readonly fenceSheetMat: THREE.MeshBasicMaterial;
  private readonly fenceGlowMat: THREE.MeshBasicMaterial;
  private readonly emberMat: THREE.SpriteMaterial;

  private time = 0;
  private elapsed = 0;
  private pathLane = 0;
  private rowZ = 0;
  private pendingGap = 0;
  private shieldTimer: number = CONFIG.shield.firstAfter;
  private archCountdown = 260;
  /** Plataformas ainda relevantes para o gerador (distância restante até o fim). */
  private genPlatforms: { lane: number; spanLeft: number }[] = [];
  private platformCooldown = 0;
  private prevJumpRow = false;
  private nextJumpRow = false;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, fx: Fx) {
    this.scene = scene;
    this.fx = fx;

    // ----- céu, neblina, ambiente -----
    scene.fog = new THREE.FogExp2(CONFIG.colors.fog, CONFIG.world.fogDensity);
    scene.background = new THREE.Color(CONFIG.colors.fog);

    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: {
        uHorizon: { value: new THREE.Color(CONFIG.colors.skyHorizon) },
        uMid: { value: new THREE.Color(CONFIG.colors.skyMid) },
        uTop: { value: new THREE.Color(CONFIG.colors.skyTop) },
        uSun: { value: new THREE.Color(CONFIG.colors.sun) },
        uSunDir: { value: SUN_DIR.clone() },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    const skyGeo = new THREE.SphereGeometry(1800, 32, 20);
    const sky = new THREE.Mesh(skyGeo, skyMat);
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    scene.add(sky);

    // mapa de ambiente gerado a partir do próprio céu (reflexos do metal)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(skyGeo, skyMat));
    scene.environment = pmrem.fromScene(envScene, 0, 1, 4000).texture;
    scene.environmentIntensity = 0.9;
    pmrem.dispose();

    // ----- luzes -----
    scene.add(new THREE.HemisphereLight(0xffc9a0, 0x6a3320, 1.25));
    const sun = new THREE.DirectionalLight(0xffc27a, 2.4);
    sun.position.copy(SUN_DIR).multiplyScalar(100);
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0xb9a4ff, 0.9);
    fill.position.set(0.4, 0.9, 1).multiplyScalar(100);
    scene.add(fill);

    // ----- materiais compartilhados -----
    this.rockMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.pillarMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.debrisMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      metalness: 0.55,
      roughness: 0.6,
    });
    const hazardTex = makeHazardTexture();
    this.hazardMat = new THREE.MeshBasicMaterial({
      map: hazardTex,
      color: hdr(CONFIG.colors.hazard, 2.2),
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.barrierHazardMat = this.hazardMat.clone();
    this.barrierHazardMat.color = hdr(CONFIG.colors.barrier, 2.2);
    this.barrierTex = makeBarrierTexture();
    this.sheetMat = new THREE.MeshBasicMaterial({
      map: this.barrierTex,
      color: hdr(CONFIG.colors.barrier, 1.9),
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.postMat = new THREE.MeshStandardMaterial({ color: 0x24262d, metalness: 0.7, roughness: 0.45 });
    this.barrierGlowMat = new THREE.MeshBasicMaterial({ color: hdr(CONFIG.colors.barrier, 2.6) });
    // cerca baixa (âmbar): mesma linguagem visual, mas dá para pular
    this.fenceHazardMat = this.hazardMat.clone();
    this.fenceHazardMat.color = hdr(CONFIG.colors.fence, 1.9);
    this.fenceSheetMat = this.sheetMat.clone();
    this.fenceSheetMat.color = hdr(CONFIG.colors.fence, 1.7);
    this.fenceGlowMat = new THREE.MeshBasicMaterial({ color: hdr(CONFIG.colors.fence, 2.4) });
    this.emberMat = new THREE.SpriteMaterial({
      map: getGlowTexture(),
      color: hdr(0xff7a1e, 1.6),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    // ----- chão -----
    this.groundTex = makeGroundTexture();
    this.groundTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const groundGeo = new THREE.PlaneGeometry(CONFIG.world.groundWidth, CONFIG.world.groundLength);
    groundGeo.rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(groundGeo, new THREE.MeshLambertMaterial({ map: this.groundTex }));
    ground.position.z = -(CONFIG.world.groundLength / 2 - 60);
    scene.add(ground);

    this.buildWalls();
    this.buildArches();
    this.buildSilhouettes();

    // ----- riscos de vento (linhas de velocidade 3D) -----
    this.streakData = new Float32Array(STREAK_COUNT * 4);
    const streakGeo = new THREE.BufferGeometry();
    streakGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(STREAK_COUNT * 6), 3).setUsage(THREE.DynamicDrawUsage),
    );
    this.streakMat = new THREE.LineBasicMaterial({
      color: 0xffe2b8,
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.streaks = new THREE.LineSegments(streakGeo, this.streakMat);
    this.streaks.frustumCulled = false;
    scene.add(this.streaks);
    for (let i = 0; i < STREAK_COUNT; i++) this.resetStreak(i, true);

    this.buildPools();
    this.reset();
  }

  // -------------------------------------------------------------------------
  // Construção do cenário
  // -------------------------------------------------------------------------

  private buildWallChunk(side: number, seed: number): THREE.BufferGeometry {
    const rng = mulberry32(seed);
    const L = CONFIG.world.chunkLength;
    const parts: THREE.BufferGeometry[] = [];

    // fileira da frente
    for (let z = -L / 2; z < L / 2; z += 6.5 + rng() * 3) {
      const rB = 5 + rng() * 2.2;
      const rT = rB * (0.5 + rng() * 0.32);
      const h = 13 + rng() * 17;
      const g = new THREE.CylinderGeometry(rT, rB, h, 7 + Math.floor(rng() * 3), 4);
      displaceRadial(g, 0.95, seed + parts.length);
      g.translate(side * (18.9 + rng() * 2.6), h / 2 - 0.9, z + rng() * 2);
      paintStrata(g, CANYON_PALETTE, 2.2 + rng() * 1.4, seed + parts.length);
      parts.push(g);
    }
    // fileira de trás (mais alta)
    for (let z = -L / 2; z < L / 2; z += 11 + rng() * 5) {
      const rB = 9 + rng() * 3.5;
      const rT = rB * (0.55 + rng() * 0.3);
      const h = 30 + rng() * 28;
      const g = new THREE.CylinderGeometry(rT, rB, h, 8 + Math.floor(rng() * 3), 5);
      displaceRadial(g, 1.6, seed + 50 + parts.length);
      g.translate(side * (31 + rng() * 6), h / 2 - 1.2, z + rng() * 3);
      paintStrata(g, CANYON_PALETTE, 3.4 + rng() * 2, seed + 50 + parts.length);
      parts.push(g);
    }
    // pedregulhos na beira da pista
    for (let i = 0; i < 6; i++) {
      const r = 0.6 + rng() * 1.2;
      const g = new THREE.IcosahedronGeometry(r, 0);
      jitter(g, r * 0.22, seed + 90 + i);
      g.scale(1, 0.7 + rng() * 0.4, 1);
      g.translate(side * (10.8 + rng() * 2.6), r * 0.35, (rng() - 0.5) * L);
      paintStrata(g, CANYON_PALETTE, 1.2, seed + 90 + i);
      parts.push(g);
    }
    return merge(parts);
  }

  private buildWalls(): void {
    const { chunkCount, chunkLength } = CONFIG.world;
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < chunkCount; i++) {
        const geo = this.buildWallChunk(side, 1000 + i * 31 + (side > 0 ? 500 : 0));
        const mesh = new THREE.Mesh(geo, this.rockMat);
        mesh.position.z = 90 - i * chunkLength;
        this.scene.add(mesh);
        this.chunks.push({ mesh });
      }
    }
  }

  private buildArches(): void {
    for (let n = 0; n < 2; n++) {
      const seed = 4000 + n * 97;
      const rng = mulberry32(seed);
      const parts: THREE.BufferGeometry[] = [];
      for (const side of [-1, 1]) {
        const h = 19 + rng() * 3;
        const leg = new THREE.CylinderGeometry(2.2, 3.3, h, 8, 4);
        displaceRadial(leg, 0.6, seed + side);
        leg.translate(side * 14, h / 2 - 1, 0);
        parts.push(leg);
      }
      const span = new THREE.BoxGeometry(36, 4.6, 5.4, 10, 2, 2);
      jitter(span, 0.55, seed + 9);
      const p = span.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i) / 18;
        p.setY(i, p.getY(i) + 20.5 + (1 - x * x) * 3.2);
      }
      parts.push(span);
      for (const g of parts) paintStrata(g, CANYON_PALETTE, 2.4, seed);
      const mesh = new THREE.Mesh(merge(parts), this.rockMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.arches.push({ mesh, active: false });
    }
  }

  private buildSilhouettes(): void {
    const rng = mulberry32(9001);
    const mat = new THREE.MeshBasicMaterial({ color: 0xb4532e, fog: false });
    const matFar = new THREE.MeshBasicMaterial({ color: 0xcf6f3c, fog: false });
    const sunAz = Math.atan2(SUN_DIR.x, -SUN_DIR.z);
    for (let i = 0; i < 16; i++) {
      const a = -1.35 + (i / 15) * 2.7 + (rng() - 0.5) * 0.08;
      if (Math.abs(a - sunAz) < 0.13) continue;
      const far = rng() < 0.5;
      const R = far ? 1300 + rng() * 250 : 950 + rng() * 200;
      const w = 50 + rng() * 150;
      const h = (far ? 70 : 50) + rng() * (far ? 190 : 140);
      const geo = new THREE.CylinderGeometry(w * (0.55 + rng() * 0.25), w, h, 7, 1);
      const mesh = new THREE.Mesh(geo, far ? matFar : mat);
      mesh.position.set(Math.sin(a) * R, h / 2 - 6, -Math.cos(a) * R);
      mesh.rotation.y = rng() * 3;
      this.scene.add(mesh);
    }
  }

  // -------------------------------------------------------------------------
  // Pools de obstáculos e coletáveis
  // -------------------------------------------------------------------------

  private makeDecal(mat: THREE.Material): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const decal = new THREE.Mesh(geo, mat);
    decal.position.y = 0.08;
    decal.renderOrder = 4;
    return decal;
  }

  private buildPools(): void {
    // --- pilares de rocha ---
    const pillarGeos: THREE.BufferGeometry[] = [];
    for (let v = 0; v < 4; v++) {
      const rng = mulberry32(200 + v);
      const h = 8 + rng() * 4;
      const g = new THREE.CylinderGeometry(0.75 + rng() * 0.3, 1.38, h, 7, 5);
      displaceRadial(g, 0.27, 200 + v);
      g.translate(0, h / 2 - 0.35, 0);
      paintStrata(g, PILLAR_PALETTE, 1.3, 200 + v, { color: new THREE.Color(0xa35f36), from: h - 1.2 });
      const cap = new THREE.IcosahedronGeometry(1.5, 0);
      jitter(cap, 0.25, 230 + v);
      cap.scale(1.05, 0.5, 1.05);
      cap.translate(0, 0.25, 0);
      paintStrata(cap, PILLAR_PALETTE, 1.3, 230 + v);
      pillarGeos.push(merge([g, cap]));
    }
    for (let i = 0; i < 32; i++) {
      const group = new THREE.Group();
      const mesh = new THREE.Mesh(pillarGeos[i % pillarGeos.length], this.pillarMat);
      mesh.rotation.y = (i * 2.399) % (Math.PI * 2);
      mesh.scale.y = 0.9 + ((i * 0.37) % 0.3);
      group.add(mesh);
      const decal = this.makeDecal(this.hazardMat);
      decal.scale.set(4.6, 1, 4.6);
      group.add(decal);
      this.addObstacle('pillar', group, 1.25, 1.2, Infinity);
    }

    // --- destroços baixos ---
    const debrisGeos: THREE.BufferGeometry[] = [];
    const metal = new THREE.Color(0x2a2c33);
    const rust = new THREE.Color(0x6e3a20);
    const teal = new THREE.Color(0x1f5a63);
    for (let v = 0; v < 3; v++) {
      const rng = mulberry32(300 + v);
      const parts: THREE.BufferGeometry[] = [];
      const engine = new THREE.CylinderGeometry(0.5, 0.58, 2.2, 9, 1);
      engine.rotateZ(Math.PI / 2 + (rng() - 0.5) * 0.5);
      engine.rotateY(rng() * 3);
      engine.translate((rng() - 0.5) * 0.8, 0.5, (rng() - 0.5) * 0.6);
      paintFlat(engine, rng() < 0.5 ? teal : rust, 0.2, rng);
      parts.push(engine);
      for (let i = 0; i < 6; i++) {
        const plate = new THREE.BoxGeometry(0.5 + rng() * 1.1, 0.08 + rng() * 0.5, 0.5 + rng() * 1.1);
        plate.rotateX((rng() - 0.5) * 1.4);
        plate.rotateZ((rng() - 0.5) * 1.4);
        plate.rotateY(rng() * 3);
        plate.translate((rng() - 0.5) * 1.9, 0.3 + rng() * 0.75, (rng() - 0.5) * 1.3);
        paintFlat(plate, i % 3 === 0 ? rust : metal, 0.3, rng);
        parts.push(plate);
      }
      const spike = new THREE.ConeGeometry(0.16, 1.5, 5);
      spike.rotateZ((rng() - 0.5) * 0.9);
      spike.translate((rng() - 0.5) * 1.2, 0.95, (rng() - 0.5) * 0.6);
      paintFlat(spike, metal, 0.2, rng);
      parts.push(spike);
      debrisGeos.push(merge(parts));
    }
    for (let i = 0; i < 20; i++) {
      const group = new THREE.Group();
      const mesh = new THREE.Mesh(debrisGeos[i % debrisGeos.length], this.debrisMat);
      mesh.rotation.y = (i * 1.7) % (Math.PI * 2);
      group.add(mesh);
      const ember = new THREE.Sprite(this.emberMat);
      ember.position.set(0, 0.9, 0);
      ember.scale.setScalar(2.2);
      ember.name = 'ember';
      group.add(ember);
      const decal = this.makeDecal(this.hazardMat);
      decal.scale.set(4.8, 1, 4.4);
      group.add(decal);
      this.addObstacle('debris', group, 1.3, 1.15, 1.3);
    }

    // --- barreiras de energia (altas, rosa: desviar) e cercas baixas (âmbar: pular) ---
    const capGeo = new THREE.OctahedronGeometry(0.34, 0);
    const railGeo = new THREE.BoxGeometry(1, 0.1, 0.1);
    const variants = [
      {
        kind: 'barrier' as const,
        count: 10,
        postH: 4.8,
        sheetH: 3.8,
        sheetY: 2.4,
        capY: 5.05,
        railTop: 4.3,
        railBottom: 0.5,
        jumpHeight: Infinity,
        sheet: this.sheetMat,
        glow: this.barrierGlowMat,
        hazard: this.barrierHazardMat,
      },
      {
        kind: 'fence' as const,
        count: 12,
        postH: 1.9,
        sheetH: 1.25,
        sheetY: 0.95,
        capY: 2.1,
        railTop: 1.6,
        railBottom: 0.3,
        jumpHeight: 1.2,
        sheet: this.fenceSheetMat,
        glow: this.fenceGlowMat,
        hazard: this.fenceHazardMat,
      },
    ];
    for (const v of variants) {
      const postGeo = new THREE.CylinderGeometry(0.2, 0.34, v.postH, 8);
      postGeo.translate(0, v.postH / 2, 0);
      const sheetGeo = new THREE.PlaneGeometry(1, v.sheetH);
      sheetGeo.translate(0, v.sheetY, 0);
      for (let i = 0; i < v.count; i++) {
        const group = new THREE.Group();
        const postL = new THREE.Mesh(postGeo, this.postMat);
        const postR = new THREE.Mesh(postGeo, this.postMat);
        const capL = new THREE.Mesh(capGeo, v.glow);
        const capR = new THREE.Mesh(capGeo, v.glow);
        const sheet = new THREE.Mesh(sheetGeo, v.sheet);
        const railTop = new THREE.Mesh(railGeo, v.glow);
        const railBottom = new THREE.Mesh(railGeo, v.glow);
        postL.name = 'postL';
        postR.name = 'postR';
        capL.name = 'capL';
        capR.name = 'capR';
        sheet.name = 'sheet';
        railTop.name = 'railTop';
        railBottom.name = 'railBottom';
        capL.position.y = capR.position.y = v.capY;
        railTop.position.y = v.railTop;
        railBottom.position.y = v.railBottom;
        sheet.renderOrder = 12;
        const decal = this.makeDecal(v.hazard);
        decal.name = 'decal';
        group.add(postL, postR, capL, capR, sheet, railTop, railBottom, decal);
        this.addObstacle(v.kind, group, 1, 0.4, v.jumpHeight);
      }
    }

    this.buildPlatforms();

    // --- anéis de energia ---
    const ringGeo = new THREE.TorusGeometry(0.78, 0.115, 8, 22);
    const ringInnerGeo = new THREE.TorusGeometry(0.52, 0.04, 6, 18);
    const ringMat = new THREE.MeshStandardMaterial({
      color: CONFIG.colors.gold,
      emissive: CONFIG.colors.gold,
      emissiveIntensity: 0.85,
      metalness: 0.8,
      roughness: 0.25,
    });
    const ringInnerMat = new THREE.MeshBasicMaterial({ color: hdr(CONFIG.colors.cyan, 1.5) });
    const ringGlowMat = new THREE.SpriteMaterial({
      map: getGlowTexture(),
      color: hdr(CONFIG.colors.gold, 0.28),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (let i = 0; i < 80; i++) {
      const group = new THREE.Group();
      group.add(new THREE.Mesh(ringGeo, ringMat), new THREE.Mesh(ringInnerGeo, ringInnerMat));
      const glow = new THREE.Sprite(ringGlowMat);
      glow.scale.setScalar(2.6);
      group.add(glow);
      this.addPickup('ring', group);
    }

    // --- escudo defletor ---
    const shieldWireMat = new THREE.MeshBasicMaterial({ color: hdr(CONFIG.colors.cyan, 2.2), wireframe: true });
    const shieldCoreMat = new THREE.MeshBasicMaterial({
      color: hdr(CONFIG.colors.cyan, 1.4),
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const shieldGlowMat = new THREE.SpriteMaterial({
      map: getGlowTexture(),
      color: hdr(CONFIG.colors.cyan, 1.1),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (let i = 0; i < 3; i++) {
      const group = new THREE.Group();
      const wire = new THREE.Mesh(new THREE.IcosahedronGeometry(0.95, 1), shieldWireMat);
      wire.name = 'wire';
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 10), shieldCoreMat);
      const glow = new THREE.Sprite(shieldGlowMat);
      glow.scale.setScalar(5.5);
      group.add(wire, core, glow);
      this.addPickup('shield', group);
    }
  }

  private buildPlatforms(): void {
    const pf = CONFIG.platform;
    const width = CONFIG.lanes.width - 0.3;
    const half = width / 2;

    // textura do deque: placas escuras + setas ciano apontando no sentido da corrida
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#241c1a';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#332823';
    ctx.fillRect(4, 4, 120, 58);
    ctx.fillRect(4, 68, 120, 56);
    ctx.strokeStyle = '#6ff6ff';
    ctx.lineWidth = 7;
    ctx.lineJoin = 'miter';
    for (const y of [50, 114]) {
      ctx.beginPath();
      ctx.moveTo(38, y);
      ctx.lineTo(64, y - 30);
      ctx.lineTo(90, y);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffb347';
    ctx.fillRect(0, 0, 5, 128);
    ctx.fillRect(123, 0, 5, 128);
    const deckBase = new THREE.CanvasTexture(canvas);
    deckBase.colorSpace = THREE.SRGBColorSpace;
    deckBase.wrapT = THREE.RepeatWrapping;

    const bodyMat = new THREE.MeshLambertMaterial({ color: 0x4a2b20, flatShading: true });
    const stripMat = new THREE.MeshBasicMaterial({ color: hdr(CONFIG.colors.cyan, 1.8) });
    const frontMat = new THREE.MeshBasicMaterial({
      map: this.barrierTex,
      color: hdr(CONFIG.colors.hazard, 1.7),
      transparent: true,
      opacity: 0.95,
    });
    const rampTex = deckBase.clone();
    rampTex.needsUpdate = true;
    rampTex.repeat.set(1, 3);
    const rampDeckMat = new THREE.MeshLambertMaterial({
      map: rampTex,
      emissive: 0xffffff,
      emissiveMap: rampTex,
      emissiveIntensity: 0.9,
    });

    const bodyGeo = new THREE.BoxGeometry(1, 1, 1);
    bodyGeo.translate(0, 0.5, -0.5);
    const deckGeo = new THREE.PlaneGeometry(1, 1);
    deckGeo.rotateX(-Math.PI / 2);
    deckGeo.translate(0, 0, -0.5);
    const stripGeo = new THREE.BoxGeometry(0.1, 0.1, 1);
    stripGeo.translate(0, 0, -0.5);
    const frontGeo = new THREE.PlaneGeometry(width - 0.3, pf.height - 0.3);

    // rampa: cunha com a ponta em z=0 subindo até o topo em z=-rampLength
    const R = pf.rampLength;
    const T = pf.height;
    const rampGeo = new THREE.BufferGeometry();
    // prettier-ignore
    const pos = new Float32Array([
      -half, 0, 0,   half, 0, 0,   half, T, -R,
      -half, 0, 0,   half, T, -R,  -half, T, -R,
      -half, 0, 0,  -half, T, -R,  -half, 0, -R,
       half, 0, 0,   half, 0, -R,   half, T, -R,
    ]);
    // prettier-ignore
    const uv = new Float32Array([
      0, 0,  1, 0,  1, 1,
      0, 0,  1, 1,  0, 1,
      0, 0,  0, 0,  0, 0,
      0, 0,  0, 0,  0, 0,
    ]);
    rampGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    rampGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    rampGeo.addGroup(0, 6, 0);
    rampGeo.addGroup(6, 6, 1);
    rampGeo.computeVertexNormals();

    for (let i = 0; i < 6; i++) {
      const group = new THREE.Group();
      const deckTex = deckBase.clone();
      deckTex.needsUpdate = true;
      const deckMat = new THREE.MeshLambertMaterial({
        map: deckTex,
        emissive: 0xffffff,
        emissiveMap: deckTex,
        emissiveIntensity: 0.7,
      });
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      const deck = new THREE.Mesh(deckGeo, deckMat);
      deck.position.y = pf.height + 0.02;
      const ramp = new THREE.Mesh(rampGeo, [rampDeckMat, bodyMat]);
      const front = new THREE.Mesh(frontGeo, frontMat);
      front.position.set(0, pf.height / 2, 0.03);
      const decal = this.makeDecal(this.hazardMat);
      decal.scale.set(width + 1.6, 1, 4.2);
      decal.position.z = 1.2;
      const stripL = new THREE.Mesh(stripGeo, stripMat);
      const stripR = new THREE.Mesh(stripGeo, stripMat);
      stripL.position.set(-half, pf.height, 0);
      stripR.position.set(half, pf.height, 0);
      group.add(body, deck, ramp, front, decal, stripL, stripR);
      group.visible = false;
      this.scene.add(group);
      this.platforms.push({
        object: group,
        active: false,
        lane: 0,
        x: 0,
        zNear: 0,
        length: 0,
        hasRamp: true,
        top: pf.height,
        riding: false,
        wasInZ: false,
        wasInX: false,
      });
      this.platformParts.push({ body, deck, deckTex, ramp, front, decal, stripL, stripR });
    }
  }

  private placePlatform(lane: number, zNear: number, length: number, hasRamp: boolean): boolean {
    const index = this.platforms.findIndex((p) => !p.active);
    if (index < 0) return false;
    const pf = CONFIG.platform;
    const p = this.platforms[index];
    const parts = this.platformParts[index];
    const width = CONFIG.lanes.width - 0.3;
    p.active = true;
    p.lane = lane;
    p.x = laneToX(lane);
    p.zNear = zNear;
    p.length = length;
    p.hasRamp = hasRamp;
    p.riding = false;
    p.wasInZ = false;
    p.wasInX = false;
    p.object.position.set(p.x, 0, zNear);
    p.object.visible = true;

    const bodyStart = hasRamp ? pf.rampLength : 0;
    const bodyLen = length - bodyStart;
    parts.body.position.z = -bodyStart;
    parts.body.scale.set(width, pf.height, bodyLen);
    parts.deck.position.z = -bodyStart;
    parts.deck.scale.set(width, 1, bodyLen);
    parts.deckTex.repeat.set(1, bodyLen / 5.5);
    for (const strip of [parts.stripL, parts.stripR]) {
      strip.position.z = -bodyStart;
      strip.scale.z = bodyLen;
    }
    parts.ramp.visible = hasRamp;
    parts.front.visible = !hasRamp;
    parts.decal.visible = !hasRamp;

    // anéis em cima: recompensa por subir
    const from = bodyStart + 8;
    const to = length - 10;
    const n = Math.min(12, Math.floor((to - from) / 7));
    for (let i = 0; i < n; i++) this.placePickup('ring', lane, zNear - from - i * 7, pf.height + RING_Y);
    return true;
  }

  private addObstacle(
    kind: ObstacleKind,
    object: THREE.Group,
    halfWidth: number,
    halfDepth: number,
    jumpHeight: number,
  ): void {
    object.visible = false;
    this.scene.add(object);
    this.obstacles.push({
      kind,
      object,
      active: false,
      laneMin: 0,
      laneMax: 0,
      x: 0,
      z: 0,
      prevZ: 0,
      halfWidth,
      halfDepth,
      jumpHeight,
      passed: false,
    });
  }

  private addPickup(kind: PickupKind, object: THREE.Group): void {
    object.visible = false;
    this.scene.add(object);
    this.pickups.push({ kind, object, active: false, x: 0, y: RING_Y, z: 0, prevZ: 0, phase: Math.random() * 6.28 });
  }

  // -------------------------------------------------------------------------
  // Ciclo de vida
  // -------------------------------------------------------------------------

  /** Limpa obstáculos/coletáveis e reinicia o gerador de ondas. */
  reset(): void {
    for (const o of this.obstacles) this.release(o);
    for (const p of this.pickups) this.releasePickup(p);
    for (const p of this.platforms) {
      p.active = false;
      p.riding = false;
      p.object.visible = false;
    }
    this.genPlatforms = [];
    this.platformCooldown = 0;
    this.prevJumpRow = false;
    this.nextJumpRow = false;
    this.elapsed = 0;
    this.pathLane = 0;
    this.pendingGap = this.computeGap();
    this.rowZ = -CONFIG.difficulty.firstRowZ + this.pendingGap;
    this.shieldTimer = CONFIG.shield.firstAfter;
  }

  private release(o: Obstacle): void {
    o.active = false;
    o.object.visible = false;
  }

  private releasePickup(p: Pickup): void {
    p.active = false;
    p.object.visible = false;
  }

  /** 0..1, começa a subir depois da janela inicial fácil. */
  private get difficulty(): number {
    const { graceSeconds, fullSeconds } = CONFIG.difficulty;
    const t = clamp((this.elapsed - graceSeconds) / (fullSeconds - graceSeconds), 0, 1);
    return t * t * (3 - 2 * t);
  }

  /** 0..1, segunda fase: depois da densidade máxima os padrões continuam piorando. */
  private get late(): number {
    const { fullSeconds, lateSeconds } = CONFIG.difficulty;
    return clamp((this.elapsed - fullSeconds) / (lateSeconds - fullSeconds), 0, 1);
  }

  private baseSpeed(): number {
    return baseSpeedAt(this.elapsed);
  }

  /** Distância até a próxima onda. `roomy` = há uma onda de pulo em uma das pontas: precisa caber um pulo inteiro. */
  private computeGap(roomy = false): number {
    const { rowGapStart, rowGapEnd, rowGapLate, jumpRowGapMult, jumpRowGapMin } = CONFIG.difficulty;
    const base = lerp(rowGapStart, rowGapEnd, this.difficulty) - this.late * (rowGapEnd - rowGapLate);
    let seconds = base * (0.9 + Math.random() * 0.25);
    if (roomy) seconds = Math.max(seconds * jumpRowGapMult, jumpRowGapMin);
    return this.baseSpeed() * seconds;
  }

  // -------------------------------------------------------------------------
  // Gerador de ondas (sempre deixa caminho navegável)
  // -------------------------------------------------------------------------

  private acquire(kind: ObstacleKind): Obstacle | null {
    for (const o of this.obstacles) if (!o.active && o.kind === kind) return o;
    return null;
  }

  private acquirePickup(kind: PickupKind): Pickup | null {
    for (const p of this.pickups) if (!p.active && p.kind === kind) return p;
    return null;
  }

  private placeObstacle(kind: ObstacleKind, laneMin: number, laneMax: number, z: number): void {
    const o = this.acquire(kind);
    if (!o) return;
    o.active = true;
    o.passed = false;
    o.laneMin = laneMin;
    o.laneMax = laneMax;
    o.x = laneToX((laneMin + laneMax) / 2);
    o.z = z;
    o.prevZ = z;
    o.object.position.set(o.x, 0, z);
    o.object.visible = true;

    if (kind === 'barrier' || kind === 'fence') {
      const lanes = laneMax - laneMin + 1;
      const width = lanes * CONFIG.lanes.width - 0.7;
      const half = width / 2;
      o.halfWidth = half - 0.1;
      const g = o.object;
      g.getObjectByName('postL')!.position.x = -half;
      g.getObjectByName('postR')!.position.x = half;
      g.getObjectByName('capL')!.position.x = -half;
      g.getObjectByName('capR')!.position.x = half;
      g.getObjectByName('sheet')!.scale.x = width;
      g.getObjectByName('railTop')!.scale.x = width;
      g.getObjectByName('railBottom')!.scale.x = width;
      g.getObjectByName('decal')!.scale.set(width + 2.2, 1, 3.6);
    }
  }

  private placePickup(kind: PickupKind, lane: number, z: number, y: number = RING_Y): void {
    const p = this.acquirePickup(kind);
    if (!p) return;
    p.active = true;
    p.x = laneToX(lane);
    p.y = kind === 'ring' ? y : y + 0.15;
    p.z = z;
    p.prevZ = z;
    p.object.position.set(p.x, p.y, z);
    p.object.scale.setScalar(1);
    p.object.visible = true;
  }

  /** Decide se a próxima onda obriga a pular (nunca duas seguidas, nunca na janela inicial). */
  private rollJumpRow(): boolean {
    if (this.elapsed < CONFIG.difficulty.graceSeconds || this.prevJumpRow || this.nextJumpRow) return false;
    return Math.random() < 0.04 + this.difficulty * 0.13 + this.late * 0.13;
  }

  /**
   * Gera uma onda em `z`. Garantias de justiça:
   * - onda normal: a faixa do caminho (`pathLane`) fica totalmente livre;
   * - onda de pulo: a faixa do caminho só tem obstáculo baixo (pulável) e a onda seguinte nunca é de pulo;
   * - o caminho anda no máximo 2 faixas por onda e nunca atravessa uma plataforma;
   * - plataformas só nascem nas faixas ±2 e ±1 (nesta última a faixa de fora vira corredor sem obstáculo alto).
   */
  private spawnRow(z: number, gapBefore: number, gapAfter: number, jumpRow: boolean, hasShield: boolean): void {
    const d = this.difficulty;
    const late = this.late;
    const pf = CONFIG.platform;
    const grace = this.elapsed < CONFIG.difficulty.graceSeconds;
    const lanes = CONFIG.lanes.indices;
    const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

    // --- plataformas em andamento: faixa bloqueada, corredor externo e zona de pouso ---
    const platLane = new Set<number>();
    const corridor = new Set<number>();
    const keepClear = new Set<number>();
    const landing = Math.max(pf.landingClear, this.baseSpeed() * 0.55);
    for (let i = this.genPlatforms.length - 1; i >= 0; i--) {
      const g = this.genPlatforms[i];
      g.spanLeft -= gapBefore;
      if (g.spanLeft > -6) {
        platLane.add(g.lane);
        if (Math.abs(g.lane) === 1) corridor.add(g.lane * 2);
      } else if (g.spanLeft > -6 - landing) {
        // zona de pouso: a faixa da plataforma e o corredor externo seguem sem obstáculos
        keepClear.add(g.lane);
        if (Math.abs(g.lane) === 1) keepClear.add(g.lane * 2);
      } else {
        this.genPlatforms.splice(i, 1);
      }
    }
    this.platformCooldown -= gapBefore;

    // --- nova plataforma (decidida antes dos obstáculos: a entrada fica limpa) ---
    let newPlat: number | null = null;
    if (!grace && this.elapsed >= pf.firstAfter && this.platformCooldown <= 0 && this.genPlatforms.length < 2) {
      const options = [-2, 2, -1, 1].filter((l) => {
        if (l === this.pathLane || platLane.has(l) || corridor.has(l) || keepClear.has(l)) return false;
        if (Math.abs(l) === 1) {
          // divide a pista: só se o caminho garantido estiver do lado de dentro e não houver outra ativa
          if (this.genPlatforms.length > 0 || this.pathLane * l > 0) return false;
        }
        return true;
      });
      if (options.length > 0 && Math.random() < 0.6) {
        const lane = pick(options);
        const length = Math.round(lerp(pf.minLength, pf.maxLength, Math.random()));
        const hasRamp = Math.random() < pf.rampChance - late * 0.2;
        const lead = 12;
        if (this.placePlatform(lane, z - lead, length, hasRamp)) {
          newPlat = lane;
          this.genPlatforms.push({ lane, spanLeft: lead + length });
          keepClear.add(lane);
          if (Math.abs(lane) === 1) corridor.add(lane * 2);
          this.platformCooldown = length + lerp(pf.cooldownMax, pf.cooldownMin, d) * (0.7 + Math.random() * 0.6);
        }
      }
    }

    // --- caminho garantido ---
    const allowed = lanes.filter((l) => !platLane.has(l) && !corridor.has(l));
    if (!allowed.includes(this.pathLane)) {
      this.pathLane = allowed.reduce((a, b) => (Math.abs(b - this.pathLane) < Math.abs(a - this.pathLane) ? b : a));
    }
    const maxStep = grace ? 1 : 2;
    const steps = allowed.filter((l) => Math.abs(l - this.pathLane) <= maxStep && l !== newPlat);
    if (steps.length > 0 && Math.random() > 0.2) this.pathLane = pick(steps);

    // --- conteúdo da onda ---
    const kinds = new Map<number, LaneKind>();
    const placeable = lanes.filter((l) => !platLane.has(l) && !keepClear.has(l));

    if (jumpRow) {
      const highChance = 0.18 + late * 0.27;
      for (const l of placeable) {
        const mustStayLow = l === this.pathLane || corridor.has(l);
        kinds.set(l, !mustStayLow && Math.random() < highChance ? 'high' : 'low');
      }
    } else {
      const free = new Set<number>([this.pathLane]);
      const pool = placeable.filter((l) => !corridor.has(l));
      const wantFree = grace || d < 0.3 ? 2 : Math.random() < 0.62 - d * 0.32 - late * 0.22 ? 2 : 1;
      const minFree = Math.min(wantFree, pool.length);
      let guard = 0;
      while (free.size < minFree && guard++ < 20) free.add(pick(pool));

      const candidates = pool.filter((l) => !free.has(l)).sort(() => Math.random() - 0.5);
      let count = grace ? 1 : 1 + Math.floor(Math.random() * (1.3 + d * 2.7 + late * 1.2));
      count = Math.min(count, candidates.length);
      const lowChance = grace ? 0.25 : 0.34;
      for (let i = 0; i < count; i++) kinds.set(candidates[i], Math.random() < lowChance ? 'low' : 'high');
    }
    // --- transforma faixas contíguas do mesmo tipo em obstáculos ---
    let i = 0;
    while (i < lanes.length) {
      const kind = kinds.get(lanes[i]);
      if (!kind) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < lanes.length && kinds.get(lanes[j + 1]) === kind) j++;
      const from = lanes[i];
      const to = lanes[j];
      const run = j - i + 1;

      if (kind === 'low') {
        if (run >= 2 || Math.random() < 0.3) this.placeObstacle('fence', from, to, z);
        else this.placeObstacle('debris', from, from, z);
      } else {
        let start = from;
        if (run >= 2 && !grace && Math.random() < 0.3 + d * 0.3) {
          const len = Math.min(run, Math.random() < 0.5 ? 2 : 3);
          this.placeObstacle('barrier', from, from + len - 1, z);
          start = from + len;
        }
        for (let l = start; l <= to; l++) this.placeObstacle('pillar', l, l, z);
      }
      i = j + 1;
    }

    // --- coletáveis ---
    const ringLanes = allowed.filter((l) => l !== newPlat);
    if (jumpRow) {
      // arco de anéis por cima da cerca, na faixa do caminho
      const span = this.baseSpeed() * 0.11;
      for (let k = -2; k <= 2; k++) {
        const arc = 1 - (k / 2) * (k / 2);
        this.placePickup('ring', this.pathLane, z + k * span, RING_Y + arc * 2.5);
      }
    } else if (!grace && Math.random() < 0.28) {
      // anel "no fio da navalha": na faixa livre, alinhado com a onda
      this.placePickup('ring', this.pathLane, z);
    }

    // conteúdo do intervalo até a próxima onda
    const mid = z - gapAfter * 0.5;
    if (this.shieldTimer <= 0 && !hasShield && ringLanes.length > 0) {
      this.placePickup('shield', pick(ringLanes), mid);
      this.shieldTimer = lerp(CONFIG.shield.intervalMin, CONFIG.shield.intervalMax, Math.random());
    } else if (ringLanes.length > 0 && Math.random() < 0.72) {
      const lane = ringLanes.includes(this.pathLane) && Math.random() < 0.6 ? this.pathLane : pick(ringLanes);
      const n = 3 + Math.floor(Math.random() * 3);
      const spacing = Math.min(6, (gapAfter * 0.6) / n);
      for (let k = 0; k < n; k++) this.placePickup('ring', lane, mid + (k - (n - 1) / 2) * spacing);
    }
  }

  // -------------------------------------------------------------------------
  // Efeitos
  // -------------------------------------------------------------------------

  /** Quebra um obstáculo (turbo / escudo) com partículas. */
  smashObstacle(o: Obstacle): void {
    if (!o.active) return;
    const energy = o.kind === 'barrier' || o.kind === 'fence';
    const amber = o.kind === 'fence';
    const spread = o.halfWidth;
    const n = energy ? 46 : 34;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 5 + Math.random() * 20;
      if (energy) {
        this.fx.glow.emit({
          x: o.x + (Math.random() - 0.5) * spread * 2,
          y: 0.5 + Math.random() * 4,
          z: o.z,
          vx: Math.cos(a) * sp,
          vy: Math.random() * 12,
          vz: Math.sin(a) * sp * 0.4 - 12,
          life: 0.35 + Math.random() * 0.5,
          size: 0.5 + Math.random() * 0.6,
          r: 3,
          g: amber ? 1.9 : 0.4,
          b: amber ? 0.3 : 1.4,
          gravity: 10,
          worldBound: 0.6,
        });
      } else {
        const shade = o.kind === 'pillar' ? 0.07 + Math.random() * 0.08 : 0.04 + Math.random() * 0.05;
        this.fx.dust.emit({
          x: o.x + (Math.random() - 0.5) * spread * 1.6,
          y: 0.4 + Math.random() * 4,
          z: o.z + (Math.random() - 0.5) * 1.5,
          vx: Math.cos(a) * sp,
          vy: 4 + Math.random() * 16,
          vz: Math.sin(a) * sp * 0.5 - 18,
          life: 0.7 + Math.random() * 0.7,
          size: 0.7 + Math.random() * 1.3,
          sizeEnd: 0.4,
          r: shade * 2.2,
          g: shade * 1.1,
          b: shade * 0.7,
          alpha: 1,
          gravity: 30,
          worldBound: 0.75,
          floor: 0.1,
        });
      }
    }
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 10 + Math.random() * 22;
      this.fx.glow.emit({
        x: o.x,
        y: 1.2 + Math.random() * 1.5,
        z: o.z,
        vx: Math.cos(a) * sp,
        vy: Math.random() * 14,
        vz: Math.sin(a) * sp * 0.4 - 10,
        life: 0.25 + Math.random() * 0.35,
        size: 0.35,
        r: 3,
        g: 1.8,
        b: 0.6,
        gravity: 16,
        worldBound: 0.5,
      });
    }
    this.release(o);
  }

  /** Coleta um pickup com rajada de partículas. */
  collectPickup(p: Pickup): void {
    if (!p.active) return;
    const shield = p.kind === 'shield';
    const n = shield ? 34 : 12;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = shield ? 6 + Math.random() * 14 : 4 + Math.random() * 8;
      this.fx.glow.emit({
        x: p.x,
        y: p.object.position.y,
        z: p.z,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        vz: -6 + Math.random() * 4,
        life: 0.25 + Math.random() * 0.3,
        size: shield ? 0.55 : 0.4,
        r: shield ? 0.5 : 3,
        g: shield ? 2.6 : 2.1,
        b: shield ? 3 : 0.5,
        drag: 2,
        worldBound: 0.2,
      });
    }
    this.releasePickup(p);
  }

  // -------------------------------------------------------------------------
  // Update
  // -------------------------------------------------------------------------

  private resetStreak(i: number, anywhere: boolean): void {
    const d = this.streakData;
    const side = Math.random() < 0.5 ? -1 : 1;
    // concentra nas laterais para não poluir a leitura da pista
    d[i * 4] = Math.random() < 0.75 ? side * (7 + Math.random() * 9) : (Math.random() - 0.5) * 14;
    d[i * 4 + 1] = 0.4 + Math.random() * 8;
    d[i * 4 + 2] = anywhere ? -220 + Math.random() * 240 : -220 - Math.random() * 40;
    d[i * 4 + 3] = 0.7 + Math.random() * 0.8;
  }

  private updateStreaks(dt: number, speed: number, overdrive: number): void {
    const d = this.streakData;
    const attr = this.streaks.geometry.attributes.position as THREE.BufferAttribute;
    const len = speed * 0.05 * (1 + overdrive * 1.4);
    for (let i = 0; i < STREAK_COUNT; i++) {
      d[i * 4 + 2] += speed * dt * (1.15 + d[i * 4 + 3] * 0.2);
      if (d[i * 4 + 2] > 24) this.resetStreak(i, false);
      const x = d[i * 4];
      const y = d[i * 4 + 1];
      const z = d[i * 4 + 2];
      attr.setXYZ(i * 2, x, y, z);
      attr.setXYZ(i * 2 + 1, x, y, z - len * d[i * 4 + 3]);
    }
    attr.needsUpdate = true;
    const norm = clamp((speed - CONFIG.speed.menu) / (CONFIG.speed.max - CONFIG.speed.menu), 0, 1.6);
    this.streakMat.opacity = 0.06 + norm * 0.16 + overdrive * 0.4;
    this.streakMat.color.setRGB(lerp(1, 0.45, overdrive), lerp(0.88, 0.95, overdrive), lerp(0.7, 1, overdrive));
  }

  update(dt: number, f: WorldFrame): void {
    this.time += dt;
    const dz = f.speed * dt;

    // chão: textura rola no sentido do movimento
    this.groundTex.offset.y = (this.groundTex.offset.y + dz / CONFIG.world.groundTile) % 1;
    this.barrierTex.offset.y = (this.time * 1.7) % 1;
    this.barrierTex.offset.x = (this.time * 0.23) % 1;

    // paredes recicláveis
    const total = CONFIG.world.chunkCount * CONFIG.world.chunkLength;
    for (const c of this.chunks) {
      c.mesh.position.z += dz;
      if (c.mesh.position.z > 150) c.mesh.position.z -= total;
    }

    // arcos ocasionais
    this.archCountdown -= dz;
    for (const a of this.arches) {
      if (a.active) {
        a.mesh.position.z += dz;
        if (a.mesh.position.z > 60) {
          a.active = false;
          a.mesh.visible = false;
        }
      } else if (this.archCountdown <= 0) {
        a.active = true;
        a.mesh.visible = true;
        a.mesh.position.set((Math.random() - 0.5) * 1.5, 0, -CONFIG.world.spawnZ - 80);
        this.archCountdown = 520 + Math.random() * 640;
      }
    }

    this.updateStreaks(dt, f.speed, f.overdrive);

    // pulsos dos materiais de perigo
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 7);
    this.hazardMat.opacity = 0.7 + pulse * 0.3;
    this.barrierHazardMat.opacity = 0.7 + pulse * 0.3;
    this.fenceHazardMat.opacity = 0.7 + pulse * 0.3;
    this.fenceSheetMat.opacity = 0.75 + 0.2 * Math.sin(this.time * 23) * Math.sin(this.time * 5.3);
    this.sheetMat.opacity = 0.7 + 0.25 * Math.sin(this.time * 31) * Math.sin(this.time * 7.7);

    // obstáculos
    for (const o of this.obstacles) {
      if (!o.active) continue;
      o.prevZ = o.z;
      o.z += dz;
      if (o.z > CONFIG.world.despawnZ) {
        this.release(o);
        continue;
      }
      o.object.position.z = o.z;
      if (o.kind === 'debris') {
        const ember = o.object.getObjectByName('ember');
        if (ember) ember.scale.setScalar(1.9 + Math.random() * 0.9);
      }
    }

    // plataformas elevadas
    for (const p of this.platforms) {
      if (!p.active) continue;
      p.zNear += dz;
      if (p.zNear - p.length > CONFIG.world.despawnZ) {
        p.active = false;
        p.riding = false;
        p.object.visible = false;
        continue;
      }
      p.object.position.z = p.zNear;
    }

    // coletáveis
    for (const p of this.pickups) {
      if (!p.active) continue;
      p.prevZ = p.z;
      p.z += dz;
      if (p.z > CONFIG.world.despawnZ) {
        this.releasePickup(p);
        continue;
      }
      p.object.position.z = p.z;
      if (p.kind === 'ring') {
        p.object.rotation.y = this.time * 3.2 + p.phase;
        p.object.position.y = p.y + Math.sin(this.time * 3 + p.phase) * 0.12;
      } else {
        p.object.rotation.y = this.time * 1.6;
        p.object.rotation.x = this.time * 0.9;
        p.object.position.y = p.y + Math.sin(this.time * 2.4) * 0.25;
      }
    }

    // gerador de ondas
    if (f.spawn) {
      this.elapsed = f.elapsed;
      this.shieldTimer -= dt;
      this.rowZ += dz;
      let guard = 0;
      while (this.rowZ - this.pendingGap >= -CONFIG.world.spawnZ && guard++ < 40) {
        const gapBefore = this.pendingGap;
        const z = this.rowZ - gapBefore;
        // a onda de pulo é sorteada com uma de antecedência: ganha folga antes e depois
        const jumpRow = this.nextJumpRow;
        this.nextJumpRow = false;
        this.prevJumpRow = jumpRow;
        this.nextJumpRow = this.rollJumpRow();
        const roomy = jumpRow || this.nextJumpRow;
        const gapAfter = this.computeGap(roomy);
        this.spawnRow(z, gapBefore, gapAfter, jumpRow, f.hasShield);
        this.rowZ = z;
        this.pendingGap = gapAfter;
      }
    }
  }
}
