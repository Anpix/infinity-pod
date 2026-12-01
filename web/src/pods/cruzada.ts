import * as THREE from 'three';
import { hdr } from '../particles';
import {
  HALF,
  addArcEmitter,
  addBeamSockets,
  addCanopy,
  addFins,
  addPilot,
  addRearLight,
  blob,
  box,
  intakeDisc,
  makeFan,
  tubeBetween,
  wedgePlate,
  zCone,
  zRing,
  zTube,
} from './parts';
import { POD_LAYOUT, type PodVariant } from './types';

/** Distância vertical de cada nacele ao eixo da turbina. */
const STACK = 0.27;
/** Abertura das asas em relação à horizontal. */
const SPLAY = 0.32;
/** Altura das saídas (as duas convergem para o eixo, onde nasce a chama). */
const EXHAUST = 0.16;

/** Ângulo de um pivô que aponta para fora (`side`) e para cima/baixo (`v`). */
const outward = (side: number, v: number, angle: number): number => (side > 0 ? v * angle : Math.PI - v * angle);

/** Caça de asas em X: quatro motores com entrada larga, asas abertas e canhões compridos nas pontas. */
export const cruzada: PodVariant = {
  id: 'cruzada',
  name: 'Asa Cruzada',
  description: 'Caça branco de quatro motores, asas em X e canhões nas pontas.',
  voice: 'cruzada',
  palette: { hull: 0xd8d5cb, accent: 0xb3261e, dark: 0x26282d, trim: 0xff5a4a, glass: 0x16262e },

  buildEngine(side, kit) {
    const group = new THREE.Group();
    const fans: THREE.Object3D[] = [];
    const fins: THREE.Mesh[] = [];
    const nozzleZ = POD_LAYOUT.nozzleZ;

    for (const v of [1, -1]) {
      const y = v * STACK;

      // nacele: entrada larga na frente
      const body = zTube(0.25, 0.25, 1.05, kit.hull, -0.75);
      body.position.y = y;
      group.add(body);
      const band = zTube(0.258, 0.258, 0.2, kit.accent, -0.45, 16, true);
      band.position.y = y;
      group.add(band);
      const cowl = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.05, 6, 18), kit.dark);
      cowl.position.set(0, y, -HALF + 0.03);
      group.add(cowl);
      const intake = intakeDisc(0.22, -HALF + 0.06, kit, 16);
      intake.position.y = y;
      group.add(intake);
      const fan = makeFan({
        blades: 8,
        radius: 0.21,
        bladeWidth: 0.045,
        bladeMat: kit.dark,
        spinnerMat: kit.hull,
        spinnerR: 0.07,
        spinnerLen: 0.24,
        z: -HALF + 0.02,
      });
      fan.position.y = y;
      group.add(fan);
      fans.push(fan);

      // propulsor fino atrás, convergindo para o eixo
      const step = zRing(0.21, 0.035, kit.hull, -0.23, 16);
      step.position.y = y;
      group.add(step);
      group.add(
        tubeBetween(new THREE.Vector3(0, y, -0.25), new THREE.Vector3(0, v * EXHAUST, nozzleZ - 0.28), 0.2, 0.14, kit.dark),
      );
      const flare = zTube(0.14, 0.17, 0.32, kit.hull, nozzleZ - 0.14, 12, true);
      flare.position.y = v * EXHAUST;
      group.add(flare);
      const core = new THREE.Mesh(new THREE.CircleGeometry(0.15, 12), kit.nozzleGlow);
      core.position.set(0, v * EXHAUST, nozzleZ);
      group.add(core);

      // asa: sai da nacele para fora, inclinada para cima (ou para baixo)
      const wing = new THREE.Group();
      wing.position.set(side * 0.2, y, 0.05);
      wing.rotation.z = outward(side, v, SPLAY);
      wing.add(wedgePlate(0.78, 0.98, 0.05, 0.95, kit.hull));
      const stripe = box(0.16, 0.058, 0.8, kit.accent);
      stripe.position.set(0.5, 0, 0.02);
      wing.add(stripe);
      // canhão na ponta
      const barrel = zTube(0.04, 0.04, 2.3, kit.hull, -0.55, 8);
      barrel.position.x = 0.9;
      wing.add(barrel);
      const breech = zTube(0.075, 0.075, 0.7, kit.dark, 0.2, 10);
      breech.position.x = 0.9;
      wing.add(breech);
      const muzzle = zCone(0.055, 0.16, kit.trim, -1.76, true, 8);
      muzzle.position.x = 0.9;
      wing.add(muzzle);
      const guard = box(0.18, 0.02, 0.02, kit.dark);
      guard.position.set(0.9, 0, -1.55);
      wing.add(guard);
      group.add(wing);

      // aba do propulsor (abre no turbo)
      fins.push(
        ...addFins(group, {
          count: 1,
          radius: 0.4,
          z: 0.45,
          width: 0.26,
          length: 0.6,
          thick: 0.035,
          start: (v * Math.PI) / 2,
          mats: [kit.accent],
        }),
      );
    }

    // armação ligando o par e pilone do emissor do arco
    const strut = box(0.1, STACK * 2, 0.3, kit.dark);
    strut.position.z = -0.7;
    group.add(strut);
    const pylon = box(0.3, 0.08, 0.4, kit.hull);
    pylon.position.set(-side * 0.26, 0, -0.3);
    group.add(pylon);
    addArcEmitter(group, side, kit);
    return { group, fans, fins };
  },

  buildCockpit(kit) {
    const g = new THREE.Group();
    // sextavado de topo plano e achatado: o giro vai na geometria para a escala não entortar a peça
    const flat = (m: THREE.Mesh): THREE.Mesh => {
      m.geometry.rotateZ(Math.PI / 6);
      m.scale.y = 0.8;
      return m;
    };
    /** Raio da fuselagem em z (fina na frente, larga atrás). */
    const radius = (z: number): number => 0.2 + (0.26 * (z + 0.7)) / 1.9;

    g.add(flat(zTube(0.2, 0.46, 1.9, kit.hull, 0.25, 6)));
    g.add(flat(zCone(0.2, 1.0, kit.hull, -1.2, true, 6)));
    g.add(flat(zCone(0.09, 0.44, kit.accent, -1.49, true, 6)));
    for (const [from, to] of [
      [-0.32, -0.08],
      [0.92, 1.1],
    ] as const) {
      g.add(flat(zTube(radius(from) + 0.007, radius(to) + 0.007, to - from, kit.accent, (from + to) / 2, 6, true)));
    }
    g.add(flat(zTube(0.47, 0.4, 0.3, kit.dark, 1.33, 6)));

    addCanopy(g, kit, 0.6, 0.8, 1.35, 0.2, 0.25);
    addPilot(g, kit, 0.3, 0.32);
    // copiloto-robô atrás da cabine
    const dome = blob(0.13, 1, 1, 1, kit.helmet, 12);
    dome.position.set(0, 0.3, 0.98);
    g.add(dome);
    const eye = box(0.06, 0.04, 0.04, kit.trim);
    eye.position.set(0, 0.36, 0.87);
    g.add(eye);

    // asinhas traseiras em X, com canhões curtos
    for (const side of [-1, 1]) {
      for (const v of [1, -1]) {
        const wing = new THREE.Group();
        wing.position.set(side * 0.3, v * 0.1, 0.85);
        wing.rotation.z = outward(side, v, 0.3);
        wing.add(wedgePlate(0.5, 0.68, 0.04, 0.6, kit.hull));
        const stripe = box(0.1, 0.048, 0.5, kit.accent);
        stripe.position.set(0.36, 0, 0.02);
        wing.add(stripe);
        const barrel = zTube(0.028, 0.028, 1.2, kit.dark, -0.35, 8);
        barrel.position.x = 0.64;
        wing.add(barrel);
        const muzzle = box(0.05, 0.05, 0.08, kit.trim);
        muzzle.position.set(0.64, 0, -0.97);
        wing.add(muzzle);
        g.add(wing);
      }
    }

    // travessa dos conectores dos feixes (a fuselagem é fina ali)
    const canard = box(0.78, 0.05, 0.14, kit.dark);
    canard.position.set(0, 0.1, -0.72);
    g.add(canard);
    addBeamSockets(g, kit);
    addRearLight(g, new THREE.MeshBasicMaterial({ color: hdr(0xff4a3a, 1.2) }), 0.14, 0, 1.49);
    return g;
  },
};
