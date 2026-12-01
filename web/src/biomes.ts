import * as THREE from 'three';
import { CONFIG } from './config';
import { displaceRadial, jitter, merge, mulberry32, paintFlat, paintStrata, paintWith, palette } from './procgen';

/**
 * Biomas (cenários): paletas de dia/noite, textura procedural do chão, cenário lateral reciclável
 * e pano de fundo distante. Tudo gerado em código; o mundo só troca/mescla o que este módulo produz.
 */

export type BiomeId = 'canyon' | 'desert' | 'forest' | 'moon' | 'lava' | 'ship' | 'snow';
export const BIOME_IDS: readonly BiomeId[] = ['canyon', 'desert', 'forest', 'moon', 'lava', 'ship', 'snow'];

export type Ambient = 'none' | 'dust' | 'pollen' | 'embers' | 'snow';

export const SUN_DIR = new THREE.Vector3(-0.26, 0.17, -1).normalize();

// ---------------------------------------------------------------------------
// Paletas (céu, neblina e luzes)
// ---------------------------------------------------------------------------

export interface Palette {
  top: THREE.Color;
  mid: THREE.Color;
  horizon: THREE.Color;
  /** Disco do sol/lua (já com intensidade). */
  sunDisc: THREE.Color;
  /** Halo atmosférico em volta do disco (0 = vácuo/ambiente fechado). */
  halo: number;
  stars: number;
  fog: THREE.Color;
  fogDensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiI: number;
  sun: THREE.Color;
  sunI: number;
  fill: THREE.Color;
  fillI: number;
  /** Intensidade dos reflexos de ambiente. */
  env: number;
  /** Auto-iluminação do chão (lava, luzes do piso, luar). */
  glow: number;
}

interface PaletteSpec {
  sky: [top: number, mid: number, horizon: number];
  disc: [color: number, intensity: number, halo?: number];
  stars: number;
  fog: [color: number, density: number];
  hemi: [sky: number, ground: number, intensity: number];
  sun: [color: number, intensity: number];
  fill: [color: number, intensity: number];
  env: number;
  glow: number;
}

function pal(s: PaletteSpec): Palette {
  return {
    top: new THREE.Color(s.sky[0]),
    mid: new THREE.Color(s.sky[1]),
    horizon: new THREE.Color(s.sky[2]),
    sunDisc: new THREE.Color(s.disc[0]).multiplyScalar(s.disc[1]),
    halo: s.disc[2] ?? 1,
    stars: s.stars,
    fog: new THREE.Color(s.fog[0]),
    fogDensity: s.fog[1],
    hemiSky: new THREE.Color(s.hemi[0]),
    hemiGround: new THREE.Color(s.hemi[1]),
    hemiI: s.hemi[2],
    sun: new THREE.Color(s.sun[0]),
    sunI: s.sun[1],
    fill: new THREE.Color(s.fill[0]),
    fillI: s.fill[1],
    env: s.env,
    glow: s.glow,
  };
}

export function emptyPalette(): Palette {
  return pal({
    sky: [0, 0, 0],
    disc: [0, 0],
    stars: 0,
    fog: [0, 0.005],
    hemi: [0, 0, 0],
    sun: [0, 0],
    fill: [0, 0],
    env: 0,
    glow: 0,
  });
}

export function mixPalette(out: Palette, a: Palette, b: Palette, t: number): Palette {
  out.top.lerpColors(a.top, b.top, t);
  out.mid.lerpColors(a.mid, b.mid, t);
  out.horizon.lerpColors(a.horizon, b.horizon, t);
  out.sunDisc.lerpColors(a.sunDisc, b.sunDisc, t);
  out.fog.lerpColors(a.fog, b.fog, t);
  out.hemiSky.lerpColors(a.hemiSky, b.hemiSky, t);
  out.hemiGround.lerpColors(a.hemiGround, b.hemiGround, t);
  out.sun.lerpColors(a.sun, b.sun, t);
  out.fill.lerpColors(a.fill, b.fill, t);
  const k = 1 - t;
  out.stars = a.stars * k + b.stars * t;
  out.halo = a.halo * k + b.halo * t;
  out.fogDensity = a.fogDensity * k + b.fogDensity * t;
  out.hemiI = a.hemiI * k + b.hemiI * t;
  out.sunI = a.sunI * k + b.sunI * t;
  out.fillI = a.fillI * k + b.fillI * t;
  out.env = a.env * k + b.env * t;
  out.glow = a.glow * k + b.glow * t;
  return out;
}

// ---------------------------------------------------------------------------
// Definições
// ---------------------------------------------------------------------------

export interface BiomeDef {
  id: BiomeId;
  /** Nome exibido ao entrar no setor. */
  label: string;
  day: Palette;
  night: Palette;
  /** Chão além da faixa texturizada. */
  outer: THREE.Color;
  /** Tinta dos pilares (a geometria é em tons neutros). */
  pillar: THREE.Color;
  pillarGlow: THREE.Color;
  /** Corpo das plataformas elevadas. */
  structure: THREE.Color;
  /** Cor dos riscos de vento. */
  streak: THREE.Color;
  /** Poeira levantada pelo pod (linear). */
  dust: THREE.Color;
  /** Arcos de pedra por cima da pista. */
  arches: boolean;
  ambient: Ambient;
}

const def = (
  id: BiomeId,
  label: string,
  day: PaletteSpec,
  night: PaletteSpec,
  look: {
    outer: number;
    pillar: number;
    pillarGlow?: number;
    structure: number;
    streak: number;
    dust: [number, number, number];
    arches?: boolean;
    ambient?: Ambient;
  },
): BiomeDef => ({
  id,
  label,
  day: pal(day),
  night: pal(night),
  outer: new THREE.Color(look.outer),
  pillar: new THREE.Color(look.pillar),
  pillarGlow: new THREE.Color(look.pillarGlow ?? 0x000000),
  structure: new THREE.Color(look.structure),
  streak: new THREE.Color(look.streak),
  dust: new THREE.Color().setRGB(look.dust[0], look.dust[1], look.dust[2]),
  arches: look.arches ?? false,
  ambient: look.ambient ?? 'none',
});

export const BIOMES: Record<BiomeId, BiomeDef> = {
  canyon: def(
    'canyon',
    'Cânion',
    {
      sky: [0x33123a, 0xc4472a, 0xe58a4c],
      disc: [0xffd9a0, 1],
      stars: 0,
      fog: [0xe58a4c, 0.0048],
      hemi: [0xffc9a0, 0x6a3320, 1.25],
      sun: [0xffc27a, 2.4],
      fill: [0xb9a4ff, 0.9],
      env: 0.9,
      glow: 0,
    },
    {
      sky: [0x04051a, 0x171a48, 0x4a2c5a],
      disc: [0xcfd8ff, 0.7],
      stars: 1,
      fog: [0x33264e, 0.0048],
      hemi: [0x8f9ce6, 0x35202a, 0.95],
      sun: [0xa6b8ff, 1.25],
      fill: [0x7a66c0, 0.6],
      env: 0.5,
      glow: 0.16,
    },
    {
      outer: 0x7d3b1e,
      pillar: 0x7a3d24,
      structure: 0x4a2b20,
      streak: 0xffe2b8,
      dust: [0.72, 0.36, 0.16],
      arches: true,
      ambient: 'dust',
    },
  ),
  desert: def(
    'desert',
    'Deserto',
    {
      sky: [0x2c6cc2, 0x76a9e2, 0xd3e2ef],
      disc: [0xfff4d8, 0.8, 0.6],
      stars: 0,
      fog: [0xc6d4e2, 0.0042],
      hemi: [0xd2e4ff, 0x8a7355, 1.1],
      sun: [0xfff0d0, 2.1],
      fill: [0xa8c0ff, 0.6],
      env: 0.9,
      glow: 0,
    },
    {
      sky: [0x02060f, 0x0c1a3a, 0x2a3856],
      disc: [0xdfe6ff, 0.8],
      stars: 1,
      fog: [0x1f2b46, 0.0042],
      hemi: [0x94aae6, 0x2c2826, 0.95],
      sun: [0xacc2ff, 1.25],
      fill: [0x5f70a8, 0.55],
      env: 0.5,
      glow: 0.14,
    },
    { outer: 0xc4a880, pillar: 0x8a7256, structure: 0x5c4a38, streak: 0xfff2dc, dust: [0.8, 0.68, 0.5], ambient: 'dust' },
  ),
  forest: def(
    'forest',
    'Floresta',
    {
      sky: [0x5c8c58, 0xa9d09b, 0xdcefcb],
      disc: [0xfff6c8, 0.5],
      stars: 0,
      fog: [0x9cc497, 0.0056],
      hemi: [0xd8f2c2, 0x3a2a18, 1.2],
      sun: [0xfff0b8, 1.5],
      fill: [0x9fd0a0, 0.6],
      env: 0.8,
      glow: 0,
    },
    {
      sky: [0x020809, 0x09231e, 0x194034],
      disc: [0xcfeee0, 0.5],
      stars: 0.6,
      fog: [0x102a25, 0.0056],
      hemi: [0x78bca8, 0x121c12, 0.9],
      sun: [0x94d8c6, 1.0],
      fill: [0x3f8472, 0.5],
      env: 0.45,
      glow: 0.14,
    },
    { outer: 0x213f1b, pillar: 0x6e3a20, structure: 0x3c2a1c, streak: 0xe6ffd2, dust: [0.5, 0.3, 0.16], ambient: 'pollen' },
  ),
  moon: def(
    'moon',
    'Lua',
    {
      sky: [0x000000, 0x000001, 0x040508],
      disc: [0xffffff, 0.9, 0.05],
      stars: 1,
      fog: [0x000000, 0.0036],
      hemi: [0x8c919c, 0x30323a, 0.55],
      sun: [0xffffff, 2.9],
      fill: [0x6f86c0, 0.55],
      env: 0.5,
      glow: 0.04,
    },
    {
      sky: [0x000000, 0x000001, 0x020308],
      disc: [0xbfd0ff, 0.3, 0.06],
      stars: 1.25,
      fog: [0x000002, 0.0036],
      hemi: [0x6474a6, 0x191a22, 0.7],
      sun: [0x94aaff, 1.1],
      fill: [0x4f70c8, 0.8],
      env: 0.4,
      glow: 0.16,
    },
    { outer: 0x77787c, pillar: 0x6a6c74, structure: 0x3c3e46, streak: 0xe8ecf4, dust: [0.5, 0.5, 0.53] },
  ),
  lava: def(
    'lava',
    'Lava',
    {
      sky: [0x180809, 0x4c1510, 0xc4461b],
      disc: [0xff7a30, 0.6],
      stars: 0,
      fog: [0x5c1d11, 0.0052],
      hemi: [0x8c4c3c, 0xff5a1a, 1.1],
      sun: [0xff9a5a, 1.3],
      fill: [0xff6a3a, 0.6],
      env: 0.7,
      glow: 1.15,
    },
    {
      sky: [0x040202, 0x200807, 0x7c2409],
      disc: [0xff6a30, 0.25],
      stars: 0.25,
      fog: [0x2c0d07, 0.0052],
      hemi: [0x4e2c2c, 0xff4a10, 1.0],
      sun: [0xff7a4a, 0.55],
      fill: [0xc8441c, 0.55],
      env: 0.45,
      glow: 1.35,
    },
    {
      outer: 0x2a0e08,
      pillar: 0x5e4a46,
      pillarGlow: 0x2e0b02,
      structure: 0x2c1c1a,
      streak: 0xffb070,
      dust: [0.22, 0.12, 0.1],
      ambient: 'embers',
    },
  ),
  ship: def(
    'ship',
    'Nave',
    {
      sky: [0xcfd8e2, 0xbcc7d3, 0xaab6c4],
      disc: [0xffffff, 0, 0],
      stars: 0,
      fog: [0xaab6c4, 0.0046],
      hemi: [0xf4f8ff, 0x7c8794, 0.9],
      sun: [0xffffff, 0.55],
      fill: [0xdfe8ff, 0.6],
      env: 0.9,
      glow: 0.45,
    },
    {
      sky: [0x1a1f2a, 0x1c222e, 0x20262f],
      disc: [0xffffff, 0, 0],
      stars: 0,
      fog: [0x1c222e, 0.0046],
      hemi: [0x8090b4, 0x32363e, 0.7],
      sun: [0xa0b2d4, 0.45],
      fill: [0xff4a4a, 0.5],
      env: 0.45,
      glow: 0.65,
    },
    { outer: 0x555c65, pillar: 0x6c7682, structure: 0x59616b, streak: 0xbfefff, dust: [0.55, 0.6, 0.66] },
  ),
  snow: def(
    'snow',
    'Neve',
    {
      sky: [0x6c9cd6, 0xb6d4ef, 0xe9f3fb],
      disc: [0xffffff, 0.55, 0.5],
      stars: 0,
      fog: [0xd5e5f3, 0.0052],
      hemi: [0xe6f2ff, 0x8fa8c8, 0.95],
      sun: [0xfff6e8, 1.5],
      fill: [0xa8c8ff, 0.55],
      env: 0.85,
      glow: 0,
    },
    {
      sky: [0x030918, 0x10244c, 0x2c4c7a],
      disc: [0xe6eeff, 0.9],
      stars: 1,
      fog: [0x1b3254, 0.0052],
      hemi: [0x92b2ea, 0x26364f, 0.85],
      sun: [0xaac6ff, 1.1],
      fill: [0x5c7cc2, 0.55],
      env: 0.5,
      glow: 0.15,
    },
    { outer: 0xd2e2f2, pillar: 0x4a7cae, structure: 0x3d5878, streak: 0xffffff, dust: [0.92, 0.95, 1], ambient: 'snow' },
  ),
};

// ---------------------------------------------------------------------------
// Textura do chão (Canvas 2D offscreen)
// ---------------------------------------------------------------------------

const S = 1024;

interface GroundGeo {
  /** Pixels por unidade de mundo. */
  ppu: number;
  laneW: number;
  cx: number;
  /** Distância (px) do centro até a borda da pista. */
  edge: number;
}

interface LaneStyle {
  dash: string;
  dashShadow: string;
  edge: string;
  edgeShadow: string;
}

type Ctx = CanvasRenderingContext2D;
type Rng = () => number;

/** Chama `draw` com os deslocamentos em Y necessários para a textura emendar sem costura. */
function wrapY(draw: (dy: number) => void): void {
  draw(-S);
  draw(0);
  draw(S);
}

function grain(ctx: Ctx, rng: Rng, n: number, light: string, dark: string, alpha = 0.1): void {
  for (let i = 0; i < n; i++) {
    const a = (0.4 + rng() * 0.6) * alpha;
    ctx.fillStyle = rng() < 0.5 ? `rgba(${light},${a})` : `rgba(${dark},${a})`;
    const s = 1 + rng() * 2.5;
    ctx.fillRect(rng() * S, rng() * S, s, s);
  }
}

function drawLanes(ctx: Ctx, g: GroundGeo, style: LaneStyle): void {
  const dash = S / 8;
  for (let b = -2.5; b <= 2.5; b += 1) {
    const x = g.cx + b * g.laneW;
    if (Math.abs(b) === 2.5) {
      ctx.fillStyle = style.edgeShadow;
      ctx.fillRect(x - 5, 0, 10, S);
      ctx.fillStyle = style.edge;
      ctx.fillRect(x - 2, 0, 4, S);
    } else {
      for (let y = 0; y < S; y += dash) {
        ctx.fillStyle = style.dashShadow;
        ctx.fillRect(x - 3.5, y, 7, dash * 0.58);
        ctx.fillStyle = style.dash;
        ctx.fillRect(x - 1.5, y + 2, 3, dash * 0.58 - 4);
      }
    }
  }
}

function paintCanyon(ctx: Ctx, rng: Rng, g: GroundGeo): LaneStyle {
  const base = ctx.createLinearGradient(0, 0, S, 0);
  base.addColorStop(0, '#8a4524');
  base.addColorStop(0.3, '#b9713c');
  base.addColorStop(0.5, '#d39a5c');
  base.addColorStop(0.7, '#b9713c');
  base.addColorStop(1, '#8a4524');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);
  grain(ctx, rng, 16000, '255,226,170', '70,28,10', 0.15);

  // ondulações transversais (dão a leitura de velocidade)
  for (let i = 0; i < 30; i++) {
    const y0 = rng() * S;
    const amp = 3 + rng() * 9;
    const freq = 0.004 + rng() * 0.012;
    const phase = rng() * 10;
    const thick = 2 + rng() * 5;
    const dark = `rgba(74,30,12,${0.1 + rng() * 0.14})`;
    const light = `rgba(255,224,170,${0.08 + rng() * 0.1})`;
    wrapY((dy) => {
      for (const [off, width, color] of [
        [0, thick, dark],
        [thick * 0.9, 1.5, light],
      ] as const) {
        ctx.beginPath();
        for (let x = 0; x <= S; x += 16) {
          const y = y0 + dy + off + Math.sin(x * freq + phase) * amp;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.stroke();
      }
    });
  }

  // riscos longitudinais de areia/poeira
  for (let i = 0; i < 520; i++) {
    const x = rng() < 0.7 ? g.cx + (rng() - 0.5) * g.laneW * 5.6 : rng() * S;
    const y = rng() * S;
    const len = 50 + rng() * 380;
    const w = 1 + rng() * 2.6;
    ctx.fillStyle =
      rng() < 0.55 ? `rgba(255,232,180,${0.05 + rng() * 0.16})` : `rgba(80,32,12,${0.06 + rng() * 0.16})`;
    ctx.fillRect(x, y, w, len);
    if (y + len > S) ctx.fillRect(x, y - S, w, len);
  }

  ctx.fillStyle = 'rgba(60,20,8,0.26)';
  ctx.fillRect(0, 0, g.cx - g.edge, S);
  ctx.fillRect(g.cx + g.edge, 0, S, S);
  return {
    dash: 'rgba(255,238,196,0.62)',
    dashShadow: 'rgba(50,18,8,0.4)',
    edge: 'rgba(255,196,110,0.75)',
    edgeShadow: 'rgba(40,14,6,0.55)',
  };
}

/** Lama seca rachada em polígonos (playa). */
function paintDesert(ctx: Ctx, rng: Rng, g: GroundGeo): LaneStyle {
  const base = ctx.createLinearGradient(0, 0, S, 0);
  base.addColorStop(0, '#c2a67d');
  base.addColorStop(0.5, '#d9c39c');
  base.addColorStop(1, '#c2a67d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);
  grain(ctx, rng, 9000, '255,244,220', '110,84,56', 0.12);

  const cols = 30;
  const rows = 30;
  const w = S / cols;
  const h = S / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = -1; c <= cols; c++) {
      const px = (c + (r % 2) * 0.5 + (rng() - 0.5) * 0.36) * w;
      const py = (r + 0.5 + (rng() - 0.5) * 0.36) * h;
      const pts: [number, number][] = [];
      for (let k = 0; k < 6; k++) {
        const a = ((k * 60 + 30 + (rng() - 0.5) * 22) * Math.PI) / 180;
        const rad = w * 0.6 * (0.86 + rng() * 0.24);
        pts.push([Math.cos(a) * rad, Math.sin(a) * rad]);
      }
      const tone = rng();
      const fill = tone < 0.5 ? `rgba(255,246,224,${tone * 0.2})` : `rgba(120,92,60,${(tone - 0.5) * 0.24})`;
      const stroke = `rgba(92,70,46,${0.4 + rng() * 0.25})`;
      const lw = 1.3 + rng() * 1.4;
      wrapY((dy) => {
        if (py + dy < -w || py + dy > S + w) return;
        ctx.beginPath();
        pts.forEach(([dx, dyy], k) => {
          if (k === 0) ctx.moveTo(px + dx, py + dy + dyy);
          else ctx.lineTo(px + dx, py + dy + dyy);
        });
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.lineWidth = lw;
        ctx.strokeStyle = stroke;
        ctx.stroke();
      });
    }
  }

  // trilhas claras (como as das pedras que "andam")
  for (let i = 0; i < 5; i++) {
    const x = rng() * S;
    ctx.fillStyle = 'rgba(255,248,230,0.16)';
    ctx.fillRect(x, 0, 5 + rng() * 6, S);
    ctx.fillStyle = 'rgba(100,78,52,0.14)';
    ctx.fillRect(x - 2, 0, 2, S);
  }
  ctx.fillStyle = 'rgba(110,84,54,0.12)';
  ctx.fillRect(0, 0, g.cx - g.edge, S);
  ctx.fillRect(g.cx + g.edge, 0, S, S);
  return {
    dash: 'rgba(255,252,240,0.7)',
    dashShadow: 'rgba(84,62,40,0.42)',
    edge: 'rgba(150,84,36,0.85)',
    edgeShadow: 'rgba(70,48,28,0.45)',
  };
}

/** Trilha de agulhas avermelhadas entre margens de musgo e samambaias. */
function paintForest(ctx: Ctx, rng: Rng, g: GroundGeo): LaneStyle {
  const l = (g.cx - g.edge) / S;
  const r = (g.cx + g.edge) / S;
  const base = ctx.createLinearGradient(0, 0, S, 0);
  base.addColorStop(0, '#1f3d1a');
  base.addColorStop(Math.max(0, l - 0.05), '#345a29');
  base.addColorStop(l + 0.015, '#7e4420');
  base.addColorStop(0.5, '#a65e2c');
  base.addColorStop(r - 0.015, '#7e4420');
  base.addColorStop(Math.min(1, r + 0.05), '#345a29');
  base.addColorStop(1, '#1f3d1a');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);

  // agulhas na trilha
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 12000; i++) {
    const x = g.cx + (rng() - 0.5) * g.edge * 2.05;
    const y = rng() * S;
    const a = rng() * Math.PI;
    const len = 3 + rng() * 7;
    ctx.strokeStyle = rng() < 0.55 ? `rgba(214,128,62,${0.14 + rng() * 0.2})` : `rgba(64,26,10,${0.14 + rng() * 0.2})`;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  // musgo e samambaias nas margens
  for (let i = 0; i < 3200; i++) {
    const side = rng() < 0.5 ? -1 : 1;
    const x = g.cx + side * (g.edge + rng() * (S / 2 - g.edge));
    const y = rng() * S;
    const rad = 2 + rng() * 6;
    ctx.fillStyle = rng() < 0.5 ? `rgba(126,196,84,${0.12 + rng() * 0.2})` : `rgba(12,36,10,${0.16 + rng() * 0.22})`;
    wrapY((dy) => {
      ctx.beginPath();
      ctx.arc(x, y + dy, rad, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  // luz filtrada pela copa
  for (let i = 0; i < 46; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const rad = 22 + rng() * 54;
    wrapY((dy) => {
      const spot = ctx.createRadialGradient(x, y + dy, 0, x, y + dy, rad);
      spot.addColorStop(0, 'rgba(255,242,176,0.16)');
      spot.addColorStop(1, 'rgba(255,242,176,0)');
      ctx.fillStyle = spot;
      ctx.fillRect(x - rad, y + dy - rad, rad * 2, rad * 2);
    });
  }
  return {
    dash: 'rgba(255,238,204,0.55)',
    dashShadow: 'rgba(48,20,8,0.45)',
    edge: 'rgba(158,214,110,0.7)',
    edgeShadow: 'rgba(14,34,12,0.6)',
  };
}

/** Regolito cinza com crateras. */
function paintMoon(ctx: Ctx, rng: Rng, g: GroundGeo): LaneStyle {
  ctx.fillStyle = '#8a8b8f';
  ctx.fillRect(0, 0, S, S);
  grain(ctx, rng, 15000, '235,235,240', '28,28,32', 0.2);

  for (let i = 0; i < 70; i++) {
    const rad = 5 + rng() * rng() * 46;
    const x = rng() * S;
    const y = rng() * S;
    wrapY((dy) => {
      const cy = y + dy;
      if (cy < -rad * 2 || cy > S + rad * 2) return;
      const bowl = ctx.createRadialGradient(x + rad * 0.25, cy + rad * 0.25, rad * 0.1, x, cy, rad);
      bowl.addColorStop(0, 'rgba(150,150,156,0.5)');
      bowl.addColorStop(0.8, 'rgba(52,52,58,0.5)');
      bowl.addColorStop(1, 'rgba(52,52,58,0)');
      ctx.fillStyle = bowl;
      ctx.beginPath();
      ctx.arc(x, cy, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = Math.max(1.2, rad * 0.16);
      ctx.strokeStyle = 'rgba(238,238,244,0.55)';
      ctx.beginPath();
      ctx.arc(x, cy, rad, 0.3, 2.6);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(18,18,22,0.55)';
      ctx.beginPath();
      ctx.arc(x, cy, rad, 3.5, 5.8);
      ctx.stroke();
    });
  }
  for (let i = 0; i < 500; i++) {
    const x = rng() * S;
    const y = rng() * S;
    ctx.fillStyle = 'rgba(24,24,28,0.4)';
    ctx.fillRect(x, y, 2.4, 2.4);
    ctx.fillStyle = 'rgba(236,236,242,0.4)';
    ctx.fillRect(x + 1.6, y + 1.6, 1.4, 1.4);
  }
  ctx.fillStyle = 'rgba(30,30,36,0.14)';
  ctx.fillRect(0, 0, g.cx - g.edge, S);
  ctx.fillRect(g.cx + g.edge, 0, S, S);
  return {
    dash: 'rgba(246,248,255,0.72)',
    dashShadow: 'rgba(18,18,24,0.5)',
    edge: 'rgba(240,240,248,0.8)',
    edgeShadow: 'rgba(16,16,22,0.55)',
  };
}

/** Basalto negro com fendas incandescentes e rios de lava nas margens. */
function paintLava(ctx: Ctx, rng: Rng, g: GroundGeo): LaneStyle {
  ctx.fillStyle = '#1b1312';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 900; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const rad = 6 + rng() * 22;
    ctx.fillStyle = rng() < 0.5 ? `rgba(62,42,38,${0.12 + rng() * 0.2})` : `rgba(0,0,0,${0.15 + rng() * 0.25})`;
    wrapY((dy) => {
      ctx.beginPath();
      ctx.ellipse(x, y + dy, rad, rad * (0.5 + rng() * 0.6), rng() * 3, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  grain(ctx, rng, 8000, '120,60,44', '0,0,0', 0.2);

  // rios de lava nas margens
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? 0 : g.cx + g.edge;
    const wRiver = g.cx - g.edge;
    const river = ctx.createLinearGradient(g.cx + side * g.edge, 0, side < 0 ? 0 : S, 0);
    river.addColorStop(0, '#3a0e04');
    river.addColorStop(0.12, '#e8410a');
    river.addColorStop(0.45, '#ffae22');
    river.addColorStop(0.8, '#ff5c0c');
    river.addColorStop(1, '#8a1c04');
    ctx.fillStyle = river;
    ctx.fillRect(x0, 0, wRiver, S);
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = `rgba(255,232,150,${0.12 + rng() * 0.3})`;
      const y = rng() * S;
      const len = 60 + rng() * 260;
      const x = x0 + rng() * wRiver;
      ctx.fillRect(x, y, 1.5 + rng() * 3, len);
      if (y + len > S) ctx.fillRect(x, y - S, 3, len);
    }
    for (let i = 0; i < 150; i++) {
      const x = x0 + rng() * wRiver;
      const y = rng() * S;
      const rx = 5 + rng() * 16;
      const ry = rx * (1.2 + rng() * 2.4);
      const rot = (rng() - 0.5) * 0.4;
      ctx.fillStyle = `rgba(24,12,10,${0.7 + rng() * 0.25})`;
      wrapY((dy) => {
        ctx.beginPath();
        ctx.ellipse(x, y + dy, rx, ry, rot, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  }

  // fendas incandescentes na pista
  for (let i = 0; i < 15; i++) {
    let x = g.cx + (rng() - 0.5) * g.edge * 1.9;
    let y = rng() * S;
    const pts: [number, number][] = [[x, y]];
    const n = 4 + Math.floor(rng() * 6);
    for (let k = 0; k < n; k++) {
      x += (rng() - 0.5) * 60;
      y += 20 + rng() * 60;
      pts.push([x, y]);
    }
    wrapY((dy) => {
      for (const [lw, color] of [
        [6, 'rgba(110,16,0,0.45)'],
        [2.6, 'rgba(232,62,8,0.8)'],
        [1, 'rgba(255,170,70,0.85)'],
      ] as const) {
        ctx.beginPath();
        pts.forEach(([px, py], k) => {
          if (k === 0) ctx.moveTo(px, py + dy);
          else ctx.lineTo(px, py + dy);
        });
        ctx.lineWidth = lw;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = color;
        ctx.stroke();
      }
    });
  }
  return {
    dash: 'rgba(206,196,190,0.5)',
    dashShadow: 'rgba(0,0,0,0.6)',
    edge: 'rgba(255,150,50,0.9)',
    edgeShadow: 'rgba(0,0,0,0.7)',
  };
}

/** Piso metálico em placas com faixas de luz e bordas de segurança. */
function paintShip(ctx: Ctx, rng: Rng, g: GroundGeo): LaneStyle {
  ctx.fillStyle = '#3b4047';
  ctx.fillRect(0, 0, S, S);
  const cell = 64;
  for (let y = 0; y < S; y += cell) {
    for (let x = 0; x < S; x += cell) {
      const tone = rng();
      ctx.fillStyle = tone < 0.5 ? `rgba(255,255,255,${tone * 0.07})` : `rgba(0,0,0,${(tone - 0.5) * 0.16})`;
      ctx.fillRect(x, y, cell, cell);
      ctx.strokeStyle = 'rgba(14,16,20,0.65)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, cell - 2, cell - 2);
      ctx.strokeStyle = 'rgba(150,160,172,0.22)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 3, y + 3, cell - 6, cell - 6);
      ctx.fillStyle = 'rgba(170,180,190,0.5)';
      for (const [rx, ry] of [
        [7, 7],
        [cell - 9, 7],
        [7, cell - 9],
        [cell - 9, cell - 9],
      ]) {
        ctx.fillRect(x + rx, y + ry, 2, 2);
      }
    }
  }
  for (let i = 0; i < 320; i++) {
    ctx.fillStyle = rng() < 0.5 ? `rgba(200,210,220,${0.03 + rng() * 0.06})` : `rgba(0,0,0,${0.05 + rng() * 0.1})`;
    ctx.fillRect(rng() * S, rng() * S, 1 + rng() * 2, 30 + rng() * 200);
  }

  // passarelas laterais + faixa de segurança
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? 0 : g.cx + g.edge;
    ctx.fillStyle = 'rgba(132,142,154,0.42)';
    ctx.fillRect(x0, 0, g.cx - g.edge, S);
    const sx = g.cx + side * (g.edge + 10) - 9;
    for (let y = 0; y < S; y += 32) {
      ctx.fillStyle = '#e2b012';
      ctx.fillRect(sx, y, 18, 16);
      ctx.fillStyle = '#17181b';
      ctx.fillRect(sx, y + 16, 18, 16);
    }
  }
  return {
    dash: 'rgba(196,242,255,0.95)',
    dashShadow: 'rgba(0,0,0,0.55)',
    edge: 'rgba(255,255,255,0.92)',
    edgeShadow: 'rgba(0,0,0,0.6)',
  };
}

/** Neve com sombras azuladas, brilho e pegadas. */
function paintSnow(ctx: Ctx, rng: Rng, g: GroundGeo): LaneStyle {
  const base = ctx.createLinearGradient(0, 0, S, 0);
  base.addColorStop(0, '#cfe0f1');
  base.addColorStop(0.5, '#e7f0f9');
  base.addColorStop(1, '#cfe0f1');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);

  for (let i = 0; i < 26; i++) {
    const y0 = rng() * S;
    const amp = 6 + rng() * 14;
    const freq = 0.003 + rng() * 0.009;
    const phase = rng() * 10;
    const thick = 6 + rng() * 12;
    const shade = `rgba(112,154,208,${0.12 + rng() * 0.14})`;
    wrapY((dy) => {
      for (const [off, width, color] of [
        [0, thick, shade],
        [thick * 0.7, 2, 'rgba(255,255,255,0.55)'],
      ] as const) {
        ctx.beginPath();
        for (let x = 0; x <= S; x += 16) {
          const y = y0 + dy + off + Math.sin(x * freq + phase) * amp;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.stroke();
      }
    });
  }
  grain(ctx, rng, 9000, '255,255,255', '120,160,214', 0.3);

  // sulcos na pista
  for (let i = 0; i < 4; i++) {
    const x = g.cx + (rng() - 0.5) * g.edge * 1.7;
    ctx.fillStyle = 'rgba(132,170,220,0.16)';
    ctx.fillRect(x, 0, 6 + rng() * 6, S);
  }
  // pegadas
  for (let t = 0; t < 4; t++) {
    let x = rng() * S;
    for (let y = 0; y < S; y += 26) {
      x += (rng() - 0.5) * 5;
      const side = (y / 26) % 2 === 0 ? -5 : 5;
      ctx.fillStyle = 'rgba(88,128,186,0.36)';
      ctx.beginPath();
      ctx.ellipse(x + side, y + 10, 4, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillRect(x + side - 4, y + 17, 8, 1.5);
    }
  }
  ctx.fillStyle = 'rgba(92,136,196,0.1)';
  ctx.fillRect(0, 0, g.cx - g.edge, S);
  ctx.fillRect(g.cx + g.edge, 0, S, S);
  return {
    dash: 'rgba(52,104,170,0.6)',
    dashShadow: 'rgba(255,255,255,0.65)',
    edge: 'rgba(36,88,160,0.8)',
    edgeShadow: 'rgba(255,255,255,0.7)',
  };
}

const GROUND_PAINTERS: Record<BiomeId, (ctx: Ctx, rng: Rng, g: GroundGeo) => LaneStyle> = {
  canyon: paintCanyon,
  desert: paintDesert,
  forest: paintForest,
  moon: paintMoon,
  lava: paintLava,
  ship: paintShip,
  snow: paintSnow,
};

function makeGroundTexture(id: BiomeId, seed: number, anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d')!;
  const ppu = S / CONFIG.world.groundWidth;
  const laneW = CONFIG.lanes.width * ppu;
  const g: GroundGeo = { ppu, laneW, cx: S / 2, edge: laneW * 2.5 };
  const style = GROUND_PAINTERS[id](ctx, mulberry32(seed), g);
  drawLanes(ctx, g, style);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, CONFIG.world.groundLength / CONFIG.world.groundTile);
  tex.anisotropy = anisotropy;
  return tex;
}

// ---------------------------------------------------------------------------
// Cenário lateral (trechos recicláveis de 60 u, um conjunto por lado)
// ---------------------------------------------------------------------------

export interface ChunkGeo {
  /** Iluminado (Lambert, vertex colors). */
  main: THREE.BufferGeometry;
  /** Auto-iluminado (cores HDR): lava, luminárias, indicadores. */
  glow: THREE.BufferGeometry | null;
}

interface Parts {
  main: THREE.BufferGeometry[];
  glow: THREE.BufferGeometry[];
}

type ChunkBuilder = (side: number, rng: Rng, seed: number, parts: Parts) => void;

export const CANYON_PALETTE = palette([0xb04e27, 0xcf7a3d, 0x8f3a1f, 0xd9935a, 0xa5482a, 0xbd6331]);
const L = CONFIG.world.chunkLength;
const hdrColor = (r: number, g: number, b: number): THREE.Color => new THREE.Color().setRGB(r, g, b);
const pickColor = (list: THREE.Color[], rng: Rng): THREE.Color => list[Math.floor(rng() * list.length)];

function rock(r: number, rng: Rng, seed: number, squash = 0.75): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, 0);
  jitter(g, r * 0.22, seed);
  g.scale(1, squash + rng() * 0.3, 1);
  return g;
}

const buildCanyon: ChunkBuilder = (side, rng, seed, parts) => {
  for (let z = -L / 2; z < L / 2; z += 6.5 + rng() * 3) {
    const rB = 5 + rng() * 2.2;
    const rT = rB * (0.5 + rng() * 0.32);
    const h = 13 + rng() * 17;
    const g = new THREE.CylinderGeometry(rT, rB, h, 7 + Math.floor(rng() * 3), 4);
    displaceRadial(g, 0.95, seed + parts.main.length);
    g.translate(side * (18.9 + rng() * 2.6), h / 2 - 0.9, z + rng() * 2);
    paintStrata(g, CANYON_PALETTE, 2.2 + rng() * 1.4, seed + parts.main.length);
    parts.main.push(g);
  }
  for (let z = -L / 2; z < L / 2; z += 11 + rng() * 5) {
    const rB = 9 + rng() * 3.5;
    const rT = rB * (0.55 + rng() * 0.3);
    const h = 30 + rng() * 28;
    const g = new THREE.CylinderGeometry(rT, rB, h, 8 + Math.floor(rng() * 3), 5);
    displaceRadial(g, 1.6, seed + 50 + parts.main.length);
    g.translate(side * (31 + rng() * 6), h / 2 - 1.2, z + rng() * 3);
    paintStrata(g, CANYON_PALETTE, 3.4 + rng() * 2, seed + 50 + parts.main.length);
    parts.main.push(g);
  }
  for (let i = 0; i < 6; i++) {
    const r = 0.6 + rng() * 1.2;
    const g = rock(r, rng, seed + 90 + i, 0.7);
    g.translate(side * (10.8 + rng() * 2.6), r * 0.35, (rng() - 0.5) * L);
    paintStrata(g, CANYON_PALETTE, 1.2, seed + 90 + i);
    parts.main.push(g);
  }
};

const DESERT_ROCK = palette([0x8c7c6c, 0x6f6258, 0xa39280]);
const DESERT_SCRUB = palette([0x6c6a3c, 0x8a7f4a, 0x57582f]);
const DESERT_HILL = palette([0xb39a76, 0x9c8462, 0xc4ab86, 0x8d7656]);

const buildDesert: ChunkBuilder = (side, rng, seed, parts) => {
  for (let i = 0; i < 7; i++) {
    const r = 0.5 + rng() * 1.7;
    const g = rock(r, rng, seed + i, 0.6);
    g.translate(side * (11 + rng() * 15), r * 0.3, (rng() - 0.5) * L);
    paintFlat(g, pickColor(DESERT_ROCK, rng), 0.25, rng);
    parts.main.push(g);
  }
  for (let i = 0; i < 16; i++) {
    const r = 0.35 + rng() * 0.6;
    const g = new THREE.IcosahedronGeometry(r, 0);
    g.scale(1.3, 0.6, 1.3);
    g.translate(side * (12 + rng() * 34), r * 0.3, (rng() - 0.5) * L);
    paintFlat(g, pickColor(DESERT_SCRUB, rng), 0.3, rng);
    parts.main.push(g);
  }
  for (let i = 0; i < 3; i++) {
    const R = 14 + rng() * 13;
    const h = 5 + rng() * 8;
    const g = new THREE.ConeGeometry(R, h, 7, 2);
    displaceRadial(g, 1.4, seed + 40 + i);
    g.translate(side * (48 + rng() * 40), h / 2 - 0.6, (rng() - 0.5) * L);
    paintStrata(g, DESERT_HILL, 2.6, seed + 40 + i);
    parts.main.push(g);
  }
};

const BARK = palette([0x7c3c22, 0x5c2a18, 0x8f4a2a, 0x6a321c]);
const FERN = palette([0x3f8f2f, 0x5aa83a, 0x2f6a25, 0x74b84a]);
const CANOPY = palette([0x1f4a22, 0x2c5f2a, 0x163a1c, 0x38702f]);

function trunk(rB: number, h: number, rng: Rng, seed: number, dark: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rB * 0.78, rB * 1.32, h, 8, 3);
  displaceRadial(g, rB * 0.09, seed);
  const tone = 0.85 + rng() * 0.3;
  // casca fibrosa: faixas verticais por ângulo, base mais escura
  paintWith(g, (x, y, z, out) => {
    const a = Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * 8 + 0.5) % 8;
    out.copy(BARK[(a + Math.floor(seed)) % BARK.length]).multiplyScalar(tone * dark * (y < -h / 2 + 3 ? 0.7 : 1));
  });
  return g;
}

const buildForest: ChunkBuilder = (side, rng, seed, parts) => {
  for (let z = -L / 2; z < L / 2; z += 6.5 + rng() * 4) {
    const rB = 1.5 + rng() * 1.3;
    const h = 48 + rng() * 16;
    const g = trunk(rB, h, rng, seed + parts.main.length, 1);
    g.translate(side * (12.8 + rng() * 5.5), h / 2 - 1, z + rng() * 2);
    parts.main.push(g);
  }
  for (let i = 0; i < 6; i++) {
    const rB = 2.2 + rng() * 1.9;
    const h = 52 + rng() * 16;
    const g = trunk(rB, h, rng, seed + 30 + i, 0.72);
    g.translate(side * (22 + rng() * 22), h / 2 - 1, (rng() - 0.5) * L);
    parts.main.push(g);
  }
  for (let i = 0; i < 22; i++) {
    const r = 0.8 + rng() * 1.4;
    const g = new THREE.IcosahedronGeometry(r, 0);
    jitter(g, r * 0.2, seed + 60 + i);
    g.scale(1.35, 0.5, 1.35);
    g.translate(side * (10.7 + rng() * 26), r * 0.28, (rng() - 0.5) * L);
    paintFlat(g, pickColor(FERN, rng), 0.3, rng);
    parts.main.push(g);
  }
  for (let i = 0; i < 7; i++) {
    const r = 8 + rng() * 7;
    const g = new THREE.IcosahedronGeometry(r, 1);
    jitter(g, 1.3, seed + 90 + i);
    g.scale(1.3, 0.45, 1.3);
    g.translate(side * rng() * 40, 31 + rng() * 14, (rng() - 0.5) * L);
    paintFlat(g, pickColor(CANOPY, rng), 0.3, rng);
    parts.main.push(g);
  }
};

const MOON_ROCK = palette([0x8c8d92, 0x6c6d73, 0xa6a7ad, 0x55565c]);

const buildMoon: ChunkBuilder = (side, rng, seed, parts) => {
  for (let i = 0; i < 9; i++) {
    const r = 0.5 + rng() * rng() * 2.6;
    const g = rock(r, rng, seed + i, 0.65);
    g.translate(side * (11 + rng() * 27), r * 0.3, (rng() - 0.5) * L);
    paintFlat(g, pickColor(MOON_ROCK, rng), 0.25, rng);
    parts.main.push(g);
  }
  for (let i = 0; i < 2; i++) {
    const R = 4 + rng() * 6;
    const g = new THREE.TorusGeometry(R, 0.7 + rng() * 0.7, 5, 14);
    g.rotateX(Math.PI / 2);
    jitter(g, 0.3, seed + 20 + i);
    g.scale(1, 0.6, 1);
    g.translate(side * (17 + rng() * 22), 0.1, (rng() - 0.5) * L);
    paintFlat(g, MOON_ROCK[2], 0.2, rng);
    parts.main.push(g);
  }
  for (let i = 0; i < 2; i++) {
    const R = 16 + rng() * 14;
    const g = new THREE.SphereGeometry(R, 8, 5);
    jitter(g, 1.2, seed + 40 + i);
    g.scale(1, 0.26, 1);
    g.translate(side * (50 + rng() * 40), -1, (rng() - 0.5) * L);
    paintFlat(g, MOON_ROCK[1], 0.2, rng);
    parts.main.push(g);
  }
};

const BASALT = palette([0x2a1e1c, 0x1c1413, 0x3a2622, 0x241816]);
const HOT = new THREE.Color(0x8a2c0e);
const LAVA_GLOW = hdrColor(2.4, 0.7, 0.1);

const buildLava: ChunkBuilder = (side, rng, seed, parts) => {
  for (let i = 0; i < 9; i++) {
    const h = 7 + rng() * 22;
    const r = 1.6 + rng() * 2.6;
    const g = new THREE.ConeGeometry(r, h, 5 + Math.floor(rng() * 2), 3);
    displaceRadial(g, 0.5, seed + i);
    g.rotateZ((rng() - 0.5) * 0.3);
    g.rotateX((rng() - 0.5) * 0.3);
    const tone = 0.85 + rng() * 0.4;
    const base = pickColor(BASALT, rng);
    // brasa na base, basalto no alto
    paintWith(g, (_x, y, _z, out) => {
      const t = THREE.MathUtils.smoothstep(y + h / 2, 0, 4.5);
      out.copy(HOT).lerp(base, t).multiplyScalar(tone);
    });
    g.translate(side * (12.8 + rng() * 16), h / 2 - 0.8, (rng() - 0.5) * L);
    parts.main.push(g);
  }
  for (let z = -L / 2; z < L / 2; z += 11 + rng() * 5) {
    const rB = 7 + rng() * 4;
    const h = 22 + rng() * 22;
    const g = new THREE.CylinderGeometry(rB * (0.4 + rng() * 0.3), rB, h, 7, 4);
    displaceRadial(g, 1.5, seed + 30 + parts.main.length);
    g.translate(side * (31 + rng() * 8), h / 2 - 1, z);
    paintStrata(g, BASALT, 3, seed + 30 + parts.main.length);
    parts.main.push(g);
  }
  for (let i = 0; i < 3; i++) {
    const g = new THREE.CircleGeometry(2 + rng() * 2.6, 10);
    g.rotateX(-Math.PI / 2);
    g.translate(side * (12 + rng() * 14), 0.07, (rng() - 0.5) * L);
    paintFlat(g, LAVA_GLOW, 0.4, rng);
    parts.glow.push(g);
  }
  for (let i = 0; i < 2; i++) {
    const h = 10 + rng() * 12;
    const g = new THREE.BoxGeometry(0.9 + rng() * 0.6, h, 0.5);
    g.translate(side * (23.5 + rng() * 3), h / 2, (rng() - 0.5) * L);
    paintFlat(g, LAVA_GLOW, 0.3, rng);
    parts.glow.push(g);
  }
};

const HULL = new THREE.Color(0xe2e6ea);
const HULL_GREY = new THREE.Color(0xb8c0c8);
const HULL_DARK = new THREE.Color(0x2a2f36);
const HULL_PIPE = new THREE.Color(0x9aa3ad);
const LIGHT_PANEL = hdrColor(1.18, 1.22, 1.28);
const LIGHT_RED = hdrColor(2.2, 0.25, 0.2);
const LIGHT_CYAN = hdrColor(0.3, 1.5, 1.7);

const buildShip: ChunkBuilder = (side, rng, _seed, parts) => {
  const box = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    color: THREE.Color,
    to: THREE.BufferGeometry[] = parts.main,
  ): void => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(side * x, y, z);
    paintFlat(g, color, to === parts.main ? 0.06 : 0, rng);
    to.push(g);
  };

  box(1.4, 14.6, L, 12, 7.3, 0, HULL); // parede
  box(1.0, 2.4, L, 11.1, 1.2, 0, HULL_GREY); // rodapé
  box(12.9, 0.8, L, 6.25, 14.4, 0, HULL_GREY); // teto (meia largura por lado)

  for (const z of [-20, 0, 20]) {
    box(1.7, 14.2, 1.8, 10.7, 7.1, z, HULL); // costela vertical
    box(11.4, 1.3, 1.8, 5.7, 13.4, z, HULL); // viga do teto
    const corner = new THREE.BoxGeometry(2.4, 2.4, 1.8);
    corner.rotateZ(Math.PI / 4);
    corner.translate(side * 10.1, 12.5, z);
    paintFlat(corner, HULL, 0.05, rng);
    parts.main.push(corner);

    // painéis entre as costelas
    const zc = z + 10;
    const kind = rng();
    if (kind < 0.4) {
      box(0.5, 3.4, 5.2, 10.95, 3.6 + rng(), zc, HULL);
      box(0.56, 0.5, 4.4, 10.95, 2.2, zc, HULL_DARK);
    } else if (kind < 0.75) {
      box(0.34, 2.6, 4.4, 11.15, 5 + rng() * 2, zc, HULL_DARK);
      box(0.14, 0.5, 0.9, 10.92, 5.4, zc + 1.2, LIGHT_RED, parts.glow);
    } else {
      for (let k = -1; k <= 1; k++) box(0.46, 2.8, 1.3, 10.98, 4.2, zc + k * 1.7, HULL_GREY);
    }
    // luminária do teto
    box(5.6, 0.14, 12.5, 4.3, 13.92, zc, LIGHT_PANEL, parts.glow);
  }

  for (const y of [9.6, 10.4]) {
    const pipe = new THREE.CylinderGeometry(0.2, 0.2, L, 6);
    pipe.rotateX(Math.PI / 2);
    pipe.translate(side * 11.05, y, 0);
    paintFlat(pipe, HULL_PIPE, 0.05, rng);
    parts.main.push(pipe);
  }
  // linha tracejada de luz no rodapé (marca a velocidade)
  for (let z = -L / 2 + 3; z < L / 2; z += 6) box(0.14, 0.16, 3.2, 10.55, 0.5, z, LIGHT_CYAN, parts.glow);
};

const SNOW_BANK = palette([0xeaf2fb, 0xd6e6f6, 0xf6faff]);
const ICE = palette([0x4f7fb4, 0x3f6a9c, 0x79a9d6, 0x5c8fc4]);
const SNOW_CAP = new THREE.Color(0xf2f7fd);
const STEEL = new THREE.Color(0x39485c);

const buildSnow: ChunkBuilder = (side, rng, seed, parts) => {
  for (let i = 0; i < 8; i++) {
    const r = 4 + rng() * 5;
    const g = new THREE.SphereGeometry(r, 7, 5);
    jitter(g, 0.4, seed + i);
    g.scale(1.25, 0.3, 1.25);
    g.translate(side * (13.5 + rng() * 26), -0.3, (rng() - 0.5) * L);
    paintFlat(g, pickColor(SNOW_BANK, rng), 0.06, rng);
    parts.main.push(g);
  }
  for (let i = 0; i < 5; i++) {
    const w = 2.5 + rng() * 3.5;
    const h = 7 + rng() * 13;
    const g = new THREE.BoxGeometry(w, h, 2.5 + rng() * 3.5, 2, 3, 2);
    jitter(g, 0.5, seed + 20 + i);
    const base = pickColor(ICE, rng);
    const tone = 0.85 + rng() * 0.3;
    // gelo azul com topo coberto de neve
    paintWith(g, (_x, y, _z, out) => {
      if (y > h / 2 - 1.2) out.copy(SNOW_CAP);
      else out.copy(base).multiplyScalar(tone * (0.8 + ((y + h / 2) / h) * 0.4));
    });
    g.rotateZ((rng() - 0.5) * 0.6);
    g.rotateX((rng() - 0.5) * 0.4);
    g.translate(side * (15.5 + rng() * 20), h / 2 - 1.6, (rng() - 0.5) * L);
    parts.main.push(g);
  }
  for (let i = 0; i < 6; i++) {
    const h = 1.5 + rng() * 2.2;
    const g = new THREE.ConeGeometry(0.5 + rng() * 0.6, h, 4);
    g.rotateZ((rng() - 0.5) * 0.5);
    g.translate(side * (11 + rng() * 3.5), h / 2 - 0.2, (rng() - 0.5) * L);
    paintFlat(g, pickColor(ICE, rng), 0.3, rng);
    parts.main.push(g);
  }
  // torre de sensores ocasional
  if (rng() < 0.45) {
    const x = side * (23 + rng() * 8);
    const z = (rng() - 0.5) * L * 0.6;
    const body = new THREE.CylinderGeometry(1.5, 1.95, 6.5, 10);
    body.translate(x, 3.25, z);
    paintFlat(body, STEEL, 0.1, rng);
    const dome = new THREE.SphereGeometry(1.95, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2);
    dome.scale(1, 0.7, 1);
    dome.translate(x, 6.5, z);
    paintFlat(dome, STEEL, 0.1, rng);
    parts.main.push(body, dome);
    for (const dx of [-0.35, 0.35]) {
      const mast = new THREE.CylinderGeometry(0.07, 0.07, 4.6 + dx * 2, 5);
      mast.translate(x + dx, 9.8 + dx, z);
      paintFlat(mast, STEEL, 0.1, rng);
      parts.main.push(mast);
    }
    const lamp = new THREE.BoxGeometry(0.28, 0.28, 0.28);
    lamp.translate(x + 0.35, 12.6, z);
    paintFlat(lamp, LIGHT_RED, 0, rng);
    parts.glow.push(lamp);
  }
};

const CHUNK_BUILDERS: Record<BiomeId, ChunkBuilder> = {
  canyon: buildCanyon,
  desert: buildDesert,
  forest: buildForest,
  moon: buildMoon,
  lava: buildLava,
  ship: buildShip,
  snow: buildSnow,
};

const CHUNK_VARIANTS = 3;

function buildChunk(id: BiomeId, side: number, seed: number): ChunkGeo {
  const parts: Parts = { main: [], glow: [] };
  CHUNK_BUILDERS[id](side, mulberry32(seed), seed, parts);
  return { main: merge(parts.main), glow: parts.glow.length > 0 ? merge(parts.glow) : null };
}

// ---------------------------------------------------------------------------
// Pano de fundo distante (estático, sem neblina)
// ---------------------------------------------------------------------------

export interface BackdropMaterial {
  mat: THREE.MeshBasicMaterial;
  base: THREE.Color;
  /** Auto-iluminado: não escurece à noite. */
  lit: boolean;
}

function backdropMat(list: BackdropMaterial[], color: THREE.Color, lit = false, map?: THREE.Texture): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ color, map, fog: false, transparent: true, depthWrite: false });
  list.push({ mat, base: color.clone(), lit });
  return mat;
}

function ringOf(
  group: THREE.Group,
  rng: Rng,
  count: number,
  make: (R: number, a: number) => THREE.Object3D | null,
): void {
  for (let i = 0; i < count; i++) {
    const a = -1.4 + (i / (count - 1)) * 2.8 + (rng() - 0.5) * 0.08;
    const R = 1000 + rng() * 420;
    const obj = make(R, a);
    if (!obj) continue;
    obj.position.x += Math.sin(a) * R;
    obj.position.z += -Math.cos(a) * R;
    obj.rotation.y = rng() * 3;
    group.add(obj);
  }
}

function makeEarthTexture(): THREE.CanvasTexture {
  const N = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = N;
  const ctx = canvas.getContext('2d')!;
  const rng = mulberry32(42);
  const c = N / 2;
  const R = N / 2 - 6;
  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, R, 0, Math.PI * 2);
  ctx.clip();
  const ocean = ctx.createRadialGradient(c - 30, c - 30, 10, c, c, R);
  ocean.addColorStop(0, '#3f86d8');
  ocean.addColorStop(1, '#123a86');
  ctx.fillStyle = ocean;
  ctx.fillRect(0, 0, N, N);
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = rng() < 0.5 ? 'rgba(58,122,70,0.8)' : 'rgba(150,128,84,0.75)';
    ctx.beginPath();
    ctx.ellipse(rng() * N, rng() * N, 10 + rng() * 34, 6 + rng() * 20, rng() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.lineCap = 'round';
  for (let i = 0; i < 46; i++) {
    ctx.strokeStyle = `rgba(255,255,255,${0.3 + rng() * 0.5})`;
    ctx.lineWidth = 3 + rng() * 9;
    const cx0 = rng() * N;
    const cy0 = rng() * N;
    const rr = 14 + rng() * 44;
    const a0 = rng() * 6;
    ctx.beginPath();
    ctx.arc(cx0, cy0, rr, a0, a0 + 0.6 + rng() * 1.6);
    ctx.stroke();
  }
  // terminador (lado escuro embaixo, como na foto de referência)
  const shade = ctx.createLinearGradient(0, c - 10, 0, N);
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(0.55, 'rgba(0,0,0,0.9)');
  shade.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, N, N);
  ctx.restore();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildBackdrop(id: BiomeId, mats: BackdropMaterial[]): THREE.Group {
  const group = new THREE.Group();
  const rng = mulberry32(9001 + id.length * 13 + id.charCodeAt(0));
  const sunAz = Math.atan2(SUN_DIR.x, -SUN_DIR.z);

  if (id === 'canyon') {
    const near = backdropMat(mats, new THREE.Color(0xb4532e));
    const far = backdropMat(mats, new THREE.Color(0xcf6f3c));
    ringOf(group, rng, 16, (R, a) => {
      if (Math.abs(a - sunAz) < 0.13) return null;
      const isFar = R > 1210;
      const w = 50 + rng() * 150;
      const h = (isFar ? 70 : 50) + rng() * (isFar ? 190 : 140);
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(w * (0.55 + rng() * 0.25), w, h, 7, 1), isFar ? far : near);
      mesh.position.y = h / 2 - 6;
      return mesh;
    });
  } else if (id === 'desert' || id === 'snow') {
    const rockMat = backdropMat(mats, new THREE.Color(id === 'desert' ? 0x6c7c98 : 0x9cb8da));
    const capMat = backdropMat(mats, new THREE.Color(id === 'desert' ? 0xeef3f8 : 0xf4f9ff));
    ringOf(group, rng, 18, (_R, a) => {
      if (Math.abs(a - sunAz) < 0.1) return null;
      const w = 150 + rng() * 170;
      const h = 130 + rng() * 170;
      const peak = new THREE.Group();
      const body = new THREE.Mesh(new THREE.ConeGeometry(w, h, 6, 1), rockMat);
      body.position.y = h / 2 - 8;
      const k = 0.34 + rng() * 0.12;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(w * k * 1.04, h * k, 6, 1), capMat);
      cap.position.y = h - (h * k) / 2 - 7.5;
      peak.add(body, cap);
      return peak;
    });
  } else if (id === 'moon') {
    const hill = backdropMat(mats, new THREE.Color(0x3a3c42));
    ringOf(group, rng, 12, () => {
      const w = 150 + rng() * 200;
      const h = 24 + rng() * 60;
      const mesh = new THREE.Mesh(new THREE.ConeGeometry(w, h, 7, 1), hill);
      mesh.position.y = h / 2 - 6;
      return mesh;
    });
    const earth = new THREE.Mesh(
      new THREE.CircleGeometry(150, 40),
      backdropMat(mats, new THREE.Color(0xffffff), true, makeEarthTexture()),
    );
    earth.position.set(190, 330, -1500);
    group.add(earth);
  } else if (id === 'lava') {
    const cone = backdropMat(mats, new THREE.Color(0x1c0c0a));
    const fire = backdropMat(mats, hdrColor(2.2, 0.6, 0.1), true);
    ringOf(group, rng, 10, (_R, a) => {
      if (Math.abs(a - sunAz) < 0.1) return null;
      const w = 170 + rng() * 170;
      const h = 150 + rng() * 170;
      const volcano = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.2, w, h, 7, 1), cone);
      body.position.y = h / 2 - 8;
      volcano.add(body);
      if (rng() < 0.7) {
        const crater = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.17, w * 0.2, 9, 7, 1), fire);
        crater.position.y = h - 5;
        volcano.add(crater);
      }
      return volcano;
    });
  }
  // floresta e nave: fechados, sem horizonte visível
  return group;
}

// ---------------------------------------------------------------------------
// Pacote de recursos de um bioma
// ---------------------------------------------------------------------------

export interface BiomeAssets {
  ground: THREE.CanvasTexture;
  /** [lado esquerdo, lado direito] -> variações. */
  chunks: [ChunkGeo[], ChunkGeo[]];
  backdrop: THREE.Group;
  backdropMats: BackdropMaterial[];
}

export function buildBiomeAssets(id: BiomeId, anisotropy: number): BiomeAssets {
  const index = BIOME_IDS.indexOf(id);
  const sides: [ChunkGeo[], ChunkGeo[]] = [[], []];
  for (let s = 0; s < 2; s++) {
    for (let v = 0; v < CHUNK_VARIANTS; v++) {
      sides[s].push(buildChunk(id, s === 0 ? -1 : 1, 1000 + index * 977 + s * 500 + v * 31));
    }
  }
  const backdropMats: BackdropMaterial[] = [];
  return {
    ground: makeGroundTexture(id, 1337 + index * 71, anisotropy),
    chunks: sides,
    backdrop: buildBackdrop(id, backdropMats),
    backdropMats,
  };
}
