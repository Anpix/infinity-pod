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
  zCone,
  zRing,
  zTube,
} from './parts';
import type { PodVariant } from './types';

/** Agulhas finas e compridas com cone de ataque na frente; cockpit em dardo. */
export const lanca: PodVariant = {
  id: 'lanca',
  name: 'Lança',
  description: 'Turbinas-agulha brancas com ponta vermelha e rotor exposto atrás do cone.',
  palette: { hull: 0xe6e2d8, accent: 0xc4231b, dark: 0x22232a, trim: 0xff6a4a },

  buildEngine(side, kit) {
    const group = new THREE.Group();
    // corpo fino, levemente afunilado para trás
    group.add(zTube(0.34, 0.29, 2.2, kit.hull, 0.1));
    group.add(zTube(0.35, 0.345, 0.22, kit.accent, -0.15, 16, true));
    group.add(zTube(0.33, 0.325, 0.14, kit.accent, 0.55, 16, true));
    group.add(zRing(0.34, 0.018, kit.trim, 0.25));
    // colar de entrada logo atrás do rotor
    group.add(zRing(0.35, 0.05, kit.dark, -HALF + 0.32));

    // o cone de ataque É o spinner do rotor (gira junto)
    const fan = makeFan({
      blades: 12,
      radius: 0.44,
      bladeWidth: 0.05,
      pitch: 0.7,
      bladeMat: kit.dark,
      spinnerMat: kit.accent,
      spinnerR: 0.3,
      spinnerLen: 1.0,
      z: -HALF + 0.3,
    });
    const stripe = zCone(0.16, 0.36, kit.hull, -0.55, true, 12);
    fan.add(stripe);
    group.add(fan);

    // quatro aletas finas em X
    const fins = addFins(group, {
      count: 4,
      radius: 0.32,
      z: 0.55,
      width: 0.26,
      length: 0.72,
      thick: 0.03,
      start: Math.PI / 4,
      mats: [kit.accent, kit.hull],
    });

    // pilone do emissor do arco (corpo é mais fino que o raio de referência)
    const pylon = box(0.14, 0.06, 0.5, kit.hull);
    pylon.position.set(-side * 0.36, 0, -0.3);
    group.add(pylon);
    addArcEmitter(group, side, kit);
    addNozzle(group, kit, 0.3, 0.27, 0.5);
    return { group, fans: [fan], fins };
  },

  buildCockpit(kit) {
    const g = new THREE.Group();
    g.add(blob(0.46, 0.78, 0.5, 2.35, kit.hull, 18));
    const stripe = blob(0.465, 0.3, 0.505, 2.3, kit.accent, 14);
    stripe.position.y = 0.005;
    g.add(stripe);
    const belly = blob(0.42, 0.72, 0.36, 2.1, kit.dark, 14);
    belly.position.y = -0.1;
    g.add(belly);
    const nose = zCone(0.2, 1.3, kit.accent, -1.55, true, 10);
    nose.scale.set(1.1, 0.7, 1);
    g.add(nose);
    addCanopy(g, kit, 0.72, 0.62, 1.15, 0.16, -0.25);
    addPilot(g, kit, 0.32, 0.25);
    for (const side of [-1, 1]) {
      // asas enflechadas para trás
      const wing = box(0.8, 0.04, 0.42, kit.hull);
      wing.position.set(side * 0.62, -0.02, 0.75);
      wing.rotation.y = side * 0.55;
      wing.rotation.z = side * 0.12;
      g.add(wing);
      const tip = box(0.05, 0.05, 0.36, kit.trim);
      tip.position.set(side * 0.98, 0.04, 0.98);
      tip.rotation.y = side * 0.55;
      g.add(tip);
      // derivas duplas
      const tail = box(0.04, 0.42, 0.5, kit.accent);
      tail.position.set(side * 0.22, 0.34, 0.95);
      tail.rotation.x = -0.45;
      tail.rotation.z = side * -0.25;
      g.add(tail);
    }
    addBeamSockets(g, kit);
    addRearLight(g, new THREE.MeshBasicMaterial({ color: hdr(0xff4a2a, 1.2) }), 0.11, 0, 1.17);
    return g;
  },
};
