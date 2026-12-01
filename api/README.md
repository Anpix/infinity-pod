# Infinity Pod — API

Pasta reservada para o backend. Ainda não há código aqui: o jogo em [`../web`](../web/README.md) funciona sozinho,
com o ranking guardado em `localStorage`.

O ponto de encaixe do lado do jogo já existe: `web/src/leaderboard.ts` usa a interface `LeaderboardBackend`
(`top()` e `submit()`). Um ranking online entra implementando essa interface com chamadas a esta API e
trocando a instância `backend` naquele arquivo.

Segredos e configuração local ficam em `.env` (ignorado pelo git na raiz do repositório).
