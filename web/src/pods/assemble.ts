import * as THREE from 'three';
import { CONFIG, lerp } from '../config';
import { getGlowTexture, hdr } from '../particles';
import { POD_LAYOUT, createPodKit, type EngineParts, type PodVariant } from './types';

/**
 * Monta uma variação completa (turbinas + feixes + arco + cockpit + chamas) para vitrine/prévia.
 * As partes "de jogo" (chamas, feixes, arco) usam as mesmas cores e posições do Podracer,
 * então o que muda entre as naves é só o que a variação constrói.
 */
export interface AssembledPod {
  root: THREE.Group;
  engines: EngineParts[];
  /** `turbo` 0..1 abre aletas, alonga e azula as chamas. */
  update(dt: number, t: number, turbo: number): void;
  dispose(): void;
}

export function assemblePod(variant: PodVariant): AssembledPod {
  const L = POD_LAYOUT;
  const kit = createPodKit(variant.palette);
  const root = new THREE.Group();
  const additive = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false } as const;
  const matBeamCore = new THREE.MeshBasicMaterial({ color: hdr(CONFIG.colors.cyan, 1.7), ...additive });
  const matBeamHalo = new THREE.MeshBasicMaterial({ color: hdr(CONFIG.colors.cyan, 1.2), opacity: 0.25, ...additive });
  const matBinder = new THREE.MeshBasicMaterial({ color: hdr(0xb47bff, 2.4), opacity: 0.7, ...additive });
  const flameOuterBase = hdr(0xff6a14, 1.25);
  const flameOuterTurbo = hdr(0x2f8dff, 2.6);
  const flameInnerBase = hdr(0xffd890, 1.0);
  const flameInnerTurbo = hdr(0xcdf4ff, 2.4);
  const matFlameOuter = new THREE.MeshBasicMaterial({ color: flameOuterBase.clone(), opacity: 0.6, side: THREE.DoubleSide, ...additive });
  const matFlameInner = new THREE.MeshBasicMaterial({ color: flameInnerBase.clone(), opacity: 0.7, side: THREE.DoubleSide, ...additive });
  const matGlow = new THREE.SpriteMaterial({ map: getGlowTexture(), color: flameOuterBase.clone(), ...additive });

  const flameGeo = new THREE.ConeGeometry(1, 1, 12, 1, true);
  flameGeo.rotateX(Math.PI / 2);
  flameGeo.translate(0, 0, 0.5);

  const engines: EngineParts[] = [];
  const flames: { outer: THREE.Mesh; inner: THREE.Mesh; glow: THREE.Sprite }[] = [];
  for (const side of [-1, 1]) {
    const e = variant.buildEngine(side, kit);
    e.group.position.set(side * L.engineX, 0, L.engineZ);
    const outer = new THREE.Mesh(flameGeo, matFlameOuter);
    const inner = new THREE.Mesh(flameGeo, matFlameInner);
    outer.position.z = inner.position.z = L.nozzleZ;
    const glow = new THREE.Sprite(matGlow);
    glow.position.z = L.nozzleZ + 0.2;
    e.group.add(outer, inner, glow);
    root.add(e.group);
    engines.push(e);
    flames.push({ outer, inner, glow });
  }

  const binderHalf = L.engineX - 0.46;
  const binder = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, binderHalf * 2, 6, 1, true), matBinder);
  binder.rotation.z = Math.PI / 2;
  binder.position.set(0, 0, L.engineZ - 0.3);
  root.add(binder);

  for (const side of [-1, 1]) {
    const a = new THREE.Vector3(side * (L.engineX - 0.36), -0.05, L.engineZ + L.engineLen * 0.36);
    const b = new THREE.Vector3(side * 0.34, 0.02, L.cockpitZ - 0.75);
    for (const [r, m] of [
      [0.028, matBeamCore],
      [0.085, matBeamHalo],
    ] as const) {
      const dir = b.clone().sub(a);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(r, r, dir.length(), 6, 1, true), m);
      beam.position.copy(a).addScaledVector(dir, 0.5);
      beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      root.add(beam);
    }
  }

  const cockpit = variant.buildCockpit(kit);
  cockpit.position.set(0, -0.12, L.cockpitZ);
  root.add(cockpit);

  return {
    root,
    engines,
    update(dt, t, turbo) {
      matFlameOuter.color.lerpColors(flameOuterBase, flameOuterTurbo, turbo);
      matFlameInner.color.lerpColors(flameInnerBase, flameInnerTurbo, turbo);
      kit.nozzleGlow.color.copy(matFlameInner.color).multiplyScalar(0.8);
      matGlow.color.copy(matFlameOuter.color).multiplyScalar(0.16 + turbo * 0.3);
      const pulse = 0.5 + 0.5 * Math.sin(t * 16);
      matBeamCore.opacity = 0.65 + pulse * 0.35;
      matBeamHalo.opacity = 0.14 + pulse * 0.2 + turbo * 0.25;
      matBinder.opacity = 0.45 + 0.4 * Math.sin(t * 23) * Math.sin(t * 7.3) + turbo * 0.3;
      const flameLen = 1.45 * (1 + turbo * 1.5);
      engines.forEach((e, i) => {
        const side = i === 0 ? -1 : 1;
        e.group.position.y = Math.sin(t * 4.4 + side * 1.7) * 0.05;
        for (const fan of e.fans) fan.rotation.z -= dt * (40 + turbo * 40) * side;
        const flare = -(0.1 + turbo * 0.55);
        for (const fin of e.fins) fin.rotation.x = lerp(fin.rotation.x, flare, Math.min(1, dt * 8));
        const f = flames[i];
        const flick = 0.82 + Math.random() * 0.36;
        f.outer.scale.set(0.3 + turbo * 0.1, 0.3 + turbo * 0.1, flameLen * flick * 0.8);
        f.inner.scale.set(0.16, 0.16, flameLen * 0.62 * flick * 0.8);
        f.glow.scale.setScalar((0.95 + turbo * 1.6) * (0.9 + Math.random() * 0.2));
      });
    },
    dispose() {
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      matGlow.dispose();
    },
  };
}
