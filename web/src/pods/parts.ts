import * as THREE from 'three';
import { POD_LAYOUT, type PodKit } from './types';

/**
 * Peças reutilizáveis das variações. Convenção da turbina: eixo Z,
 * frente (entrada de ar) em -engineLen/2, traseira (bocal) em +engineLen/2.
 */

export const HALF = POD_LAYOUT.engineLen / 2;

/** Tronco de cone ao longo de Z (raio na frente, raio atrás). */
export function zTube(
  rFront: number,
  rBack: number,
  len: number,
  mat: THREE.Material,
  z = 0,
  seg = 16,
  open = false,
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(rBack, rFront, len, seg, 1, open);
  geo.rotateX(Math.PI / 2);
  const m = new THREE.Mesh(geo, mat);
  m.position.z = z;
  return m;
}

/** Anel em volta do eixo Z. */
export function zRing(r: number, tube: number, mat: THREE.Material, z: number, seg = 22): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 6, seg), mat);
  m.position.z = z;
  return m;
}

/** Cone ao longo de Z; `forward` = ponta para -Z (frente). */
export function zCone(r: number, len: number, mat: THREE.Material, z: number, forward = true, seg = 12): THREE.Mesh {
  const geo = new THREE.ConeGeometry(r, len, seg);
  geo.rotateX(forward ? -Math.PI / 2 : Math.PI / 2);
  const m = new THREE.Mesh(geo, mat);
  m.position.z = z;
  return m;
}

/** Elipsoide. */
export function blob(r: number, sx: number, sy: number, sz: number, mat: THREE.Material, seg = 16): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.max(8, Math.round(seg * 0.7))), mat);
  m.scale.set(sx, sy, sz);
  return m;
}

export function box(w: number, h: number, d: number, mat: THREE.Material): THREE.Mesh {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
}

/** Tubo (ou tronco de cone) entre dois pontos quaisquer. */
export function tubeBetween(
  a: THREE.Vector3,
  b: THREE.Vector3,
  rA: number,
  rB: number,
  mat: THREE.Material,
  seg = 12,
): THREE.Mesh {
  const dir = b.clone().sub(a);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rB, rA, dir.length(), seg), mat);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return m;
}

/**
 * Chapa trapezoidal: borda interna em x = 0, largura `wFront` na frente (-Z) e `wBack` atrás (+Z).
 * Use dentro de um pivô girado em Z para chapas radiais (asas, carenagens).
 */
export function wedgePlate(wFront: number, wBack: number, thick: number, len: number, mat: THREE.Material): THREE.Mesh {
  const geo = new THREE.BoxGeometry(1, thick, len);
  geo.translate(0.5, 0, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setX(i, pos.getX(i) * (pos.getZ(i) < 0 ? wFront : wBack));
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, mat);
}

/**
 * Painel hexagonal em pé (plano YZ, pontas para frente e para trás), com moldura e raios nas duas faces.
 * `tall` estica a altura. A origem é o centro do painel.
 */
export function hexPanel(radius: number, tall: number, panelMat: THREE.Material, frameMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const plate = new THREE.CylinderGeometry(radius, radius, 0.04, 6);
  plate.rotateZ(Math.PI / 2);
  plate.scale(1, tall, 1);
  g.add(new THREE.Mesh(plate, panelMat));
  const corners: [number, number][] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    corners.push([Math.sin(a) * radius * tall, Math.cos(a) * radius]);
  }
  const bar = (y1: number, z1: number, y2: number, z2: number, w: number): void => {
    const len = Math.hypot(y2 - y1, z2 - z1);
    const m = box(0.085, w, len, frameMat);
    m.position.set(0, (y1 + y2) / 2, (z1 + z2) / 2);
    m.rotation.x = -Math.atan2(y2 - y1, z2 - z1);
    g.add(m);
  };
  corners.forEach(([y, z], i) => {
    const [ny, nz] = corners[(i + 1) % 6];
    bar(y, z, ny, nz, 0.07);
    bar(0, 0, y, z, 0.05);
  });
  const hub = new THREE.CylinderGeometry(radius * 0.24, radius * 0.24, 0.11, 6);
  hub.rotateZ(Math.PI / 2);
  g.add(new THREE.Mesh(hub, frameMat));
  return g;
}

/** Disco escuro da entrada de ar (olhando para a frente). */
export function intakeDisc(r: number, z: number, kit: PodKit, seg = 18): THREE.Mesh {
  const geo = new THREE.CircleGeometry(r, seg);
  geo.rotateY(Math.PI);
  const m = new THREE.Mesh(geo, kit.intake);
  m.position.z = z;
  return m;
}

export interface FanOpts {
  blades?: number;
  /** Raio da ponta das pás. */
  radius?: number;
  bladeWidth?: number;
  /** Torção das pás. */
  pitch?: number;
  bladeMat: THREE.Material;
  spinnerMat: THREE.Material;
  spinnerR?: number;
  spinnerLen?: number;
  z?: number;
}

/** Ventoinha com cone central — gira em Z. */
export function makeFan(o: FanOpts): THREE.Group {
  const blades = o.blades ?? 9;
  const radius = o.radius ?? 0.36;
  const fan = new THREE.Group();
  fan.position.z = o.z ?? -HALF - 0.02;
  const len = radius - 0.06;
  const bladeGeo = new THREE.BoxGeometry(o.bladeWidth ?? 0.07, len, 0.02);
  bladeGeo.translate(0, 0.06 + len / 2, 0);
  for (let i = 0; i < blades; i++) {
    const blade = new THREE.Mesh(bladeGeo, o.bladeMat);
    blade.rotation.z = (i / blades) * Math.PI * 2;
    blade.rotation.y = o.pitch ?? 0.5;
    fan.add(blade);
  }
  const spinner = zCone(o.spinnerR ?? 0.13, o.spinnerLen ?? 0.36, o.spinnerMat, -0.1, true, 10);
  fan.add(spinner);
  return fan;
}

export interface FinOpts {
  count?: number;
  /** Raio onde ficam as dobradiças. */
  radius?: number;
  /** Z da dobradiça (borda frontal da aleta). */
  z?: number;
  width?: number;
  length?: number;
  thick?: number;
  /** Ângulo da primeira aleta (PI/2 = em cima). */
  start?: number;
  mats: THREE.Material[];
}

/** Aletas de freio que abrem no turbo. Adiciona ao grupo e devolve as malhas animáveis. */
export function addFins(group: THREE.Group, o: FinOpts): THREE.Mesh[] {
  const count = o.count ?? 3;
  const radius = o.radius ?? 0.45;
  const length = o.length ?? 0.95;
  const geo = new THREE.BoxGeometry(o.width ?? 0.44, o.thick ?? 0.04, length);
  geo.translate(0, 0, length / 2);
  const fins: THREE.Mesh[] = [];
  for (let i = 0; i < count; i++) {
    const a = (o.start ?? Math.PI / 2) + (i * Math.PI * 2) / count;
    const pivot = new THREE.Group();
    pivot.position.set(Math.cos(a) * radius, Math.sin(a) * radius, o.z ?? 0.42);
    pivot.rotation.z = a - Math.PI / 2;
    const fin = new THREE.Mesh(geo, o.mats[i % o.mats.length]);
    pivot.add(fin);
    group.add(pivot);
    fins.push(fin);
  }
  return fins;
}

/**
 * Bocal padrão terminando em `POD_LAYOUT.nozzleZ`, com o disco de brilho onde a chama nasce.
 * `rFront`/`rBack` mudam o formato; a saída da chama é sempre a mesma.
 */
export function addNozzle(group: THREE.Group, kit: PodKit, rFront = 0.36, rBack = 0.27, len = 0.42): void {
  const end = POD_LAYOUT.nozzleZ + 0.07;
  group.add(zTube(rFront, rBack, len, kit.dark, end - len / 2, 14, true));
  const core = new THREE.Mesh(new THREE.CircleGeometry(Math.min(rBack, 0.3) - 0.01, 14), kit.nozzleGlow);
  core.position.z = POD_LAYOUT.nozzleZ;
  group.add(core);
}

/** Suporte interno de onde sai o arco de energia entre as turbinas. */
export function addArcEmitter(group: THREE.Group, side: number, kit: PodKit, mat: THREE.Material = kit.dark): void {
  const emitter = box(0.16, 0.18, 0.42, mat);
  emitter.position.set(-side * POD_LAYOUT.engineRadius, 0, -0.3);
  group.add(emitter);
}

/** Piloto (capacete, visor, assento). */
export function addPilot(g: THREE.Group, kit: PodKit, y = 0.36, z = 0.22): void {
  const helmet = blob(0.17, 1, 1, 1, kit.helmet, 12);
  helmet.position.set(0, y, z);
  g.add(helmet);
  const visor = box(0.26, 0.07, 0.12, kit.trim);
  visor.position.set(0, y + 0.02, z - 0.12);
  g.add(visor);
  const seat = box(0.5, 0.5, 0.14, kit.dark);
  seat.position.set(0, y - 0.06, z + 0.28);
  seat.rotation.x = 0.25;
  g.add(seat);
}

/** Conectores onde chegam os feixes das turbinas (posição fixa do layout). */
export function addBeamSockets(g: THREE.Group, kit: PodKit): void {
  for (const side of [-1, 1]) {
    const socket = blob(0.09, 1, 1, 1, kit.trim, 8);
    socket.position.set(side * 0.34, 0.14, -0.75);
    g.add(socket);
  }
}

/** Para-brisa em meia esfera. */
export function addCanopy(g: THREE.Group, kit: PodKit, sx: number, sy: number, sz: number, y: number, z: number): void {
  const glass = new THREE.Mesh(new THREE.SphereGeometry(0.4, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), kit.glass);
  glass.scale.set(sx, sy, sz);
  glass.position.set(0, y, z);
  g.add(glass);
}

/** Luz traseira do cockpit. */
export function addRearLight(g: THREE.Group, mat: THREE.Material, r: number, y: number, z: number): void {
  const m = new THREE.Mesh(new THREE.CircleGeometry(r, 12), mat);
  m.position.set(0, y, z);
  g.add(m);
}

/** Espelha uma peça para os dois lados (x → ±x). */
export function mirrored(g: THREE.Group, make: (side: number) => THREE.Object3D): void {
  for (const side of [-1, 1]) g.add(make(side));
}
