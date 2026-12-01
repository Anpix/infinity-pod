# Infinity Pod

Corrida infinita 3D de podracer. O repositório é dividido em duas partes:

- [`web/`](web/README.md): O jogo: Vite + TypeScript + Three.js + Web Audio. Build estático em `web/dist/`.
- [`api/`](api/README.md): API do ranking: Node 24 + SQLite (`node:sqlite`) em um container. O jogo usa o `localStorage` como reserva.
- `docs/`: Material do evento: guias, acesso e apresentação.

Na raiz ficam só as coisas compartilhadas: `.gitignore`, `CLAUDE.md`, `.claude/`, `docs/` e um `package.json` de atalhos, sem dependências.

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
