import * as THREE from 'three';
import { CONFIG } from '../config';
import { hdr } from '../particles';
import type { EngineVoiceId } from '../audio';

/**
 * Contrato das variações de nave.
 *
 * Uma variação é SÓ visual e sonora: ela troca as malhas das turbinas e do cockpit, a paleta
 * e o timbre do motor. Física, hitbox (`CONFIG.hitbox`), velocidade, chamas, feixes, arco, escudo e partículas
 * continuam vindo do `Podracer`/`Game`, iguais para todas as naves.
 *
 * Para o encaixe ser perfeito, toda variação respeita o mesmo `POD_LAYOUT`
 * (mesma posição das turbinas, do cockpit e da saída do bocal).
 */
export const POD_LAYOUT = {
  /** Distância lateral do eixo de cada turbina. */
  engineX: 1.18,
  /** Centro das turbinas no eixo Z (negativo = à frente). */
  engineZ: -1.9,
  /** Comprimento nominal da turbina; a frente fica em -engineLen/2. */
  engineLen: 2.6,
  /** Centro do cockpit no eixo Z. */
  cockpitZ: 2.7,
  /** Raio "de referência" do corpo da turbina (onde nascem feixes e arco). */
  engineRadius: 0.44,
  /** Z local (na turbina) onde a chama começa (engineLen/2 + 0.3). Todo bocal termina aqui. */
  nozzleZ: 1.6,
} as const;

export interface PodPalette {
  /** Metal principal do casco. */
  hull: number;
  /** Cor de destaque (listras, cockpit). */
  accent: number;
  /** Peças escuras (entradas, bocais, suportes). */
  dark: number;
  /** Frisos luminosos (padrão: ciano do jogo). */
  trim?: number;
  /** Vidro do para-brisa. */
  glass?: number;
  /** Capacete do piloto. */
  helmet?: number;
}

/** Materiais prontos montados a partir da paleta. */
export interface PodKit {
  hull: THREE.MeshStandardMaterial;
  accent: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
  trim: THREE.MeshBasicMaterial;
  intake: THREE.MeshBasicMaterial;
  glass: THREE.MeshStandardMaterial;
  helmet: THREE.MeshStandardMaterial;
  /** Brilho fixo do bocal (o Podracer pode trocar a cor no turbo). */
  nozzleGlow: THREE.MeshBasicMaterial;
}

/** O que cada turbina precisa expor para o Podracer animar. */
export interface EngineParts {
  /** Raiz da turbina em coordenadas locais (o chamador posiciona em ±engineX, engineZ). */
  group: THREE.Group;
  /** Ventoinhas: cada uma gira em torno do próprio Z (o Podracer usa a mesma rotação em todas). */
  fans: THREE.Object3D[];
  /** Abrem no turbo: o Podracer anima `rotation.x` de cada uma (dobradiça na borda frontal). */
  fins: THREE.Mesh[];
}

export interface PodVariant {
  id: string;
  name: string;
  /** Uma frase sobre o visual. */
  description: string;
  palette: PodPalette;
  /** Timbre do motor (`ENGINE_VOICES` em `audio.ts`). */
  voice: EngineVoiceId;
  /** `side` = -1 (esquerda) ou 1 (direita). */
  buildEngine(side: number, kit: PodKit): EngineParts;
  /** Cockpit em coordenadas locais; o chamador posiciona em (0, -0.12, cockpitZ). */
  buildCockpit(kit: PodKit): THREE.Group;
}

export function createPodKit(p: PodPalette): PodKit {
  return {
    hull: new THREE.MeshStandardMaterial({ color: p.hull, metalness: 0.7, roughness: 0.36 }),
    accent: new THREE.MeshStandardMaterial({ color: p.accent, metalness: 0.35, roughness: 0.45 }),
    dark: new THREE.MeshStandardMaterial({ color: p.dark, metalness: 0.6, roughness: 0.55 }),
    trim: new THREE.MeshBasicMaterial({ color: hdr(p.trim ?? CONFIG.colors.cyan, 1.6) }),
    intake: new THREE.MeshBasicMaterial({ color: 0x06070a }),
    glass: new THREE.MeshStandardMaterial({
      color: p.glass ?? 0x10323a,
      metalness: 0.9,
      roughness: 0.12,
      transparent: true,
      opacity: 0.78,
    }),
    helmet: new THREE.MeshStandardMaterial({ color: p.helmet ?? 0xf2efe6, metalness: 0.2, roughness: 0.5 }),
    nozzleGlow: new THREE.MeshBasicMaterial({ color: hdr(0xffd890, 1.0) }),
  };
}
