# Naves (variações visuais)

Cada arquivo aqui é uma nave. **Só o visual muda**: física, velocidade, hitbox (`CONFIG.hitbox`),
chamas, feixes, arco, escudo e partículas são os mesmos para todas.

| id | nome | visual |
|---|---|---|
| `classic` | Infinity | a original do jogo (referência) |
| `lanca` | Lança | agulhas brancas, cone vermelho que gira junto com o rotor |
| `tufao` | Tufão | barris verde-oliva, boca larga, costelas de radiador |
| `quarteto` | Quarteto | 2 turbinas empilhadas por lado, coletor traseiro único |
| `brasa` | Brasa | casco sextavado, mandíbulas laterais que abrem no turbo |
| `vespa` | Vespa | ovos listrados, spinner gigante, cockpit de ferrão |
| `cometa` | Cometa | roxo aerodinâmico, lâmina dorsal, cockpit arraia |
| `bigorna` | Bigorna | caixas de aço com tubulação, cabine com santo-antônio |

## Regras para criar uma nova

1. Respeite o `POD_LAYOUT` (`types.ts`): turbinas em `±engineX`/`engineZ`, cockpit em `cockpitZ`,
   e o bocal termina em `nozzleZ` (use `addNozzle`) — é de lá que sai a chama.
2. Inclua `addArcEmitter` na turbina e `addBeamSockets` no cockpit (pontas do arco e dos feixes).
3. Exponha `fans` (giram em Z) e `fins` (o turbo anima `rotation.x`; use `addFins`).
4. Nada de número de jogabilidade aqui; só geometria e cor. Tudo procedural.
5. Registre em `index.ts` (`POD_VARIANTS`).

## Vitrine

Com `npm run dev`: <http://localhost:5173/src/pods/showroom.html> — lista as naves, "Todas lado a lado",
ESPAÇO = turbo. No console: `__hangar.select('vespa')`, `__hangar.all()`, `__hangar.setTurbo(true)`.

## No jogo

O jogador escolhe a nave no menu (setas ‹ ›, teclas ←/→ ou D-pad); a escolha fica em
`localStorage` (`CONFIG.storage.ship`). Por baixo: `game.setShip(variant)` → `Podracer.setVariant(variant)`,
que recria só as malhas de turbinas/cockpit e as cores dos destroços. Chamas, feixes, arco, escudo,
sombra e partículas são do `Podracer` e iguais para todas. Em dev: `__game.pod.variant` mostra a nave atual.
