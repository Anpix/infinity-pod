import * as THREE from 'three';
import { hdr } from '../particles';
import { HALF, addArcEmitter, addBeamSockets, addFins, addNozzle, blob, box, hexPanel, intakeDisc, makeFan, zRing, zTube } from './parts';
import type { PodVariant } from './types';

/** Janela octogonal com raios (a cara da nave): moldura escura, vidro e grade. Olha para -Z. */
function addPortWindow(g: THREE.Group, r: number, y: number, z: number, glass: THREE.Material, frame: THREE.Material): void {
  const pane = new THREE.CircleGeometry(r, 8);
  pane.rotateY(Math.PI);
  const glassMesh = new THREE.Mesh(pane, glass);
  glassMesh.position.set(0, y, z);
  g.add(glassMesh);
  for (let i = 0; i < 4; i++) {
    const spoke = box(0.028, r * 2, 0.02, frame);
    spoke.position.set(0, y, z - 0.01);
    spoke.rotation.z = (i * Math.PI) / 4;
    g.add(spoke);
  }
  const inner = new THREE.Mesh(new THREE.TorusGeometry(r * 0.4, 0.016, 4, 8), frame);
  inner.position.set(0, y, z - 0.01);
  g.add(inner);
}

/** Caça de painéis gêmeos: cabine em bola com janela octogonal e painéis hexagonais escuros em pé. */
export const sentinela: PodVariant = {
  id: 'sentinela',
  name: 'Sentinela',
  description: 'Cabine em bola, janela octogonal e painéis hexagonais em pé.',
  voice: 'sentinela',
  palette: { hull: 0x9aa6b4, accent: 0x5e6976, dark: 0x16181c, trim: 0x6dff7a, glass: 0x2a0f12 },

  buildEngine(side, kit) {
    const group = new THREE.Group();
    // motor de íons: tubo liso com uma bola na frente
    group.add(zTube(0.3, 0.3, 1.95, kit.hull, 0.3));
    const ball = blob(0.4, 1, 1, 1, kit.hull, 18);
    ball.position.z = -0.8;
    group.add(ball);
    group.add(zRing(0.305, 0.025, kit.accent, 0.0, 20));
    group.add(zRing(0.305, 0.025, kit.trim, 0.8, 20));
    // entrada octogonal: a "ventoinha" são os raios da janela
    group.add(zTube(0.25, 0.25, 0.14, kit.dark, -HALF + 0.13, 8));
    group.add(intakeDisc(0.22, -HALF + 0.055, kit, 8));
    const fan = makeFan({
      blades: 8,
      radius: 0.22,
      bladeWidth: 0.03,
      pitch: 0,
      bladeMat: kit.hull,
      spinnerMat: kit.hull,
      spinnerR: 0.07,
      spinnerLen: 0.2,
      z: -HALF + 0.045,
    });
    group.add(fan);

    // pilone + painel hexagonal em pé, do lado de fora
    const root = box(0.3, 0.32, 0.6, kit.hull);
    root.position.set(side * 0.36, 0, 0.1);
    group.add(root);
    const pylon = box(0.5, 0.2, 0.42, kit.accent);
    pylon.position.set(side * 0.5, 0, 0.1);
    group.add(pylon);
    const panel = hexPanel(0.8, 1.12, kit.dark, kit.hull);
    panel.position.set(side * 0.76, 0, 0.1);
    group.add(panel);

    // abas em cima e embaixo (abrem no turbo)
    const fins = addFins(group, {
      count: 2,
      radius: 0.3,
      z: 0.45,
      width: 0.3,
      length: 0.6,
      thick: 0.04,
      start: Math.PI / 2,
      mats: [kit.accent],
    });
    addArcEmitter(group, side, kit);
    addNozzle(group, kit, 0.3, 0.25, 0.42);
    return { group, fans: [fan], fins };
  },

  buildCockpit(kit) {
    const g = new THREE.Group();
    const R = 0.6;
    const Y = 0.1;
    const ball = blob(R, 1, 1, 1, kit.hull, 22);
    ball.position.y = Y;
    g.add(ball);
    const belt = new THREE.Mesh(new THREE.TorusGeometry(R + 0.005, 0.03, 6, 28), kit.accent);
    belt.rotation.x = Math.PI / 2;
    belt.position.y = Y;
    g.add(belt);

    // janela octogonal na frente
    const frame = zTube(0.36, 0.36, 0.16, kit.dark, -0.55, 8);
    frame.position.y = Y;
    g.add(frame);
    addPortWindow(g, 0.31, Y, -0.635, kit.glass, kit.hull);

    // escotilha no topo
    const hatch = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.07, 8), kit.accent);
    hatch.position.set(0, Y + R - 0.01, 0.05);
    g.add(hatch);

    // pilones e painéis pequenos: a cabine é a nave em miniatura
    for (const side of [-1, 1]) {
      const root = box(0.2, 0.3, 0.45, kit.hull);
      root.position.set(side * 0.6, Y, 0);
      g.add(root);
      const pylon = box(0.5, 0.16, 0.3, kit.accent);
      pylon.position.set(side * 0.76, Y, 0);
      g.add(pylon);
      const panel = hexPanel(0.46, 1.12, kit.dark, kit.hull);
      panel.position.set(side * 1.0, Y, 0);
      g.add(panel);
      // suporte dos conectores dos feixes
      const mount = box(0.07, 0.07, 0.4, kit.dark);
      mount.position.set(side * 0.34, 0.14, -0.58);
      g.add(mount);
    }
    addBeamSockets(g, kit);

    // dois motores de íons atrás
    const plate = zTube(0.3, 0.3, 0.1, kit.dark, 0.56, 8);
    plate.position.y = Y;
    g.add(plate);
    const ion = new THREE.MeshBasicMaterial({ color: hdr(0xff3a2a, 1.3) });
    for (const side of [-1, 1]) {
      const light = new THREE.Mesh(new THREE.CircleGeometry(0.07, 10), ion);
      light.position.set(side * 0.13, Y, 0.615);
      g.add(light);
    }
    return g;
  },
};
