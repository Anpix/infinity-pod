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

## Ligar no jogo (ainda não feito)

O `Podracer` ainda monta a nave original por conta própria. Para usar uma variação:
`new Podracer(fx, getPodVariant(id))`, criar os materiais com `createPodKit(variant.palette)` e trocar
`buildEngine`/`buildCockpit` internos por `variant.buildEngine(side, kit)`/`variant.buildCockpit(kit)`,
girando todos os `fans` no lugar de `fan`.
