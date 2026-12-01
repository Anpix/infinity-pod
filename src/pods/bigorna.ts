import * as THREE from 'three';
import { hdr } from '../particles';
import {
  HALF,
  addArcEmitter,
  addBeamSockets,
  addFins,
  addNozzle,
  addPilot,
  addRearLight,
  box,
  intakeDisc,
  makeFan,
  zTube,
} from './parts';
import type { PodVariant } from './types';

/** Blocos industriais quadrados, tubulação exposta e chapas parafusadas; cockpit-cabine. */
export const bigorna: PodVariant = {
  id: 'bigorna',
  name: 'Bigorna',
  description: 'Turbinas-caixa de aço com tubos externos, faixas de ferrugem e cabine com santo-antônio.',
  palette: { hull: 0x6f747a, accent: 0xc8551c, dark: 0x18191b, trim: 0xffb347 },

  buildEngine(side, kit) {
    const group = new THREE.Group();
    // bloco principal
    const block = box(0.82, 0.82, 2.0, kit.hull);
    block.position.z = -0.2;
    group.add(block);
    // chapas laterais e faixas
    for (const z of [-0.75, 0.25]) {
      const band = box(0.86, 0.86, 0.22, kit.accent);
      band.position.z = z;
      group.add(band);
    }
    const plate = box(0.9, 0.12, 1.2, kit.dark);
    plate.position.set(0, 0.42, -0.3);
    group.add(plate);
    // rebites (frisos luminosos)
    for (const x of [-0.3, 0.3]) {
      for (const z of [-1.0, -0.45, 0.4]) {
        const bolt = box(0.07, 0.03, 0.07, kit.trim);
        bolt.position.set(x, 0.49, z);
        group.add(bolt);
      }
    }
    // moldura quadrada da entrada com ventoinha redonda
    const frame = box(0.92, 0.92, 0.14, kit.dark);
    frame.position.z = -HALF + 0.05;
    group.add(frame);
    group.add(intakeDisc(0.4, -HALF - 0.025, kit, 20));
    const fan = makeFan({
      blades: 5,
      radius: 0.38,
      bladeWidth: 0.12,
      pitch: 0.35,
      bladeMat: kit.hull,
      spinnerMat: kit.accent,
      spinnerR: 0.14,
      spinnerLen: 0.24,
      z: -HALF - 0.06,
    });
    group.add(fan);

    // tubulação externa
    for (const [x, y] of [
      [0.48, -0.28],
      [-0.48, -0.28],
    ] as const) {
      const pipe = zTube(0.06, 0.06, 2.2, kit.dark, 0.05, 8);
      pipe.position.set(x, y, 0.05);
      group.add(pipe);
    }
    // transição bloco -> bocal redondo
    group.add(zTube(0.44, 0.36, 0.5, kit.hull, 1.0, 8));

    // quatro chapas de freio, uma por face
    const fins = addFins(group, {
      count: 4,
      radius: 0.42,
      z: 0.0,
      width: 0.6,
      length: 0.75,
      thick: 0.05,
      start: 0,
      mats: [kit.accent, kit.hull],
    });
    addArcEmitter(group, side, kit, kit.accent);
    addNozzle(group, kit, 0.38, 0.3, 0.42);
    return { group, fans: [fan], fins };
  },

  buildCockpit(kit) {
    const g = new THREE.Group();
    const tub = box(0.95, 0.42, 2.0, kit.accent);
    tub.position.set(0, -0.02, 0.1);
    g.add(tub);
    const floor = box(1.05, 0.14, 2.2, kit.dark);
    floor.position.set(0, -0.26, 0.05);
    g.add(floor);
    const nose = box(0.75, 0.3, 0.6, kit.hull);
    nose.position.set(0, -0.08, -1.15);
    nose.rotation.x = 0.25;
    g.add(nose);
    const bumper = box(1.0, 0.1, 0.12, kit.dark);
    bumper.position.set(0, -0.18, -1.45);
    g.add(bumper);
    // para-brisa plano inclinado
    const glass = box(0.8, 0.36, 0.04, kit.glass);
    glass.position.set(0, 0.32, -0.35);
    glass.rotation.x = -0.6;
    g.add(glass);
    addPilot(g, kit, 0.36, 0.2);
    // santo-antônio
    for (const side of [-1, 1]) {
      const post = box(0.06, 0.55, 0.06, kit.hull);
      post.position.set(side * 0.4, 0.42, 0.45);
      g.add(post);
      const pipe = zTube(0.05, 0.05, 1.6, kit.dark, 0.1, 8);
      pipe.position.set(side * 0.55, -0.12, 0.1);
      g.add(pipe);
      const fin = box(0.5, 0.06, 0.5, kit.hull);
      fin.position.set(side * 0.7, 0.0, 0.85);
      g.add(fin);
      const tip = box(0.06, 0.1, 0.46, kit.trim);
      tip.position.set(side * 0.96, 0.05, 0.85);
      g.add(tip);
    }
    const bar = box(0.86, 0.06, 0.06, kit.hull);
    bar.position.set(0, 0.7, 0.45);
    g.add(bar);
    addBeamSockets(g, kit);
    addRearLight(g, new THREE.MeshBasicMaterial({ color: hdr(0xff8a3a, 1.1) }), 0.13, 0, 1.12);
    return g;
  },
};
