# Infinity Pod

Corrida infinita 3D (Vite + TypeScript + Three.js + Web Audio). Ver `README.md` para a estrutura.

## Comandos

- `npm run dev` — servidor de desenvolvimento (porta 5173)
- `npm run build` — `tsc --noEmit` + build de produção
- `npm run typecheck` — só a checagem de tipos

## Regras fixas

1. Mudança pontual = edição pontual. Não reescreva arquivos inteiros; altere só o módulo afetado.
2. Zero assets externos: modelos, texturas e áudio são sempre 100% procedurais (nada de .glb/.png/.mp3).
3. `deltaTime` sempre limitado a `CONFIG.maxDelta` (0.05 s) para não haver salto de física ao trocar de aba.
4. Números de balanceamento ficam em `src/config.ts`, não espalhados pelo código.
5. Sem backend: o ranking é `localStorage` atrás da interface `LeaderboardBackend`.
6. Justiça do gerador de ondas (`World.spawnRow`): a faixa do caminho (`pathLane`) fica livre nas ondas normais e só
   com obstáculo baixo nas ondas de pulo; ondas de pulo nunca são consecutivas e têm folga de um pulo inteiro antes
   e depois; plataformas só nas faixas ±2/±1. Qualquer padrão novo precisa manter essas garantias.
7. Código de cores dos obstáculos: âmbar = pulável, rosa/rocha = desviar, ciano = seguro/benefício.

## Biomas

Cada bioma é uma entrada em `BIOMES` (`src/biomes.ts`) com paleta de dia e de noite, um pintor de chão e um construtor
de trecho lateral. `World` só mistura o que o módulo entrega: não coloque cor de céu/luz direto em `world.ts`.
Obstáculos são os mesmos em todos os biomas (só a tinta dos pilares e das plataformas muda).
Para ver um bioma sem esperar: `__game.debugWorld.setBiomeNow('lava', 1)` (0 = dia, 1 = noite).

## Testes manuais

Em modo dev o jogo fica exposto em `window.__game`:
`debugStep(dt, passos)` avança a simulação, `debugSnapshot()` devolve o estado e `debugWorld` dá acesso
aos obstáculos/coletáveis (útil para piloto automático e para validar o gerador de ondas).
