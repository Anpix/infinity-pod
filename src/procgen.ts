import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Helpers de geração procedural compartilhados entre o mundo e os biomas
 * (RNG com semente, deslocamento de vértices, pintura por vertex color, merge).
 */

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash3(x: number, y: number, z: number, seed: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 19.19) * 43758.5453;
  return s - Math.floor(s);
}

/** Desloca vértices radialmente (em XZ). Determinístico por posição => sem rachaduras nas costuras. */
export function displaceRadial(geo: THREE.BufferGeometry, amount: number, seed: number): void {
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
export function jitter(geo: THREE.BufferGeometry, amount: number, seed: number): void {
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
export function paintStrata(
  geo: THREE.BufferGeometry,
  colors: THREE.Color[],
  band: number,
  seed: number,
  topTint?: { color: THREE.Color; from: number },
): void {
  const p = geo.attributes.position as THREE.BufferAttribute;
  const out = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const wobble = hash3(Math.round(x * 0.4), 0, Math.round(z * 0.4), seed) * 0.7;
    const idx = Math.floor(y / band + wobble);
    const pick = Math.floor(hash3(idx, 17, 3, seed) * colors.length) % colors.length;
    c.copy(colors[pick]);
    const shade = 0.9 + hash3(Math.round(x * 50), Math.round(y * 50), Math.round(z * 50), seed + 1) * 0.2;
    c.multiplyScalar(shade * (y < 1.6 ? 0.72 : 1));
    if (topTint && y > topTint.from) c.lerp(topTint.color, 0.7);
    out[i * 3] = c.r;
    out[i * 3 + 1] = c.g;
    out[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(out, 3));
}

/** Cor única por peça, com variação de tom entre peças. */
export function paintFlat(geo: THREE.BufferGeometry, color: THREE.Color, variance: number, rng: () => number): void {
  const count = geo.attributes.position.count;
  const out = new Float32Array(count * 3);
  const k = 1 - variance / 2 + rng() * variance;
  for (let i = 0; i < count; i++) {
    out[i * 3] = color.r * k;
    out[i * 3 + 1] = color.g * k;
    out[i * 3 + 2] = color.b * k;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(out, 3));
}

/** Cor por vértice calculada por uma função da posição. */
export function paintWith(
  geo: THREE.BufferGeometry,
  fn: (x: number, y: number, z: number, out: THREE.Color) => void,
): void {
  const p = geo.attributes.position as THREE.BufferAttribute;
  const out = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    fn(p.getX(i), p.getY(i), p.getZ(i), c);
    out[i * 3] = c.r;
    out[i * 3 + 1] = c.g;
    out[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(out, 3));
}

function flat(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  return geo.index ? geo.toNonIndexed() : geo;
}

/** Mescla peças (todas com position/normal/uv/color) em uma única geometria facetada. */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts.map(flat), false);
  if (!merged) throw new Error('Falha ao mesclar geometrias procedurais');
  merged.computeVertexNormals();
  merged.computeBoundingSphere();
  return merged;
}

export const palette = (hexes: number[]): THREE.Color[] => hexes.map((h) => new THREE.Color(h));
