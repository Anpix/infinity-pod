# Infinity Pod

Corrida infinita 3D de podracer. O repositório é dividido em duas partes:

| Pasta | O que é |
| --- | --- |
| [`web/`](web/README.md) | O jogo: Vite + TypeScript + Three.js + Web Audio. Build estático em `web/dist/`. |
| [`api/`](api/README.md) | Backend (ainda vazio). Hoje o jogo roda 100% no navegador, com ranking em `localStorage`. |
| `docs/` | Material do evento: guias, acesso e apresentação. |

Na raiz ficam só as coisas compartilhadas: `.gitignore`, `CLAUDE.md`, `.claude/` e `docs/`.

## Rodar o jogo

```bash
cd web
npm install
npm run dev      # http://localhost:5173
npm run build    # checagem de tipos + bundle em web/dist/
npm run deploy   # build + envio de web/dist/ para o servidor
```

Controles, mecânicas e estrutura do código estão em [`web/README.md`](web/README.md).
