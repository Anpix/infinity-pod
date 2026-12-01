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

/** Turbinas aerodinâmicas roxas com lâmina dorsal alta; cockpit achatado tipo arraia. */
export const cometa: PodVariant = {
  id: 'cometa',
  name: 'Cometa',
  description: 'Fuselagem roxa com lâminas dorsais magenta e cockpit achatado em arraia.',
  voice: 'cometa',
  palette: { hull: 0x6a47a6, accent: 0xd94fb0, dark: 0x1c1626, trim: 0xc58bff, glass: 0x2a1240 },

  buildEngine(side, kit) {
    const group = new THREE.Group();
    // frente afilada + corpo + cauda afunilada
    group.add(zTube(0.3, 0.44, 0.7, kit.hull, -0.95));
    group.add(zTube(0.44, 0.42, 1.0, kit.hull, -0.1));
    group.add(zTube(0.42, 0.32, 0.7, kit.accent, 0.75));
    group.add(zRing(0.44, 0.022, kit.trim, -0.6, 22));
    group.add(zRing(0.43, 0.022, kit.trim, 0.4, 22));
    group.add(new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.05, 8, 18), kit.dark).translateZ(-HALF + 0.05));
    group.add(intakeDisc(0.29, -HALF + 0.08, kit, 16));
    const fan = makeFan({
      blades: 8,
      radius: 0.28,
      bladeWidth: 0.05,
      pitch: 0.6,
      bladeMat: kit.trim,
      spinnerMat: kit.accent,
      spinnerR: 0.1,
      spinnerLen: 0.4,
      z: -HALF + 0.02,
    });
    group.add(fan);

    // lâmina dorsal alta (fixa), inclinada para trás
    const blade = box(0.04, 0.75, 1.5, kit.accent);
    blade.position.set(0, 0.68, -0.15);
    blade.rotation.x = 0.18;
    group.add(blade);
    const bladeTip = box(0.05, 0.05, 1.1, kit.trim);
    bladeTip.position.set(0, 1.06, 0.0);
    bladeTip.rotation.x = 0.18;
    group.add(bladeTip);
    // quilha inferior
    const keel = zCone(0.08, 1.0, kit.dark, 0.2, false, 4);
    keel.scale.set(0.5, 3, 1);
    keel.position.y = -0.46;
    group.add(keel);

    const fins = addFins(group, {
      count: 1,
      radius: 0.4,
      z: 0.45,
      width: 0.36,
      length: 0.85,
      thick: 0.03,
      start: -Math.PI / 2 + 0.7,
      mats: [kit.hull],
    });
    for (const f of addFins(group, {
      count: 1,
      radius: 0.4,
      z: 0.45,
      width: 0.36,
      length: 0.85,
      thick: 0.03,
      start: -Math.PI / 2 - 0.7,
      mats: [kit.hull],
    }))
      fins.push(f);
    addArcEmitter(group, side, kit);
    addNozzle(group, kit, 0.3, 0.27, 0.45);
    return { group, fans: [fan], fins };
  },

  buildCockpit(kit) {
    const g = new THREE.Group();
    // arraia: corpo largo e baixo
    g.add(blob(0.6, 1.45, 0.38, 1.9, kit.hull, 20));
    const ridge = blob(0.4, 0.8, 0.6, 1.9, kit.accent, 16);
    ridge.position.y = 0.04;
    g.add(ridge);
    const belly = blob(0.55, 1.3, 0.28, 1.7, kit.dark, 16);
    belly.position.y = -0.08;
    g.add(belly);
    const nose = zCone(0.25, 0.9, kit.accent, -1.3, true, 10);
    nose.scale.set(1.6, 0.45, 1);
    g.add(nose);
    addCanopy(g, kit, 0.8, 0.62, 1.4, 0.16, -0.3);
    addPilot(g, kit, 0.32, 0.25);
    for (const side of [-1, 1]) {
      const edge = box(0.05, 0.04, 1.4, kit.trim);
      edge.position.set(side * 0.82, 0.0, 0.05);
      edge.rotation.y = side * 0.25;
      g.add(edge);
      const tail = box(0.04, 0.55, 0.6, kit.accent);
      tail.position.set(side * 0.3, 0.32, 0.95);
      tail.rotation.x = -0.6;
      tail.rotation.z = side * -0.35;
      g.add(tail);
    }
    addBeamSockets(g, kit);
    addRearLight(g, new THREE.MeshBasicMaterial({ color: hdr(0xd36bff, 1.3) }), 0.13, 0, 1.14);
    return g;
  },
};
