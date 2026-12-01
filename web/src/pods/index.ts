import { brasa } from './brasa';
import { classic } from './classic';
import { cometa } from './cometa';
import { cruzada } from './cruzada';
import { quarteto } from './quarteto';
import { sentinela } from './sentinela';
import { trapaceiro } from './trapaceiro';
import { tufao } from './tufao';
import type { PodVariant } from './types';
import { vespa } from './vespa';

export * from './types';

/** Todas as naves disponíveis. A primeira é a padrão. */
export const POD_VARIANTS: readonly PodVariant[] = [
  classic,
  trapaceiro,
  cruzada,
  sentinela,
  tufao,
  quarteto,
  brasa,
  vespa,
  cometa,
];

export function getPodVariant(id: string | null | undefined): PodVariant {
  return POD_VARIANTS.find((v) => v.id === id) ?? classic;
}
