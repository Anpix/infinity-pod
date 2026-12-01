# Infinity Pod

Corrida infinita 3D de podracer. O repositório é dividido em duas partes:

- [`web/`](web/README.md): O jogo: Vite + TypeScript + Three.js + Web Audio. Build estático em `web/dist/`.
- [`api/`](api/README.md): API do ranking: Node 24 + SQLite (`node:sqlite`) em um container. As pontuações ficam só no servidor, em `ranking.db` no volume Docker `ranking`.
- `docs/`: Material do evento: guias, acesso e apresentação.

Na raiz ficam só as coisas compartilhadas: `.gitignore`, `CLAUDE.md`, `.claude/`, `docs/` e um `package.json` de atalhos, sem dependências.

## Jogar a versão publicada

O jogo da equipe (dupla02) está em **<https://dupla02.184-194-31-153.sslip.io/>**.

1. Abra o endereço em um navegador atualizado (Chrome, Edge, Firefox ou Safari), no computador ou no celular.
2. Na tela inicial, digite o nick do piloto (é o nome que aparece no ranking) e escolha a nave com `←` `→`.
3. Aperte `Enter` ou o botão de jogar para começar.
4. Jogue com o teclado (`←` `→` para trocar de faixa, `Espaço` para pular, `Shift` para o overdrive), com um controle Xbox ou deslizando o dedo na tela. A lista completa está em [`web/README.md`](web/README.md#controles).

O front é servido de `~/www` no servidor e o resto (`/api/*`, `/health`) vai para a API na porta 3002. Para conferir se a API está no ar, <https://dupla02.184-194-31-153.sslip.io/health> deve responder `{"ok":true}`. Se ela cair, o jogo continua funcionando, mas sem ranking: nenhuma pontuação é gravada no navegador.

## Comandos da raiz

Cada script da raiz no formato `<parte>:<script>` roda o script de mesmo nome no `package.json` da parte (`web/` ou `api/`).

```bash
npm run install         # npm install em web/ e api/
npm run web:dev         # http://localhost:5173
npm run web:build       # checagem de tipos + bundle em web/dist/
npm run web:typecheck   # só a checagem de tipos
npm run web:preview     # serve o build de web/dist/
npm run web:deploy      # build + envio de web/dist/ para o servidor
npm run api:dev         # API em modo watch
npm run api:start       # API sem watch
npm run api:deploy      # build e subida do container no servidor
```

Controles, mecânicas e estrutura do código estão em [`web/README.md`](web/README.md).
