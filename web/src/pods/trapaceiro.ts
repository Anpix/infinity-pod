import * as THREE from 'three';
import { hdr } from '../particles';
import {
  HALF,
  addArcEmitter,
  addBeamSockets,
  addCanopy,
  addFins,
  addNozzle,
  addPilot,
  addRearLight,
  blob,
  box,
  makeFan,
  wedgePlate,
  zCone,
  zRing,
  zTube,
} from './parts';
import type { PodVariant } from './types';

/** Ângulo de um pivô que aponta para fora (`side`) e para cima/baixo (`v`). */
const outward = (side: number, v: number, angle: number): number => (side > 0 ? v * angle : Math.PI - v * angle);

/** Motores enormes abertos em X: quatro carenagens laranja com grelhas em volta de um miolo exposto. */
export const trapaceiro: PodVariant = {
  id: 'trapaceiro',
  name: 'Trapaceiro',
  description: 'Motores laranja abertos em X, grelhas pretas e motor em batidas.',
  voice: 'trapaceiro',
  palette: { hull: 0xf5861c, accent: 0xe9dfc8, dark: 0x1c1a1b, trim: 0xc77bff, glass: 0x2a1a10 },

  buildEngine(side, kit) {
    const group = new THREE.Group();
    // miolo exposto com anéis
    const coreR = (z: number): number => 0.24 + (0.06 * (z + 1.25)) / 2.5;
    group.add(zTube(0.24, 0.3, 2.5, kit.dark, 0));
    for (const z of [-0.8, -0.35, 0.1, 0.55]) group.add(zRing(coreR(z) + 0.01, 0.035, kit.accent, z, 18));
    group.add(zRing(0.3, 0.025, kit.trim, 0.95, 18));

    // entrada com espigão comprido
    group.add(new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.06, 6, 18), kit.dark).translateZ(-HALF + 0.02));
    const fan = makeFan({
      blades: 8,
      radius: 0.3,
      bladeWidth: 0.07,
      pitch: 0.6,
      bladeMat: kit.accent,
      spinnerMat: kit.hull,
      spinnerR: 0.11,
      spinnerLen: 0.75,
      z: -HALF - 0.03,
    });
    group.add(fan);

    // quatro carenagens em X (estreitas na frente, largas atrás)
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      const cowl = new THREE.Group();
      cowl.rotation.z = a;
      cowl.position.set(Math.cos(a) * 0.16, Math.sin(a) * 0.16, -0.05);
      cowl.add(wedgePlate(0.42, 0.74, 0.11, 2.3, kit.hull));
      // grelhas pretas (atravessam a chapa: aparecem nas duas faces)
      for (const z of [-0.25, 0.1, 0.45]) {
        const louver = box(0.34, 0.125, 0.16, kit.dark);
        louver.position.set(0.36, 0, z);
        cowl.add(louver);
      }
      const tip = box(0.2, 0.118, 0.5, kit.accent);
      tip.position.set(0.56, 0, 0.88);
      cowl.add(tip);
      group.add(cowl);
    }

    // abas claras em cima e embaixo, entre as carenagens (abrem no turbo)
    const fins = addFins(group, {
      count: 2,
      radius: 0.32,
      z: 0.5,
      width: 0.3,
      length: 0.72,
      thick: 0.045,
      start: Math.PI / 2,
      mats: [kit.accent],
    });

    const pylon = box(0.2, 0.08, 0.3, kit.dark);
    pylon.position.set(-side * 0.33, 0, -0.3);
    group.add(pylon);
    addArcEmitter(group, side, kit);
    addNozzle(group, kit, 0.32, 0.26, 0.45);
    return { group, fans: [fan], fins };
  },

  buildCockpit(kit) {
    const g = new THREE.Group();
    g.add(blob(0.5, 0.9, 0.62, 1.55, kit.hull, 18));
    const belly = blob(0.46, 0.86, 0.42, 1.45, kit.dark, 14);
    belly.position.y = -0.14;
    g.add(belly);
    // nariz em cunha (giro na geometria, depois achata)
    const nose = zCone(0.3, 0.8, kit.hull, -0.95, true, 4);
    nose.geometry.rotateZ(Math.PI / 4);
    nose.scale.set(1.25, 0.5, 1);
    nose.position.y = -0.04;
    g.add(nose);
    const noseTip = zCone(0.135, 0.34, kit.accent, -1.19, true, 4);
    noseTip.geometry.rotateZ(Math.PI / 4);
    noseTip.scale.set(1.25, 0.5, 1);
    noseTip.position.y = -0.04;
    g.add(noseTip);
    addCanopy(g, kit, 0.72, 0.62, 1.05, 0.2, -0.2);
    addPilot(g, kit, 0.34, 0.2);

    for (const side of [-1, 1]) {
      // orelhas em V: o mesmo X dos motores
      for (const v of [1, -1]) {
        const ear = new THREE.Group();
        ear.position.set(side * 0.3, v * 0.08, 0.45);
        ear.rotation.z = outward(side, v, 0.6);
        ear.add(wedgePlate(0.35, 0.62, 0.06, 1.0, kit.hull));
        const louver = box(0.26, 0.07, 0.14, kit.dark);
        louver.position.set(0.28, 0, 0.1);
        ear.add(louver);
        const tip = box(0.14, 0.066, 0.36, kit.accent);
        tip.position.set(0.44, 0, 0.3);
        ear.add(tip);
        g.add(ear);
      }
      // escapamentos
      const pipe = zTube(0.06, 0.07, 0.7, kit.dark, 0.7, 8);
      pipe.position.set(side * 0.2, 0.2, 0.7);
      pipe.rotation.x = -0.2;
      g.add(pipe);
    }

    // travessa dos conectores dos feixes
    const bar = box(0.78, 0.06, 0.16, kit.dark);
    bar.position.set(0, 0.06, -0.72);
    g.add(bar);
    addBeamSockets(g, kit);
    addRearLight(g, new THREE.MeshBasicMaterial({ color: hdr(0xb47bff, 1.3) }), 0.12, 0, 0.78);
    return g;
  },
};
