# Infinity Pod

Corrida infinita 3D (Vite + TypeScript + Three.js + Web Audio).

## Estrutura do repositório

- `web/` — o jogo (tudo o que existe hoje). Ver `web/README.md` para a estrutura do código.
- `api/` — API do ranking (Node 24 + `node:sqlite`, sem dependências, em container). Ver `api/README.md`.
- Raiz — apenas o que é compartilhado: `.gitignore`, `CLAUDE.md`, `.claude/`, `docs/` e um `package.json` só de atalhos.
  O `package.json` da raiz só tem uma devDependency, o `concurrently` (para o `npm run dev` subir as duas partes): cada script `<parte>:<script>` apenas repassa para o `package.json` da parte com `npm --prefix <parte>`. Não coloque outras dependências nem configuração de build na raiz: cada parte tem a sua. Ao criar um script em `web/` ou `api/`, adicione o atalho correspondente na raiz.

## Comandos (rodar dentro de `web/`)

- `npm run dev` — servidor de desenvolvimento (porta 5173)
- `npm run build` — `tsc --noEmit` + build de produção em `web/dist/`
- `npm run typecheck` — só a checagem de tipos
- `npm run deploy` — build + envio de `web/dist/` para o servidor

Da raiz, `npm run dev` sobe a API (porta 8080) e o jogo (porta 5173) juntos, com a saída prefixada por `[api]`/`[web]`; Ctrl+C encerra os dois. Para uma parte só, use `npm run web:<script>` ou `npm run api:<script>` (ex.: `npm run web:typecheck`, `npm run api:dev`). `npm install` na raiz instala as duas partes (o script `install` da raiz roda `web:install` e `api:install`).

## Regras fixas

1. Mudança pontual = edição pontual. Não reescreva arquivos inteiros; altere só o módulo afetado.
2. Zero assets externos: modelos, texturas e áudio são sempre 100% procedurais (nada de .glb/.png/.mp3).
3. `deltaTime` sempre limitado a `CONFIG.maxDelta` (0.05 s) para não haver salto de física ao trocar de aba.
4. Números de balanceamento ficam em `web/src/config.ts`, não espalhados pelo código.
5. O ranking passa pela interface `LeaderboardBackend` (`web/src/leaderboard.ts`): o `RemoteBackend` fala com a `api/`. Pontuação fica só no servidor (regra do evento): sem API, o jogo continua funcionando, mas sem ranking, e nada é gravado no `localStorage`.
   Nenhuma pontuação é enviada sem sessão de nick + senha (`AuthBackend`, mesmo arquivo) e sem o bilhete da partida (`POST /api/runs`, pedido quando a corrida começa).
6. Justiça do gerador de ondas (`World.spawnRow`): a faixa do caminho (`pathLane`) fica livre nas ondas normais e só
   com obstáculo baixo nas ondas de pulo; ondas de pulo nunca são consecutivas e têm folga de um pulo inteiro antes
   e depois; plataformas só nas faixas ±2/±1. Qualquer padrão novo precisa manter essas garantias.
7. Código de cores dos obstáculos: âmbar = pulável, rosa/rocha = desviar, ciano = seguro/benefício.
8. Idiomas (português e inglês, `web/src/i18n.ts`): o texto em português é a chave. Todo texto novo visível
   ao jogador passa por `t('...')` no código (o HTML estático é traduzido sozinho) e ganha a tradução em `EN`.

## Biomas

Cada bioma é uma entrada em `BIOMES` (`web/src/biomes.ts`) com paleta de dia e de noite, um pintor de chão e um construtor
de trecho lateral. `World` só mistura o que o módulo entrega: não coloque cor de céu/luz direto em `world.ts`.
Obstáculos são os mesmos em todos os biomas (só a tinta dos pilares e das plataformas muda).
Para ver um bioma sem esperar: `__game.debugWorld.setBiomeNow('lava', 1)` (0 = dia, 1 = noite).

## Testes manuais

Em modo dev o jogo fica exposto em `window.__game`:
`debugStep(dt, passos)` avança a simulação, `debugSnapshot()` devolve o estado e `debugWorld` dá acesso
aos obstáculos/coletáveis (útil para piloto automático e para validar o gerador de ondas).
