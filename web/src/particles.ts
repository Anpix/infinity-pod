import * as THREE from 'three';

/**
 * Sistema de partículas minimalista (um único THREE.Points por sistema, buffer circular).
 * Compartilhado entre o pod (exaustão/poeira/explosão) e o mundo (destroços/pickups).
 */
export interface EmitOptions {
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  life: number;
  size: number;
  sizeEnd?: number;
  r: number;
  g: number;
  b: number;
  alpha?: number;
  gravity?: number;
  drag?: number;
  /** 0..1: quanto a partícula é arrastada junto com o cenário (eixo +Z). */
  worldBound?: number;
  /** Altura mínima: quica no chão. */
  floor?: number;
}

const VERT = /* glsl */ `
attribute vec4 aColor;
attribute float aSize;
uniform float uScale;
varying vec4 vColor;
void main() {
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / max(0.1, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
varying vec4 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.1, d) * vColor.a;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vColor.rgb, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class ParticleSystem {
  readonly points: THREE.Points;
  private readonly max: number;
  private cursor = 0;
  private alive = 0;

  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly size: Float32Array;

  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly size0: Float32Array;
  private readonly size1: Float32Array;
  private readonly alpha0: Float32Array;
  private readonly gravity: Float32Array;
  private readonly drag: Float32Array;
  private readonly bound: Float32Array;
  private readonly floor: Float32Array;

  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;

  constructor(max: number, additive: boolean) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max).fill(1);
    this.size0 = new Float32Array(max);
    this.size1 = new Float32Array(max);
    this.alpha0 = new Float32Array(max);
    this.gravity = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.bound = new Float32Array(max);
    this.floor = new Float32Array(max).fill(-1e9);

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uScale: { value: 400 } },
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 20 : 10;
  }

  /** Ajusta a escala de tamanho em pixels (chamar no resize). */
  setViewport(heightPx: number, fovDeg: number): void {
    this.material.uniforms.uScale.value = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360));
  }

  emit(o: EmitOptions): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    if (this.life[i] <= 0) this.alive++;
    const i3 = i * 3;
    const i4 = i * 4;
    this.pos[i3] = o.x;
    this.pos[i3 + 1] = o.y;
    this.pos[i3 + 2] = o.z;
    this.vel[i3] = o.vx ?? 0;
    this.vel[i3 + 1] = o.vy ?? 0;
    this.vel[i3 + 2] = o.vz ?? 0;
    this.life[i] = o.life;
    this.maxLife[i] = o.life;
    this.size0[i] = o.size;
    this.size1[i] = o.sizeEnd ?? 0;
    this.alpha0[i] = o.alpha ?? 1;
    this.gravity[i] = o.gravity ?? 0;
    this.drag[i] = o.drag ?? 0;
    this.bound[i] = o.worldBound ?? 0;
    this.floor[i] = o.floor ?? -1e9;
    this.col[i4] = o.r;
    this.col[i4 + 1] = o.g;
    this.col[i4 + 2] = o.b;
    this.col[i4 + 3] = this.alpha0[i];
    this.size[i] = o.size;
  }

  update(dt: number, worldSpeed: number): void {
    if (this.alive === 0) return;
    const { pos, vel, life, maxLife, size, size0, size1, col, alpha0, gravity, drag, bound, floor } = this;
    let alive = 0;
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) continue;
      const l = life[i] - dt;
      const i3 = i * 3;
      const i4 = i * 4;
      if (l <= 0) {
        life[i] = 0;
        size[i] = 0;
        col[i4 + 3] = 0;
        continue;
      }
      alive++;
      life[i] = l;
      const k = Math.max(0, 1 - drag[i] * dt);
      vel[i3] *= k;
      vel[i3 + 1] = vel[i3 + 1] * k - gravity[i] * dt;
      vel[i3 + 2] *= k;
      pos[i3] += vel[i3] * dt;
      pos[i3 + 1] += vel[i3 + 1] * dt;
      pos[i3 + 2] += (vel[i3 + 2] + worldSpeed * bound[i]) * dt;
      if (pos[i3 + 1] < floor[i]) {
        pos[i3 + 1] = floor[i];
        vel[i3 + 1] = Math.abs(vel[i3 + 1]) * 0.35;
        vel[i3] *= 0.7;
      }
      const t = 1 - l / maxLife[i];
      size[i] = size0[i] + (size1[i] - size0[i]) * t;
      // fade-in curto + fade-out suave
      const fade = Math.min(1, t * 12) * (1 - t * t);
      col[i4 + 3] = alpha0[i] * fade;
    }
    this.alive = alive;
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aColor.needsUpdate = true;
    this.geometry.attributes.aSize.needsUpdate = true;
  }

  clear(): void {
    this.life.fill(0);
    this.size.fill(0);
    for (let i = 0; i < this.max; i++) this.col[i * 4 + 3] = 0;
    this.alive = 0;
    this.geometry.attributes.aColor.needsUpdate = true;
    this.geometry.attributes.aSize.needsUpdate = true;
  }
}

/** Par de sistemas usado por todo o jogo. */
export interface Fx {
  /** Aditivo: faíscas, fogo, energia. */
  glow: ParticleSystem;
  /** Alpha normal: poeira, fumaça, lascas de rocha. */
  dust: ParticleSystem;
  /** Cor da poeira levantada do chão; o mundo atualiza conforme o bioma (areia, neve, cinza...). */
  ground: THREE.Color;
}

let glowTexture: THREE.CanvasTexture | null = null;

/** Textura radial suave gerada em canvas (sprites de brilho). */
export function getGlowTexture(): THREE.CanvasTexture {
  if (glowTexture) return glowTexture;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  glowTexture = new THREE.CanvasTexture(canvas);
  glowTexture.colorSpace = THREE.SRGBColorSpace;
  return glowTexture;
}

/** Cor HDR (acima de 1.0) para materiais básicos "estourarem" no bloom. */
export function hdr(hex: number, intensity: number): THREE.Color {
  return new THREE.Color(hex).multiplyScalar(intensity);
}
