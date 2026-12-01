# Naves (variações visuais)

Cada arquivo aqui é uma nave. **Só o visual e o som do motor mudam**: física, velocidade, hitbox
(`CONFIG.hitbox`), chamas, feixes, arco, escudo e partículas são os mesmos para todas.

| id | nome | visual | motor (`voice`) |
|---|---|---|---|
| `classic` | Infinity | a original do jogo (referência) | ronco de serra com pulsação rápida |
| `trapaceiro` | Trapaceiro | motores laranja abertos em X, grelhas pretas, miolo exposto | em batidas regulares (toc.. toc.. toc), ~240 por minuto parado |
| `cruzada` | Asa Cruzada | caça branco de 4 motores, asas em X, canhões nas pontas | zumbido limpo com jato de ar |
| `sentinela` | Sentinela | cabine em bola, janela octogonal, painéis hexagonais em pé | uivo dissonante |
| `tufao` | Tufão | barris verde-oliva, boca larga, costelas de radiador | grave, pulsação funda e lenta |
| `quarteto` | Quarteto | 2 turbinas empilhadas por lado, coletor traseiro único | agudo, tremido rápido |
| `brasa` | Brasa | casco sextavado, mandíbulas laterais que abrem no turbo | rosnado ressonante |
| `vespa` | Vespa | ovos listrados, spinner gigante, cockpit de ferrão | zumbido de inseto |
| `cometa` | Cometa | roxo aerodinâmico, lâmina dorsal, cockpit arraia | zunido liso com assobio |

## Regras para criar uma nova

1. Respeite o `POD_LAYOUT` (`types.ts`): turbinas em `±engineX`/`engineZ`, cockpit em `cockpitZ`,
   e o bocal termina em `nozzleZ` (use `addNozzle`) — é de lá que sai a chama.
2. Inclua `addArcEmitter` na turbina e `addBeamSockets` no cockpit (pontas do arco e dos feixes).
3. Exponha `fans` (giram em Z) e `fins` (o turbo anima `rotation.x`; use `addFins`).
4. Nada de número de jogabilidade aqui; só geometria e cor. Tudo procedural.
5. Simetria: tudo que não está no eixo é espelhado pelos dois lados (`side`, `mirrored`, `addFins` com
   ângulos simétricos). Para girar uma peça que também é achatada, gire a **geometria**
   (`mesh.geometry.rotateZ`), não a malha: a escala é aplicada antes da rotação e entorta a peça.
6. Escolha um timbre em `voice` (`ENGINE_VOICES` em `src/audio.ts`); para um som novo, acrescente uma entrada lá.
7. Registre em `index.ts` (`POD_VARIANTS`).

## Vitrine

Com `npm run dev`: <http://localhost:5173/src/pods/showroom.html> — lista as naves, "Todas lado a lado",
ESPAÇO = turbo. No console: `__hangar.select('vespa')`, `__hangar.all()`, `__hangar.setTurbo(true)` e
`__hangar.view(180, 10, 8)` (câmera fixa: azimute, elevação, distância; 0 = de trás, 180 = de frente).

## No jogo

O jogador escolhe a nave no menu (setas ‹ ›, teclas ←/→ ou D-pad); a escolha fica em
`localStorage` (`CONFIG.storage.ship`). Por baixo: `game.setShip(variant)` → `Podracer.setVariant(variant)`,
que recria só as malhas de turbinas/cockpit e as cores dos destroços. Chamas, feixes, arco, escudo,
sombra e partículas são do `Podracer` e iguais para todas. Em dev: `__game.pod.variant` mostra a nave atual.
Junto com a nave, `main.ts` chama `audio.setEngineVoice(variant.voice)`, que troca o timbre do motor.
