import * as THREE from 'three';
import { CONFIG, clamp, damp, lerp } from './config';
import { getGlowTexture, hdr, type Fx } from './particles';

/** Estado por frame que o jogo entrega ao pod. */
export interface PodFrame {
  x: number;
  lateralVel: number;
  /** 0..1 da velocidade base (start..max). */
  speedNorm: number;
  /** 0..1 blend do turbo. */
  overdrive: number;
  worldSpeed: number;
  /** Altura acima do voo normal (pulo/plataforma). */
  height: number;
  /** Altura do piso sob o pod (onde ficam sombra e poeira). */
  floor: number;
  /** Velocidade vertical suavizada (inclina o nariz). */
  vy: number;
  /** Emite partículas de exaustão/poeira. */
  emit: boolean;
  /** Pisca (invencibilidade pós-escudo). */
  blink: boolean;
}

interface EngineRig {
  group: THREE.Group;
  fan: THREE.Group;
  fins: THREE.Mesh[];
  flameOuter: THREE.Mesh;
  flameInner: THREE.Mesh;
  glow: THREE.Sprite;
  nozzle: THREE.Object3D;
  side: number;
  phase: number;
}

interface WreckPiece {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
}

const ENGINE_X = 1.18;
const ENGINE_Z = -1.9;
const ENGINE_LEN = 2.6;
const COCKPIT_Z = 2.7;
const BINDER_HALF = ENGINE_X - 0.46;
const BINDER_POINTS = 14;

const SHIELD_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
varying vec3 vP;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  vP = position;
  gl_Position = projectionMatrix * mv;
}`;

const SHIELD_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
uniform float uFlash;
varying vec3 vN;
varying vec3 vV;
varying vec3 vP;
void main() {
  float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.4);
  float bands = 0.5 + 0.5 * sin(vP.y * 14.0 - uTime * 5.0);
  float a = (0.015 + f * 0.6 + bands * 0.02) * uOpacity + uFlash * 0.5;
  vec3 col = uColor * (0.3 + f * 1.3 + uFlash * 2.5);
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function beamBetween(a: THREE.Vector3, b: THREE.Vector3, radius: number, mat: THREE.Material): THREE.Mesh {
  const dir = b.clone().sub(a);
  const len = dir.length();
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 6, 1, true), mat);
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

/**
 * Podracer 100% procedural: duas turbinas frontais, feixes de energia até o cockpit traseiro,
 * chamas dinâmicas, escudo defletor e destroços de explosão.
 */
export class Podracer {
  readonly root = new THREE.Group();
  private readonly tilt = new THREE.Group();
  private readonly wreck = new THREE.Group();
  private readonly engines: EngineRig[] = [];
  private readonly wreckPieces: WreckPiece[] = [];
  private readonly fx: Fx;

  private readonly matHull: THREE.MeshStandardMaterial;
  private readonly matAccent: THREE.MeshStandardMaterial;
  private readonly matDark: THREE.MeshStandardMaterial;
  private readonly matCyan: THREE.MeshBasicMaterial;
  private readonly matBeamCore: THREE.MeshBasicMaterial;
  private readonly matBeamHalo: THREE.MeshBasicMaterial;
  private readonly matBinder: THREE.MeshBasicMaterial;
  private readonly matArc: THREE.LineBasicMaterial;
  private readonly matFlameOuter: THREE.MeshBasicMaterial;
  private readonly matFlameInner: THREE.MeshBasicMaterial;
  private readonly matNozzleGlow: THREE.MeshBasicMaterial;
  private readonly matEngineGlow: THREE.SpriteMaterial;
  private readonly matHoverGlow: THREE.MeshBasicMaterial;
  private readonly matShadow: THREE.MeshBasicMaterial;

  private readonly arcA: THREE.Line;
  private readonly arcB: THREE.Line;
  private readonly shadow: THREE.Mesh;
  private readonly hoverGlow: THREE.Mesh;
  private readonly shieldBubble: THREE.Mesh;
  private readonly shieldWire: THREE.Mesh;
  private readonly shieldMat: THREE.ShaderMaterial;
  private readonly shieldWireMat: THREE.MeshBasicMaterial;

  private readonly colFlameOuterBase = hdr(0xff6a14, 1.25);
  private readonly colFlameOuterTurbo = hdr(0x2f8dff, 2.6);
  private readonly colFlameInnerBase = hdr(0xffd890, 1.0);
  private readonly colFlameInnerTurbo = hdr(0xcdf4ff, 2.4);
  private readonly tmp = new THREE.Vector3();

  private time = 0;
  private roll = 0;
  private yaw = 0;
  private arcTimer = 0;
  private sparkAcc = 0;
  private dustAcc = 0;
  private shieldTarget = 0;
  private shieldAmt = 0;
  private shieldFlash = 0;
  private exploded = false;
  private grounded = true;
  private floorY = 0;

  constructor(fx: Fx) {
    this.fx = fx;

    this.matHull = new THREE.MeshStandardMaterial({ color: 0xa8abb3, metalness: 0.7, roughness: 0.36 });
    this.matAccent = new THREE.MeshStandardMaterial({ color: 0xe0661a, metalness: 0.35, roughness: 0.45 });
    this.matDark = new THREE.MeshStandardMaterial({ color: 0x1d1e24, metalness: 0.6, roughness: 0.55 });
    this.matCyan = new THREE.MeshBasicMaterial({ color: hdr(CONFIG.colors.cyan, 1.6) });
    this.matBeamCore = new THREE.MeshBasicMaterial({
      color: hdr(CONFIG.colors.cyan, 1.7),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.matBeamHalo = new THREE.MeshBasicMaterial({
      color: hdr(CONFIG.colors.cyan, 1.2),
      transparent: true,
      opacity: 0.25,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.matBinder = new THREE.MeshBasicMaterial({
      color: hdr(0xb47bff, 2.4),
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.matArc = new THREE.LineBasicMaterial({
      color: hdr(0xd9c2ff, 3),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.matFlameOuter = new THREE.MeshBasicMaterial({
      color: this.colFlameOuterBase.clone(),
      transparent: true,
      opacity: 0.6,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.matFlameInner = new THREE.MeshBasicMaterial({
      color: this.colFlameInnerBase.clone(),
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.matNozzleGlow = new THREE.MeshBasicMaterial({ color: this.colFlameInnerBase.clone() });
    this.matEngineGlow = new THREE.SpriteMaterial({
      map: getGlowTexture(),
      color: this.colFlameOuterBase.clone(),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.matHoverGlow = new THREE.MeshBasicMaterial({
      map: getGlowTexture(),
      color: hdr(CONFIG.colors.cyan, 0.9),
      transparent: true,
      opacity: 0.4,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.matShadow = new THREE.MeshBasicMaterial({
      map: getGlowTexture(),
      color: 0x1a0803,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });

    // --- Turbinas ---
    this.engines.push(this.buildEngine(-1), this.buildEngine(1));
    for (const e of this.engines) this.tilt.add(e.group);

    // --- Arco de energia entre as turbinas ---
    const binder = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, BINDER_HALF * 2, 6, 1, true), this.matBinder);
    binder.rotation.z = Math.PI / 2;
    binder.position.set(0, 0, ENGINE_Z - 0.3);
    this.tilt.add(binder);
    this.arcA = this.buildArc();
    this.arcB = this.buildArc();
    this.tilt.add(this.arcA, this.arcB);

    // --- Feixes ciano turbinas -> cockpit ---
    for (const side of [-1, 1]) {
      const from = new THREE.Vector3(side * (ENGINE_X - 0.36), -0.05, ENGINE_Z + ENGINE_LEN * 0.36);
      const to = new THREE.Vector3(side * 0.34, 0.02, COCKPIT_Z - 0.75);
      this.tilt.add(beamBetween(from, to, 0.028, this.matBeamCore));
      this.tilt.add(beamBetween(from, to, 0.085, this.matBeamHalo));
    }

    // --- Cockpit ---
    this.tilt.add(this.buildCockpit());

    // --- Escudo defletor ---
    this.shieldMat = new THREE.ShaderMaterial({
      vertexShader: SHIELD_VERT,
      fragmentShader: SHIELD_FRAG,
      uniforms: {
        uColor: { value: hdr(CONFIG.colors.cyan, 0.85) },
        uOpacity: { value: 0 },
        uTime: { value: 0 },
        uFlash: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.shieldBubble = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), this.shieldMat);
    this.shieldWireMat = new THREE.MeshBasicMaterial({
      color: hdr(CONFIG.colors.cyan, 1.4),
      wireframe: true,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.shieldWire = new THREE.Mesh(new THREE.IcosahedronGeometry(1.01, 2), this.shieldWireMat);
    this.shieldBubble.add(this.shieldWire);
    this.shieldBubble.position.set(0, 0.05, 0.3);
    this.shieldBubble.visible = false;
    this.shieldBubble.renderOrder = 30;
    this.tilt.add(this.shieldBubble);

    // --- Sombra e brilho de flutuação (ficam fora do roll) ---
    const flat = new THREE.PlaneGeometry(1, 1);
    flat.rotateX(-Math.PI / 2);
    this.shadow = new THREE.Mesh(flat, this.matShadow);
    this.shadow.scale.set(5.4, 1, 9.5);
    this.shadow.renderOrder = 2;
    this.hoverGlow = new THREE.Mesh(flat, this.matHoverGlow);
    this.hoverGlow.scale.set(4.6, 1, 8);
    this.hoverGlow.renderOrder = 3;
    this.root.add(this.shadow, this.hoverGlow);

    // --- Destroços (explosão) ---
    this.buildWreck();

    this.root.add(this.tilt, this.wreck);
    this.root.position.y = CONFIG.pod.hoverHeight;
  }

  private buildEngine(side: number): EngineRig {
    const group = new THREE.Group();
    group.position.set(side * ENGINE_X, 0, ENGINE_Z);
    const half = ENGINE_LEN / 2;

    const bodyGeo = new THREE.CylinderGeometry(0.4, 0.46, ENGINE_LEN, 16, 1);
    bodyGeo.rotateX(Math.PI / 2);
    group.add(new THREE.Mesh(bodyGeo, this.matHull));

    const stripeGeo = new THREE.CylinderGeometry(0.455, 0.468, 0.46, 16, 1, true);
    stripeGeo.rotateX(Math.PI / 2);
    const stripe = new THREE.Mesh(stripeGeo, this.matAccent);
    stripe.position.z = -0.62;
    group.add(stripe);

    // anel emissivo
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.445, 0.03, 6, 22), this.matCyan);
    ring.position.z = 0.28;
    group.add(ring);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.468, 0.022, 6, 22), this.matCyan);
    ring2.position.z = -0.95;
    group.add(ring2);

    // entrada de ar + ventoinha
    const cowl = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.085, 8, 20), this.matDark);
    cowl.position.z = -half;
    group.add(cowl);
    const intakeGeo = new THREE.CircleGeometry(0.42, 18);
    intakeGeo.rotateY(Math.PI);
    const intake = new THREE.Mesh(intakeGeo, new THREE.MeshBasicMaterial({ color: 0x06070a }));
    intake.position.z = -half + 0.04;
    group.add(intake);

    const fan = new THREE.Group();
    fan.position.z = -half - 0.02;
    const bladeGeo = new THREE.BoxGeometry(0.07, 0.3, 0.02);
    bladeGeo.translate(0, 0.21, 0);
    for (let i = 0; i < 9; i++) {
      const blade = new THREE.Mesh(bladeGeo, this.matHull);
      blade.rotation.z = (i / 9) * Math.PI * 2;
      blade.rotation.y = 0.5;
      fan.add(blade);
    }
    const spinnerGeo = new THREE.ConeGeometry(0.13, 0.36, 10);
    spinnerGeo.rotateX(-Math.PI / 2);
    const spinner = new THREE.Mesh(spinnerGeo, this.matAccent);
    spinner.position.z = -0.1;
    fan.add(spinner);
    group.add(fan);

    // aletas de freio (abrem no turbo)
    const fins: THREE.Mesh[] = [];
    const finGeo = new THREE.BoxGeometry(0.44, 0.04, 0.95);
    finGeo.translate(0, 0, 0.475);
    for (let i = 0; i < 3; i++) {
      const a = Math.PI / 2 + (i * Math.PI * 2) / 3;
      const pivot = new THREE.Group();
      pivot.position.set(Math.cos(a) * 0.45, Math.sin(a) * 0.45, 0.42);
      pivot.rotation.z = a - Math.PI / 2;
      const fin = new THREE.Mesh(finGeo, i === 0 ? this.matAccent : this.matHull);
      pivot.add(fin);
      group.add(pivot);
      fins.push(fin);
    }

    // suporte interno (emissor do arco)
    const emitter = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 0.42), this.matDark);
    emitter.position.set(-side * 0.44, 0, -0.3);
    group.add(emitter);

    // bocal + brilho
    const nozzleGeo = new THREE.CylinderGeometry(0.27, 0.36, 0.42, 14, 1, true);
    nozzleGeo.rotateX(Math.PI / 2);
    const nozzleMesh = new THREE.Mesh(nozzleGeo, this.matDark);
    nozzleMesh.position.z = half + 0.16;
    group.add(nozzleMesh);
    const core = new THREE.Mesh(new THREE.CircleGeometry(0.26, 14), this.matNozzleGlow);
    core.position.z = half + 0.3;
    group.add(core);

    const nozzle = new THREE.Object3D();
    nozzle.position.z = half + 0.38;
    group.add(nozzle);

    // chamas
    const flameGeo = new THREE.ConeGeometry(1, 1, 12, 1, true);
    flameGeo.rotateX(Math.PI / 2);
    flameGeo.translate(0, 0, 0.5);
    const flameOuter = new THREE.Mesh(flameGeo, this.matFlameOuter);
    const flameInner = new THREE.Mesh(flameGeo, this.matFlameInner);
    flameOuter.position.z = flameInner.position.z = half + 0.3;
    flameOuter.renderOrder = 15;
    flameInner.renderOrder = 16;
    group.add(flameOuter, flameInner);

    const glow = new THREE.Sprite(this.matEngineGlow);
    glow.position.z = half + 0.5;
    glow.scale.setScalar(1.6);
    glow.renderOrder = 17;
    group.add(glow);

    return { group, fan, fins, flameOuter, flameInner, glow, nozzle, side, phase: side * 1.7 + 0.4 };
  }

  private buildArc(): THREE.Line {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(BINDER_POINTS * 3), 3).setUsage(THREE.DynamicDrawUsage),
    );
    const line = new THREE.Line(geo, this.matArc);
    line.position.set(0, 0, ENGINE_Z - 0.3);
    line.frustumCulled = false;
    return line;
  }

  private jitterArc(line: THREE.Line, amp: number): void {
    const attr = line.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < BINDER_POINTS; i++) {
      const t = i / (BINDER_POINTS - 1);
      const env = Math.sin(t * Math.PI);
      attr.setXYZ(
        i,
        lerp(-BINDER_HALF, BINDER_HALF, t),
        (Math.random() - 0.5) * amp * env,
        (Math.random() - 0.5) * amp * env,
      );
    }
    attr.needsUpdate = true;
  }

  private buildCockpit(): THREE.Group {
    const g = new THREE.Group();
    g.position.set(0, -0.12, COCKPIT_Z);

    const hull = new THREE.Mesh(new THREE.SphereGeometry(0.56, 18, 12), this.matAccent);
    hull.scale.set(0.95, 0.56, 1.95);
    g.add(hull);

    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 10), this.matDark);
    belly.scale.set(0.9, 0.42, 1.75);
    belly.position.y = -0.12;
    g.add(belly);

    const noseGeo = new THREE.ConeGeometry(0.3, 0.9, 10);
    noseGeo.rotateX(-Math.PI / 2);
    const nose = new THREE.Mesh(noseGeo, this.matHull);
    nose.position.set(0, -0.02, -1.15);
    nose.scale.set(1.2, 0.6, 1);
    g.add(nose);

    // para-brisa
    const glass = new THREE.Mesh(
      new THREE.SphereGeometry(0.4, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: 0x10323a,
        metalness: 0.9,
        roughness: 0.12,
        transparent: true,
        opacity: 0.78,
      }),
    );
    glass.scale.set(0.9, 0.72, 1.35);
    glass.position.set(0, 0.2, -0.3);
    g.add(glass);

    // piloto
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.17, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xf2efe6, metalness: 0.2, roughness: 0.5 }),
    );
    helmet.position.set(0, 0.36, 0.22);
    g.add(helmet);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.07, 0.12), this.matCyan);
    visor.position.set(0, 0.38, 0.1);
    g.add(visor);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.14), this.matDark);
    seat.position.set(0, 0.3, 0.5);
    seat.rotation.x = 0.25;
    g.add(seat);

    // estabilizadores
    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.05, 0.6), this.matHull);
      fin.position.set(side * 0.72, 0.02, 0.55);
      fin.rotation.z = side * 0.35;
      fin.rotation.y = side * -0.3;
      g.add(fin);
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, 0.5), this.matCyan);
      tip.position.set(side * 1.07, 0.15, 0.6);
      g.add(tip);
      // conectores dos feixes
      const socket = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), this.matCyan);
      socket.position.set(side * 0.34, 0.14, -0.75);
      g.add(socket);
    }
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.5, 0.7), this.matAccent);
    tail.position.set(0, 0.42, 0.85);
    tail.rotation.x = -0.35;
    g.add(tail);

    const rearGlow = new THREE.Mesh(
      new THREE.CircleGeometry(0.13, 12),
      new THREE.MeshBasicMaterial({ color: hdr(0xff8a3a, 1.1) }),
    );
    rearGlow.position.set(0, 0, 1.08);
    g.add(rearGlow);
    return g;
  }

  private buildWreck(): void {
    const geos: THREE.BufferGeometry[] = [
      new THREE.CylinderGeometry(0.4, 0.46, 1.2, 10),
      new THREE.CylinderGeometry(0.4, 0.44, 1.0, 10),
      new THREE.BoxGeometry(0.5, 0.06, 0.9),
      new THREE.BoxGeometry(0.7, 0.3, 0.9),
      new THREE.TorusGeometry(0.44, 0.08, 6, 12),
      new THREE.BoxGeometry(0.3, 0.3, 0.3),
    ];
    const mats = [this.matHull, this.matAccent, this.matDark];
    for (let i = 0; i < 12; i++) {
      const mesh = new THREE.Mesh(geos[i % geos.length], mats[i % mats.length]);
      mesh.visible = false;
      this.wreck.add(mesh);
      this.wreckPieces.push({ mesh, vel: new THREE.Vector3(), spin: new THREE.Vector3() });
    }
  }

  /** Volta ao estado inicial (nova corrida). */
  reset(): void {
    this.exploded = false;
    this.tilt.visible = true;
    this.shadow.visible = true;
    this.hoverGlow.visible = true;
    this.roll = 0;
    this.yaw = 0;
    this.shieldTarget = 0;
    this.shieldAmt = 0;
    this.shieldFlash = 0;
    this.shieldBubble.visible = false;
    for (const p of this.wreckPieces) p.mesh.visible = false;
  }

  setShield(on: boolean): void {
    this.shieldTarget = on ? 1 : 0;
    this.shieldFlash = 1;
  }

  get isExploded(): boolean {
    return this.exploded;
  }

  /** Explosão em partículas + destroços físicos simples. */
  explode(worldSpeed: number): void {
    if (this.exploded) return;
    this.exploded = true;
    this.tilt.visible = false;
    this.shadow.visible = false;
    this.hoverGlow.visible = false;
    this.shieldTarget = 0;

    const { x, y } = this.root.position;
    const fwd = -Math.min(worldSpeed, 120) * 0.22;

    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI * 2;
      const up = Math.random();
      const sp = 6 + Math.random() * 22;
      const hot = Math.random();
      this.fx.glow.emit({
        x: x + (Math.random() - 0.5) * 2.4,
        y: y + (Math.random() - 0.3) * 1.2,
        z: (Math.random() - 0.5) * 4,
        vx: Math.cos(a) * sp * (1 - up * 0.5),
        vy: up * sp * 0.9 + 2,
        vz: Math.sin(a) * sp * 0.8 + fwd,
        life: 0.5 + Math.random() * 0.9,
        size: 1.0 + Math.random() * 1.9,
        sizeEnd: 0.2,
        r: 1.5,
        g: 0.32 + hot * 0.7,
        b: 0.05 + hot * 0.22,
        alpha: 0.5,
        drag: 2.2,
        gravity: -1.5,
      });
    }
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 14 + Math.random() * 34;
      this.fx.glow.emit({
        x,
        y,
        z: (Math.random() - 0.5) * 3,
        vx: Math.cos(a) * sp,
        vy: Math.random() * sp * 0.8,
        vz: Math.sin(a) * sp + fwd * 2,
        life: 0.6 + Math.random() * 1.1,
        size: 0.26 + Math.random() * 0.3,
        sizeEnd: 0.05,
        r: 3,
        g: 1.7,
        b: 0.5,
        gravity: 22,
        drag: 0.6,
        floor: 0.08,
      });
    }
    for (let i = 0; i < 46; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 2 + Math.random() * 9;
      const shade = 0.03 + Math.random() * 0.08;
      this.fx.dust.emit({
        x: x + (Math.random() - 0.5) * 3,
        y: y + Math.random() * 1.5,
        z: (Math.random() - 0.5) * 4,
        vx: Math.cos(a) * sp,
        vy: 2 + Math.random() * 7,
        vz: Math.sin(a) * sp + fwd * 0.6,
        life: 1.3 + Math.random() * 1.6,
        size: 2.4 + Math.random() * 2,
        sizeEnd: 8 + Math.random() * 5,
        r: shade * 1.6,
        g: shade,
        b: shade * 0.8,
        alpha: 0.6,
        drag: 1.4,
        gravity: -1.2,
      });
    }

    for (const p of this.wreckPieces) {
      p.mesh.visible = true;
      p.mesh.position.set((Math.random() - 0.5) * 2.6, (Math.random() - 0.3) * 0.8, (Math.random() - 0.5) * 5);
      p.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      const a = Math.random() * Math.PI * 2;
      const sp = 5 + Math.random() * 14;
      p.vel.set(Math.cos(a) * sp, 5 + Math.random() * 13, Math.sin(a) * sp * 0.7 + fwd * 1.6);
      p.spin.set((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16);
    }
  }

  update(dt: number, f: PodFrame): void {
    this.time += dt;
    const t = this.time;

    this.root.position.x = f.x;
    const bob = Math.sin(t * 2.3) * 0.09 + Math.sin(t * 5.3) * 0.025;
    this.root.position.y = CONFIG.pod.hoverHeight + bob + f.height;

    // sombra/brilho projetados no piso (chão ou topo da plataforma), encolhendo com a altitude
    const groundY = f.floor - this.root.position.y;
    const altitude = Math.max(0, f.height - f.floor);
    const fade = 1 - Math.min(altitude / 5, 0.65);
    this.shadow.position.set(0, groundY + 0.07, 0.4);
    this.shadow.scale.set(5.4 * (0.55 + fade * 0.45), 1, 9.5 * (0.55 + fade * 0.45));
    this.matShadow.opacity = 0.55 * fade;
    this.hoverGlow.position.set(0, groundY + 0.09, 0);
    this.matHoverGlow.opacity = (0.28 + f.overdrive * 0.4 + Math.sin(t * 9) * 0.04) * fade * fade;
    this.grounded = altitude < 0.4;
    this.floorY = f.floor;

    if (this.exploded) {
      this.updateWreck(dt, -this.root.position.y);
      return;
    }

    // --- roll / yaw / pitch ---
    const targetRoll = clamp(-f.lateralVel * 0.032, -0.72, 0.72);
    this.roll += (targetRoll - this.roll) * damp(13, dt);
    const targetYaw = clamp(-f.lateralVel * 0.009, -0.2, 0.2);
    this.yaw += (targetYaw - this.yaw) * damp(10, dt);
    this.tilt.rotation.z = this.roll + Math.sin(t * 1.7) * 0.022;
    this.tilt.rotation.y = this.yaw;
    // nariz sobe na decolagem/rampa e desce na queda
    const pitch = clamp(f.vy * 0.013, -0.24, 0.28);
    this.tilt.rotation.x = -0.02 - f.overdrive * 0.06 + Math.sin(t * 3.1) * 0.012 + pitch;
    this.tilt.visible = f.blink ? Math.floor(t * 18) % 2 === 0 : true;

    // --- turbinas: flutuação independente, ventoinha, aletas, chamas ---
    const power = 0.55 + f.speedNorm * 0.45;
    const flameLen = (1.1 + f.speedNorm * 0.7) * (1 + f.overdrive * 1.5);
    this.matFlameOuter.color.lerpColors(this.colFlameOuterBase, this.colFlameOuterTurbo, f.overdrive);
    this.matFlameInner.color.lerpColors(this.colFlameInnerBase, this.colFlameInnerTurbo, f.overdrive);
    this.matNozzleGlow.color.copy(this.matFlameInner.color).multiplyScalar(0.8);
    this.matEngineGlow.color.copy(this.matFlameOuter.color).multiplyScalar(0.16 + f.overdrive * 0.3);

    for (const e of this.engines) {
      e.group.position.y = Math.sin(t * 4.4 + e.phase) * 0.05 + Math.sin(t * 11 + e.phase * 2) * 0.012;
      e.group.rotation.z = Math.sin(t * 3.2 + e.phase) * 0.035 - this.roll * 0.12;
      e.fan.rotation.z -= dt * (24 + f.speedNorm * 30 + f.overdrive * 40) * e.side;
      const flare = -(0.1 + f.overdrive * 0.55 + Math.abs(this.roll) * 0.25);
      for (const fin of e.fins) fin.rotation.x += (flare - fin.rotation.x) * damp(8, dt);

      const flick = 0.82 + Math.random() * 0.36;
      const flick2 = 0.85 + Math.random() * 0.3;
      e.flameOuter.scale.set(0.3 + f.overdrive * 0.1, 0.3 + f.overdrive * 0.1, flameLen * flick * power);
      e.flameInner.scale.set(0.16, 0.16, flameLen * 0.62 * flick2 * power);
      e.glow.scale.setScalar((0.95 + f.overdrive * 1.6) * (0.9 + Math.random() * 0.2));
    }

    // --- feixes pulsantes ---
    const pulse = 0.5 + 0.5 * Math.sin(t * 16);
    this.matBeamCore.opacity = 0.65 + pulse * 0.35;
    this.matBeamHalo.opacity = 0.14 + pulse * 0.2 + f.overdrive * 0.25;
    this.matBinder.opacity = 0.45 + 0.4 * Math.sin(t * 23) * Math.sin(t * 7.3) + f.overdrive * 0.3;
    this.arcTimer -= dt;
    if (this.arcTimer <= 0) {
      this.arcTimer = 0.035;
      this.jitterArc(this.arcA, 0.34 + f.overdrive * 0.3);
      this.jitterArc(this.arcB, 0.18);
    }

    // --- escudo ---
    this.shieldAmt += (this.shieldTarget - this.shieldAmt) * damp(this.shieldTarget > 0 ? 9 : 5, dt);
    this.shieldFlash = Math.max(0, this.shieldFlash - dt * 2.6);
    const shieldVisible = this.shieldAmt > 0.015 || this.shieldFlash > 0.01;
    this.shieldBubble.visible = shieldVisible;
    if (shieldVisible) {
      const grow = 0.86 + this.shieldAmt * 0.14 + this.shieldFlash * (this.shieldTarget > 0 ? 0.12 : 0.5);
      this.shieldBubble.scale.set(2.5 * grow, 1.55 * grow, 4.6 * grow);
      this.shieldMat.uniforms.uOpacity.value = this.shieldAmt * (0.8 + Math.sin(t * 6) * 0.12);
      this.shieldMat.uniforms.uTime.value = t;
      this.shieldMat.uniforms.uFlash.value = this.shieldFlash * this.shieldFlash;
      this.shieldWireMat.opacity = this.shieldAmt * 0.045 + this.shieldFlash * 0.3;
      this.shieldWire.rotation.y = t * 0.6;
      this.shieldWire.rotation.x = t * 0.35;
    }

    if (f.emit) this.emitTrails(dt, f);
  }

  private emitTrails(dt: number, f: PodFrame): void {
    this.sparkAcc += dt * (36 + f.speedNorm * 60 + f.overdrive * 150);
    this.dustAcc += dt * (22 + f.speedNorm * 26 + f.overdrive * 30);

    while (this.sparkAcc >= 1) {
      this.sparkAcc -= 1;
      const e = this.engines[Math.random() < 0.5 ? 0 : 1];
      e.nozzle.getWorldPosition(this.tmp);
      const turbo = f.overdrive;
      this.fx.glow.emit({
        x: this.tmp.x + (Math.random() - 0.5) * 0.3,
        y: this.tmp.y + (Math.random() - 0.5) * 0.3,
        z: this.tmp.z + Math.random() * 0.6,
        vx: (Math.random() - 0.5) * 3,
        vy: (Math.random() - 0.5) * 3 + 0.6,
        vz: 9 + Math.random() * 16 + turbo * 14,
        life: 0.16 + Math.random() * 0.26,
        size: 0.2 + Math.random() * 0.2,
        sizeEnd: 0,
        r: lerp(2.2, 0.35, turbo),
        g: lerp(1.0, 1.0, turbo),
        b: lerp(0.25, 2.2, turbo),
        gravity: 3,
      });
    }

    // poeira só quando o pod está rente ao piso
    if (!this.grounded) this.dustAcc = 0;
    while (this.dustAcc >= 1) {
      this.dustAcc -= 1;
      const e = this.engines[Math.random() < 0.5 ? 0 : 1];
      e.nozzle.getWorldPosition(this.tmp);
      const tone = 0.85 + Math.random() * 0.3;
      this.fx.dust.emit({
        x: this.tmp.x + (Math.random() - 0.5) * 0.9,
        y: this.floorY + 0.12 + Math.random() * 0.15,
        z: this.tmp.z + 0.4 + Math.random() * 1.2,
        vx: e.side * (0.4 + Math.random() * 2.4),
        vy: 0.5 + Math.random() * 1.6,
        vz: 0,
        life: 0.3 + Math.random() * 0.28,
        size: 0.7 + Math.random() * 0.5,
        sizeEnd: 2.6 + Math.random() * 1.6,
        r: 0.72 * tone,
        g: 0.36 * tone,
        b: 0.16 * tone,
        alpha: 0.2 + f.overdrive * 0.1,
        worldBound: 0.3,
        drag: 0.8,
      });
    }
  }

  private updateWreck(dt: number, groundY: number): void {
    const floor = groundY + 0.2;
    for (const p of this.wreckPieces) {
      if (!p.mesh.visible) continue;
      p.vel.y -= 26 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.spin.x * dt;
      p.mesh.rotation.y += p.spin.y * dt;
      p.mesh.rotation.z += p.spin.z * dt;
      if (p.mesh.position.y < floor) {
        p.mesh.position.y = floor;
        p.vel.y = Math.abs(p.vel.y) * 0.38;
        p.vel.x *= 0.6;
        p.vel.z *= 0.6;
        p.spin.multiplyScalar(0.55);
      }
    }
  }
}
