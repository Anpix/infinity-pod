# Infinity Pod — API

API do ranking. Node 24 sem dependências, com SQLite nativo (`node:sqlite`) gravando em `DATA_DIR/ranking.db`. Guarda todas as partidas (tabela `runs`) e a melhor pontuação de cada piloto (tabela `best_scores`, usada no top 10). O piloto é identificado pelo nick normalizado: maiúsculas, de 3 a 12 caracteres.

Cada nick tem dono: o primeiro login com um nick cria a conta com a senha informada (hash `scrypt` com salt). A partir daí, só envia pontuação quem tiver uma sessão desse nick. A sessão é um token aleatório guardado no banco só como hash SHA-256 e vale 30 dias.

O jogo em [`../web`](../web/README.md) consome a API pelo `RemoteBackend` (`web/src/leaderboard.ts`) Não há reserva local: sem a API, o jogo roda sem ranking.

Cada partida precisa de um bilhete (`POST /api/runs`), pedido quando a corrida começa. O envio do score consome o bilhete, que só vale uma vez e por até 30 minutos, e o score não pode passar de `MAX_POINTS_PER_SECOND` (padrão 4.000) vezes os segundos decorridos desde a emissão. Isso impede enviar pontuação sem jogar ou maior do que o tempo de partida permite. Não impede quem automatiza o fluxo e espera o tempo real: o jogo roda no navegador, e o servidor não tem como conferir a partida em si.

## Endpoints

- **`GET /health`**
  - Resposta: `{ "ok": true }`
- **`GET /api/scores?limit=10`**
  - Resposta: top N (máximo 50), no formato `ScoreEntry` do jogo (`id`, `name`, `score`, `maxSpeed`, `createdAt`).
- **`GET /api/scores/player?name=X`**
  - Resposta: melhor pontuação do piloto com a posição (`rank`), ou 404.
- **`GET /api/scores/runs?name=X&limit=10`**
  - Resposta: as últimas N partidas do piloto (máximo 50), da mais recente para a mais antiga, no formato `ScoreEntry`.
- **`POST /api/auth/login`**
  - Corpo: `{ "name", "password" }` (nick de 3 a 12 caracteres, senha de 4 a 128).
  - Resposta: `{ "name", "created", "token", "expiresAt" }`, com 201 quando o nick é novo e a conta foi criada, ou 200 quando a senha confere. 401 se a senha estiver errada, 400 se o nick ou a senha tiverem tamanho inválido.
  - Limite: 10 tentativas por minuto por IP e 10 por nick.
- **`GET /api/auth/me`**
  - Exige `Authorization: Bearer <token>`. Resposta: `{ "name" }`, ou 401 se a sessão não existir ou tiver expirado.
- **`POST /api/auth/logout`**
  - Encerra a sessão do token em `Authorization`. Resposta: 204.
- **`GET /api/profile`**
  - Exige `Authorization: Bearer <token>`. Resposta: `{ "name", "ship", "biome", "lang", "bestScore", "bestSpeed" }`: a nave, o
    cenário inicial e o idioma que o piloto escolheu (`null` se nunca salvou) e o recorde dele (lido de `best_scores`).
    É o que o jogo usa para abrir como estava em qualquer aparelho.
- **`PUT /api/profile`**
  - Exige `Authorization: Bearer <token>`. Corpo: `{ "ship", "biome", "lang" }` (qualquer combinação; ids curtos em minúsculas).
  - Grava em `profiles` e responde o perfil atualizado. 400 se o id for inválido ou o corpo vier vazio.
  - Limite: 30 por minuto por IP.
- **`POST /api/runs`**
  - Emite o bilhete de uma partida. Não exige sessão (quem joga sem login pode entrar no game over).
  - Resposta: 201 com `{ "runId", "startedAt" }`.
  - Limite: 30 por minuto por IP.
- **`POST /api/scores`**
  - Exige `Authorization: Bearer <token>`; sem sessão válida, 401 (o bilhete não é consumido). O piloto vem da sessão, não do corpo.
  - Corpo: `{ "runId", "score", "maxSpeed" }`
  - 409 se o bilhete não existir, já tiver sido usado ou tiver expirado; 422 se o score passar do teto para a duração da partida.
  - Grava a partida em `runs` e atualiza `best_scores` na mesma transação.
  - Resposta: 201 com a melhor entrada do piloto, `rank` e `isBest` (se esta corrida virou o recorde dele).
  - Limite: 30 envios por minuto por IP (`X-Forwarded-For`).
- **`DELETE /api/scores/player?name=X`**
  - Moderação: apaga as partidas, a pontuação, a conta e as sessões do piloto, o que libera o nick. Exige `Authorization: Bearer $ADMIN_TOKEN`; sem a variável definida, responde sempre 401.

## Esquema

A versão do esquema fica em `PRAGMA user_version`. Ao subir num banco com versão 0, a API zera `best_scores`: as pontuações antigas não têm dono. Na versão 2, cada melhor pontuação que já existia vira uma partida em `runs`.

## Rodar local

```bash
npm run dev    # http://127.0.0.1:8080, banco em ./data
```

Com a API rodando, o `npm run dev` de `web/` repassa `/api` para ela.

## Variáveis

- `PORT` (padrão `8080`) e `HOST` (padrão `0.0.0.0`).
- `DATA_DIR` (padrão `./data`; no container, `/data`, montado no volume `ranking`).
- `ADMIN_TOKEN`: habilita o `DELETE`.
- `MAX_POINTS_PER_SECOND` (padrão `4000`): teto de pontos por segundo de partida.

Segredos e configuração local ficam em `.env` (ignorado pelo git na raiz do repositório).

## Deploy

O `compose.yaml` publica a API em `127.0.0.1:3002`, com `restart: unless-stopped` e limites de 128 MB de RAM, 0,5 vCPU e 64 processos (o total da dupla é 1,5 GB e 1 vCPU). O front continua em `~/www`: o servidor entrega o que existe lá e repassa o resto (`/api/*`, `/health`) para a porta 3002.

```bash
npm run deploy          # dentro de api/
npm run api:deploy      # da raiz
```

O script cria o contexto Docker `startwars` (`ssh://startwars`, o mesmo host do `~/.ssh/config` usado pelo deploy do front) se ele ainda não existir, roda `docker --context startwars compose up -d --build --wait` e só termina quando o healthcheck do container passa. O `ADMIN_TOKEN` vem do ambiente ou de `api/.env` (`ADMIN_TOKEN=<segredo>`); sem ele, o `DELETE` fica desabilitado.

O build roda na máquina do evento (amd64). Depois de um reboot, o Docker da dupla recria o container sozinho. Para simular: `ssh startwars 'systemctl --user restart docker'`.
