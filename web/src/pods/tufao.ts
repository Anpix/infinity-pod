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
  intakeDisc,
  makeFan,
  zRing,
  zTube,
} from './parts';
import type { PodVariant } from './types';

/** Barris gordos com boca enorme e costelas de radiador; cockpit bolha. */
export const tufao: PodVariant = {
  id: 'tufao',
  name: 'Tufão',
  description: 'Turbinas-barril verde-oliva com bocal largo, aletas de radiador e frisos âmbar.',
  voice: 'tufao',
  palette: { hull: 0xa9b23a, accent: 0x4f6b26, dark: 0x26261f, trim: 0xffc93d },

  buildEngine(side, kit) {
    const group = new THREE.Group();
    // barril: largo na frente, afunilando para trás
    group.add(zTube(0.56, 0.5, 1.2, kit.hull, -0.7));
    group.add(zTube(0.5, 0.36, 1.25, kit.accent, 0.52));
    // costelas de radiador
    for (let i = 0; i < 5; i++) {
      group.add(zRing(0.565 - i * 0.008, 0.028, kit.dark, -1.12 + i * 0.2, 24));
    }
    group.add(zRing(0.47, 0.024, kit.trim, 0.0, 24));
    group.add(zRing(0.41, 0.02, kit.trim, 0.7, 24));
    // boca larga
    group.add(new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.12, 10, 26), kit.dark).translateZ(-HALF));
    group.add(intakeDisc(0.52, -HALF + 0.06, kit, 24));
    const fan = makeFan({
      blades: 13,
      radius: 0.48,
      bladeWidth: 0.08,
      pitch: 0.45,
      bladeMat: kit.hull,
      spinnerMat: kit.trim,
      spinnerR: 0.16,
      spinnerLen: 0.3,
    });
    group.add(fan);

    // três aletas largas e curtas
    const fins = addFins(group, {
      count: 3,
      radius: 0.47,
      z: 0.32,
      width: 0.5,
      length: 0.8,
      thick: 0.05,
      mats: [kit.accent, kit.hull, kit.hull],
    });

    // tanque lateral externo
    const tank = blob(0.16, 1, 1, 3.2, kit.dark, 10);
    tank.position.set(side * 0.55, -0.22, -0.5);
    group.add(tank);
    addArcEmitter(group, side, kit);
    addNozzle(group, kit, 0.38, 0.29, 0.4);
    return { group, fans: [fan], fins };
  },

  buildCockpit(kit) {
    const g = new THREE.Group();
    g.add(blob(0.62, 1.0, 0.68, 1.5, kit.accent, 20));
    const belly = blob(0.58, 0.95, 0.5, 1.4, kit.dark, 16);
    belly.position.y = -0.14;
    g.add(belly);
    const nose = blob(0.34, 1.1, 0.7, 1.2, kit.hull, 14);
    nose.position.set(0, -0.06, -0.95);
    g.add(nose);
    addCanopy(g, kit, 1.15, 1.0, 1.25, 0.22, -0.15);
    addPilot(g, kit, 0.34, 0.12);
    for (const side of [-1, 1]) {
      // entradas de ar laterais em pod
      const pod = blob(0.2, 1, 1, 2.2, kit.hull, 12);
      pod.position.set(side * 0.62, -0.05, 0.15);
      g.add(pod);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.035, 6, 14), kit.trim);
      ring.position.set(side * 0.62, -0.05, -0.28);
      g.add(ring);
      const stub = box(0.5, 0.06, 0.4, kit.hull);
      stub.position.set(side * 0.38, -0.04, 0.6);
      g.add(stub);
    }
    addBeamSockets(g, kit);
    const tail = box(0.08, 0.36, 0.5, kit.hull);
    tail.position.set(0, 0.5, 0.65);
    tail.rotation.x = -0.4;
    g.add(tail);
    addRearLight(g, new THREE.MeshBasicMaterial({ color: hdr(0xffb03a, 1.1) }), 0.16, 0, 0.92);
    return g;
  },
};
