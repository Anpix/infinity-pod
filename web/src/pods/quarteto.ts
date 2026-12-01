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

const STACK = 0.27;

/** Quatro turbinas pequenas (duas empilhadas por lado) que convergem num coletor. */
export const quarteto: PodVariant = {
  id: 'quarteto',
  name: 'Quarteto',
  description: 'Pares de turbinas empilhadas, armação exposta e coletor traseiro único.',
  voice: 'quarteto',
  palette: { hull: 0x8f8b82, accent: 0xd9822b, dark: 0x1f1d1c },

  buildEngine(side, kit) {
    const group = new THREE.Group();
    const fans: THREE.Object3D[] = [];
    for (const v of [1, -1]) {
      const y = v * STACK;
      const body = zTube(0.25, 0.22, 2.0, kit.hull, -0.25);
      body.position.y = y;
      group.add(body);
      const band = zTube(0.258, 0.255, 0.3, v > 0 ? kit.accent : kit.dark, -0.7, 14, true);
      band.position.y = y;
      group.add(band);
      const cowl = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.05, 6, 16), kit.dark);
      cowl.position.set(0, y, -HALF + 0.05);
      group.add(cowl);
      const intake = intakeDisc(0.23, -HALF + 0.08, kit, 14);
      intake.position.y = y;
      group.add(intake);
      const ring = zRing(0.24, 0.016, kit.trim, 0.2, 16);
      ring.position.y = y;
      group.add(ring);
      const fan = makeFan({
        blades: 7,
        radius: 0.21,
        bladeWidth: 0.05,
        bladeMat: kit.hull,
        spinnerMat: kit.accent,
        spinnerR: 0.08,
        spinnerLen: 0.22,
        z: -HALF + 0.03,
      });
      fan.position.y = y;
      group.add(fan);
      fans.push(fan);
    }
    // armação ligando o par
    for (const z of [-0.9, 0.1]) {
      const strut = box(0.08, STACK * 2, 0.12, kit.dark);
      strut.position.z = z;
      group.add(strut);
    }
    const spine = box(0.05, 0.05, 1.6, kit.accent);
    spine.position.set(side * 0.2, 0, -0.4);
    group.add(spine);

    // coletor traseiro: os dois dutos se juntam num bocal só
    const collector = blob(0.4, 0.9, 1.25, 1.1, kit.hull, 16);
    collector.position.z = 0.95;
    group.add(collector);
    group.add(zRing(0.36, 0.022, kit.trim, 0.95, 20));
    const fins = addFins(group, {
      count: 3,
      radius: 0.34,
      z: 0.95,
      width: 0.34,
      length: 0.62,
      start: -Math.PI / 2,
      mats: [kit.accent, kit.hull, kit.hull],
    });
    addArcEmitter(group, side, kit);
    addNozzle(group, kit, 0.33, 0.27, 0.42);
    return { group, fans, fins };
  },

  buildCockpit(kit) {
    const g = new THREE.Group();
    // cápsula pequena dentro de uma armação tubular
    g.add(blob(0.5, 0.85, 0.75, 1.3, kit.accent, 18));
    const belly = blob(0.46, 0.8, 0.5, 1.2, kit.dark, 14);
    belly.position.y = -0.16;
    g.add(belly);
    addCanopy(g, kit, 0.95, 0.85, 1.05, 0.18, -0.05);
    addPilot(g, kit, 0.34, 0.15);
    for (const side of [-1, 1]) {
      const rail = box(0.06, 0.06, 2.3, kit.hull);
      rail.position.set(side * 0.5, -0.12, -0.15);
      g.add(rail);
      const rail2 = box(0.05, 0.05, 1.4, kit.hull);
      rail2.position.set(side * 0.38, 0.3, 0.05);
      rail2.rotation.z = side * 0.3;
      g.add(rail2);
      const fin = box(0.55, 0.04, 0.38, kit.hull);
      fin.position.set(side * 0.72, -0.08, 0.7);
      fin.rotation.z = side * -0.2;
      g.add(fin);
      const tip = box(0.05, 0.08, 0.34, kit.trim);
      tip.position.set(side * 0.98, -0.03, 0.7);
      g.add(tip);
    }
    for (const z of [-1.2, 0.95]) {
      const cross = box(1.06, 0.06, 0.06, kit.dark);
      cross.position.set(0, -0.12, z);
      g.add(cross);
    }
    const nose = blob(0.18, 1.4, 0.8, 1.4, kit.hull, 10);
    nose.position.set(0, -0.12, -1.3);
    g.add(nose);
    addBeamSockets(g, kit);
    addRearLight(g, new THREE.MeshBasicMaterial({ color: hdr(0xff8a3a, 1.1) }), 0.12, 0, 0.66);
    return g;
  },
};
