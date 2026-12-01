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
  zCone,
  zTube,
} from './parts';
import type { PodVariant } from './types';

/** Turbinas sextavadas com mandíbulas laterais enormes que abrem no turbo; cockpit em cunha. */
export const brasa: PodVariant = {
  id: 'brasa',
  name: 'Brasa',
  description: 'Casco sextavado vermelho-escuro com mandíbulas laterais laranja e cockpit em cunha.',
  voice: 'brasa',
  palette: { hull: 0x7a2418, accent: 0xe3661c, dark: 0x1a1412, trim: 0xffa23a },

  buildEngine(side, kit) {
    const group = new THREE.Group();
    // corpo sextavado (6 lados)
    const body = zTube(0.48, 0.38, 2.4, kit.hull, 0.1, 6);
    body.rotation.z = Math.PI / 6;
    group.add(body);
    const plate = zTube(0.5, 0.47, 0.5, kit.dark, -0.4, 6, true);
    plate.rotation.z = Math.PI / 6;
    group.add(plate);
    // frisos em V no casco
    for (const z of [0.25, 0.55]) {
      const chev = box(0.06, 0.04, 0.5, kit.trim);
      chev.position.set(0, 0.44 - (z - 0.25) * 0.15, z);
      chev.rotation.y = 0.0;
      group.add(chev);
    }
    // boca sextavada
    const cowl = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.09, 4, 6), kit.dark);
    cowl.rotation.z = Math.PI / 6;
    cowl.position.z = -HALF + 0.1;
    group.add(cowl);
    group.add(intakeDisc(0.44, -HALF + 0.12, kit, 6).rotateZ(Math.PI / 6));
    const fan = makeFan({
      blades: 6,
      radius: 0.4,
      bladeWidth: 0.1,
      pitch: 0.6,
      bladeMat: kit.accent,
      spinnerMat: kit.dark,
      spinnerR: 0.12,
      spinnerLen: 0.32,
      z: -HALF + 0.08,
    });
    group.add(fan);

    // lâmina de ataque sobre a entrada
    const blade = zCone(0.1, 0.9, kit.accent, -HALF - 0.15, true, 4);
    blade.scale.set(0.6, 1.8, 1);
    blade.position.y = 0.38;
    group.add(blade);

    // mandíbulas: duas aletas grandes laterais + uma pequena em cima
    const jaws = addFins(group, {
      count: 2,
      radius: 0.46,
      z: -0.2,
      width: 0.62,
      length: 1.35,
      thick: 0.05,
      start: 0,
      mats: [kit.accent],
    });
    const top = addFins(group, {
      count: 1,
      radius: 0.42,
      z: 0.45,
      width: 0.3,
      length: 0.7,
      start: Math.PI / 2,
      mats: [kit.hull],
    });
    addArcEmitter(group, side, kit);
    addNozzle(group, kit, 0.36, 0.28, 0.42);
    return { group, fans: [fan], fins: [...jaws, ...top] };
  },

  buildCockpit(kit) {
    const g = new THREE.Group();
    // cunha: casco sextavado achatado
    // o giro vai na geometria: girar a malha depois de achatar deixava o sextavado torto
    const hull = zTube(0.32, 0.58, 2.1, kit.hull, 0.05, 6);
    hull.geometry.rotateZ(Math.PI / 6);
    hull.scale.set(1.25, 0.6, 1);
    g.add(hull);
    const deck = box(0.7, 0.06, 1.6, kit.accent);
    deck.position.set(0, 0.2, 0.15);
    g.add(deck);
    const belly = box(0.8, 0.14, 1.9, kit.dark);
    belly.position.set(0, -0.26, 0.1);
    g.add(belly);
    const nose = zCone(0.3, 0.95, kit.accent, -1.4, true, 4);
    nose.geometry.rotateZ(Math.PI / 4);
    nose.scale.set(1.3, 0.55, 1);
    g.add(nose);
    // para-brisa facetado
    const glassGeo = new THREE.ConeGeometry(0.34, 0.8, 4, 1);
    glassGeo.rotateY(Math.PI / 4);
    const glass = new THREE.Mesh(glassGeo, kit.glass);
    glass.rotation.x = -Math.PI / 2 + 0.25;
    glass.scale.set(1, 1, 0.55);
    glass.position.set(0, 0.32, -0.2);
    g.add(glass);
    addPilot(g, kit, 0.38, 0.3);
    for (const side of [-1, 1]) {
      const fin = box(0.7, 0.05, 0.75, kit.hull);
      fin.position.set(side * 0.68, -0.02, 0.6);
      fin.rotation.z = side * -0.25;
      fin.rotation.y = side * -0.35;
      g.add(fin);
      const spike = zCone(0.06, 0.5, kit.trim, 0.5, true, 4);
      spike.position.set(side * 1.0, -0.12, 0.55);
      g.add(spike);
    }
    addBeamSockets(g, kit);
    addRearLight(g, new THREE.MeshBasicMaterial({ color: hdr(0xff5a1a, 1.3) }), 0.14, 0, 1.12);
    return g;
  },
};
