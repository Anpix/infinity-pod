import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { CONFIG } from '../config';
import { assemblePod, type AssembledPod } from './assemble';
import { POD_VARIANTS } from './index';

/**
 * Vitrine das variações (só em dev): http://localhost:5173/src/pods/showroom.html
 * "Todas" põe as naves lado a lado para comparar silhueta e tamanho.
 */

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a140a);
scene.fog = new THREE.Fog(0x2a140a, 30, 90);
scene.add(new THREE.HemisphereLight(0xffe2c0, 0x5a2a14, 1.4));
const sun = new THREE.DirectionalLight(0xfff0dc, 2.4);
sun.position.set(-6, 10, -4);
scene.add(sun);

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(60, 48).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0xa8582a, roughness: 0.95 }),
);
scene.add(ground);

const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
camera.position.set(6.5, 4, 8);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, CONFIG.pod.hoverHeight, 0.3);
controls.enableDamping = true;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.8;

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.5, 1.0));
composer.addPass(new OutputPass());

let pods: AssembledPod[] = [];
let current = 0;
let showAll = false;
let turbo = 0;
let turboHeld = false;

const ui = document.getElementById('ui')!;
const title = document.querySelector('#info b')!;
const desc = document.querySelector('#info span')!;
const buttons: HTMLButtonElement[] = [];

function show(): void {
  for (const p of pods) {
    scene.remove(p.root);
    p.dispose();
  }
  const list = showAll ? POD_VARIANTS : [POD_VARIANTS[current]];
  const cols = 3;
  pods = list.map((v, i) => {
    const p = assemblePod(v);
    if (showAll) {
      p.root.position.set(((i % cols) - (cols - 1) / 2) * 5, 0, (Math.floor(i / cols) - 1) * 9);
    }
    p.root.position.y = CONFIG.pod.hoverHeight;
    scene.add(p.root);
    return p;
  });
  buttons.forEach((b, i) => b.classList.toggle('on', showAll ? i === buttons.length - 1 : i === current));
  const v = POD_VARIANTS[current];
  title.textContent = showAll ? 'Todas as naves' : v.name;
  desc.textContent = showAll ? 'Mesmo layout e mesma hitbox — só o visual muda.' : v.description;
  if (showAll) {
    controls.target.set(0, CONFIG.pod.hoverHeight, 0);
    camera.position.set(14, 17, 22);
  } else {
    controls.target.set(0, CONFIG.pod.hoverHeight, 0.3);
    camera.position.set(6.5, 4, 8);
  }
}

POD_VARIANTS.forEach((v, i) => {
  const b = document.createElement('button');
  b.textContent = v.name;
  b.onclick = () => {
    showAll = false;
    current = i;
    show();
  };
  ui.append(b);
  buttons.push(b);
});
const allBtn = document.createElement('button');
allBtn.textContent = 'Todas lado a lado';
allBtn.onclick = () => {
  showAll = !showAll;
  show();
};
ui.append(allBtn);
buttons.push(allBtn);

addEventListener('keydown', (e) => {
  if (e.code === 'Space') turboHeld = true;
  if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') {
    current = (current + (e.code === 'ArrowRight' ? 1 : -1) + POD_VARIANTS.length) % POD_VARIANTS.length;
    showAll = false;
    show();
  }
});
addEventListener('keyup', (e) => {
  if (e.code === 'Space') turboHeld = false;
});

function resize(): void {
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();
show();

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), CONFIG.maxDelta);
  const t = clock.elapsedTime;
  turbo += ((turboHeld ? 1 : 0) - turbo) * Math.min(1, dt * 6);
  for (const p of pods) p.update(dt, t, turbo);
  controls.update();
  composer.render();
});

// acesso para inspeção manual no console
(window as unknown as { __hangar: unknown }).__hangar = {
  select(id: string) {
    const i = POD_VARIANTS.findIndex((v) => v.id === id);
    if (i >= 0) {
      current = i;
      showAll = false;
      show();
    }
  },
  all() {
    showAll = true;
    show();
  },
  setTurbo(on: boolean) {
    turboHeld = on;
  },
  /** Câmera fixa para conferir simetria: azimute (0 = de trás, 180 = de frente), elevação e distância. */
  view(azimuth = 0, elevation = 15, distance = 10) {
    controls.autoRotate = false;
    const az = (azimuth * Math.PI) / 180;
    const el = (elevation * Math.PI) / 180;
    camera.position.set(
      controls.target.x + Math.sin(az) * Math.cos(el) * distance,
      controls.target.y + Math.sin(el) * distance,
      controls.target.z + Math.cos(az) * Math.cos(el) * distance,
    );
  },
};
