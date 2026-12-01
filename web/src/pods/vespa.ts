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
  zTube,
} from './parts';
import type { PodVariant } from './types';

/** Turbinas ovoides listradas de amarelo e preto, com cone grande; cockpit com ferrão. */
export const vespa: PodVariant = {
  id: 'vespa',
  name: 'Vespa',
  description: 'Ovos listrados amarelo e preto com spinner gigante e cockpit de ferrão.',
  voice: 'vespa',
  palette: { hull: 0xe2b51f, accent: 0x1f1d1a, dark: 0x2b2620, trim: 0xfff07a },

  buildEngine(side, kit) {
    const group = new THREE.Group();
    const body = blob(0.5, 0.92, 0.92, 2.5, kit.hull, 20);
    body.position.z = 0.05;
    group.add(body);
    // listras pretas: faixas que seguem o perfil do ovo, um pouco por fora dele
    const profile = (z: number): number => 0.46 * Math.sqrt(Math.max(0, 1 - ((z - 0.05) / 1.25) ** 2)) + 0.012;
    for (const z of [-0.6, -0.1, 0.4]) {
      group.add(zTube(profile(z - 0.1), profile(z + 0.1), 0.2, kit.accent, z, 20, true));
    }
    // cone gigante com pás em volta
    const fan = makeFan({
      blades: 10,
      radius: 0.4,
      bladeWidth: 0.06,
      pitch: 0.55,
      bladeMat: kit.accent,
      spinnerMat: kit.hull,
      spinnerR: 0.26,
      spinnerLen: 0.7,
      z: -HALF + 0.12,
    });
    const tip = zCone(0.1, 0.22, kit.accent, -0.38, true, 12);
    fan.add(tip);
    group.add(fan);
    group.add(new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.05, 8, 20), kit.dark).translateZ(-HALF + 0.2));

    // asinhas translúcidas em cima (aletas)
    const fins: THREE.Mesh[] = [];
    for (const lean of [-0.5, 0.5]) {
      fins.push(
        ...addFins(group, {
          count: 1,
          radius: 0.4,
          z: -0.2,
          width: 0.5,
          length: 0.9,
          thick: 0.02,
          start: Math.PI / 2 + lean,
          mats: [kit.accent],
        }),
      );
    }
    for (const f of addFins(group, {
      count: 1,
      radius: 0.38,
      z: 0.5,
      width: 0.3,
      length: 0.55,
      start: -Math.PI / 2,
      mats: [kit.accent],
    }))
      fins.push(f);
    addArcEmitter(group, side, kit);
    addNozzle(group, kit, 0.34, 0.27, 0.45);
    return { group, fans: [fan], fins };
  },

  buildCockpit(kit) {
    const g = new THREE.Group();
    // tórax + abdômen
    const front = blob(0.5, 0.9, 0.62, 1.15, kit.hull, 18);
    front.position.z = -0.35;
    g.add(front);
    const back = blob(0.48, 0.85, 0.6, 1.25, kit.hull, 18);
    back.position.z = 0.55;
    g.add(back);
    for (const z of [0.3, 0.7]) {
      const band = blob(0.485, 0.86, 0.61, 0.22, kit.accent, 18);
      band.position.z = z;
      g.add(band);
    }
    const belly = blob(0.46, 0.85, 0.4, 1.8, kit.dark, 14);
    belly.position.set(0, -0.14, 0.1);
    g.add(belly);
    const stinger = zCone(0.1, 0.6, kit.accent, 1.35, false, 8);
    g.add(stinger);
    const nose = zCone(0.22, 0.6, kit.accent, -1.15, true, 12);
    nose.scale.set(1.2, 0.8, 1);
    g.add(nose);
    addCanopy(g, kit, 0.95, 0.8, 1.2, 0.18, -0.4);
    addPilot(g, kit, 0.34, 0.05);
    for (const side of [-1, 1]) {
      const wing = blob(0.4, 1.6, 0.08, 0.8, kit.glass, 12);
      wing.position.set(side * 0.75, 0.18, 0.35);
      wing.rotation.y = side * -0.35;
      wing.rotation.z = side * 0.2;
      g.add(wing);
      const antenna = box(0.025, 0.025, 0.5, kit.trim);
      antenna.position.set(side * 0.15, 0.2, -1.2);
      antenna.rotation.set(0.5, side * 0.3, 0);
      g.add(antenna);
    }
    addBeamSockets(g, kit);
    const tail = box(0.06, 0.3, 0.4, kit.accent);
    tail.position.set(0, 0.36, 0.55);
    tail.rotation.x = -0.3;
    g.add(tail);
    addRearLight(g, new THREE.MeshBasicMaterial({ color: hdr(0xffe03a, 1.2) }), 0.1, 0.02, 1.15);
    return g;
  },
};
