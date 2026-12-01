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
  zCone,
  zRing,
  zTube,
} from './parts';
import type { PodVariant } from './types';

/** A nave original do jogo, reescrita no formato de variação (referência das demais). */
export const classic: PodVariant = {
  id: 'classic',
  name: 'Infinity',
  description: 'A original: turbinas cilíndricas prata com faixa laranja e cockpit em gota.',
  voice: 'classic',
  palette: { hull: 0xa8abb3, accent: 0xe0661a, dark: 0x1d1e24 },

  buildEngine(side, kit) {
    const group = new THREE.Group();
    group.add(zTube(0.46, 0.4, 2.6, kit.hull));
    group.add(zTube(0.468, 0.455, 0.46, kit.accent, -0.62, 16, true));
    group.add(zRing(0.445, 0.03, kit.trim, 0.28));
    group.add(zRing(0.468, 0.022, kit.trim, -0.95));
    group.add(new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.085, 8, 20), kit.dark).translateZ(-HALF));
    group.add(intakeDisc(0.42, -HALF + 0.04, kit));
    const fan = makeFan({ bladeMat: kit.hull, spinnerMat: kit.accent });
    group.add(fan);
    const fins = addFins(group, { mats: [kit.accent, kit.hull, kit.hull] });
    addArcEmitter(group, side, kit);
    addNozzle(group, kit);
    return { group, fans: [fan], fins };
  },

  buildCockpit(kit) {
    const g = new THREE.Group();
    g.add(blob(0.56, 0.95, 0.56, 1.95, kit.accent, 18));
    const belly = blob(0.5, 0.9, 0.42, 1.75, kit.dark, 14);
    belly.position.y = -0.12;
    g.add(belly);
    const nose = zCone(0.3, 0.9, kit.hull, -1.15, true, 10);
    nose.position.y = -0.02;
    nose.scale.set(1.2, 0.6, 1);
    g.add(nose);
    addCanopy(g, kit, 0.9, 0.72, 1.35, 0.2, -0.3);
    addPilot(g, kit);
    for (const side of [-1, 1]) {
      const fin = box(0.75, 0.05, 0.6, kit.hull);
      fin.position.set(side * 0.72, 0.02, 0.55);
      fin.rotation.z = side * 0.35;
      fin.rotation.y = side * -0.3;
      g.add(fin);
      const tip = box(0.06, 0.09, 0.5, kit.trim);
      tip.position.set(side * 1.07, 0.15, 0.6);
      g.add(tip);
    }
    addBeamSockets(g, kit);
    const tail = box(0.06, 0.5, 0.7, kit.accent);
    tail.position.set(0, 0.42, 0.85);
    tail.rotation.x = -0.35;
    g.add(tail);
    addRearLight(g, new THREE.MeshBasicMaterial({ color: hdr(0xff8a3a, 1.1) }), 0.13, 0, 1.08);
    return g;
  },
};
