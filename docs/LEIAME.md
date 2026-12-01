# START() WARS — dupla02

| O que        | Valor                                                 |
| ------------ | ----------------------------------------------------- |
| Seu endereço | https://dupla02.184-194-31-153.sslip.io/              |
| Sua porta    | 3002 (tudo o que chega no seu endereço vai para ela)  |
| Acesso       | ssh dupla02@184.194.31.153                            |
| Docker       | só de vocês (rootless): `docker ps`, `docker compose` |
| Dados        | volumes do Docker ou ~/data                           |

## A regra é uma só

Coloquem no ar o que quiserem, na tecnologia que quiserem, desde que:

1. respondam HTTP na porta **3002**;
2. voltem sozinhos depois de um reboot da máquina (a banca reinicia tudo após o code freeze);
3. guardem os dados em disco (volume do Docker ou ~/data), não só na memória.

Páginas, API, WebSocket, qualquer caminho: tudo o que chega em https://dupla02.184-194-31-153.sslip.io
vai para a porta 3002, na raiz, sem prefixo. O IP real do jogador vem no cabeçalho
X-Forwarded-For.

## Jeito 1 — Docker Compose (qualquer linguagem, com banco)

Na pasta do projeto, um `compose.yaml` como este:

    services:
      app:
        build: .
        ports: ["127.0.0.1:3002:8080"]   # 8080 = porta da aplicação dentro do container
        restart: unless-stopped            # é isto que faz voltar depois do reboot
        environment:
          DATABASE_URL: postgres://jam:jam@db:5432/jam
      db:
        image: postgres:17
        restart: unless-stopped
        environment: { POSTGRES_USER: jam, POSTGRES_PASSWORD: jam }
        volumes: [dados:/var/lib/postgresql/data]
    volumes:
      dados:

Depois: `docker compose up -d --build`. Logs: `docker compose logs -f`.

## Jeito 2 — Direto do seu computador, sem copiar arquivos

    docker context create startwars --docker "host=ssh://dupla02@184.194.31.153"
    docker --context startwars compose up -d --build

O build roda nesta máquina (Linux amd64). Se gerar a imagem num Mac M1/M2/M3,
use `--platform linux/amd64`, senão ela não roda aqui. Se a sua chave não for a
padrão do SSH, use o atalho `Host startwars` do ACESSO.txt e `host=ssh://startwars`.

## Jeito 3 — Sem Docker

Instalem a linguagem que quiserem, sem sudo, com o mise: `mise use -g node@22`,
`python@3.12`, `go@1.23`, `java@21`, `bun`, `deno`, `rust`... (`mise registry` lista tudo).

Coloquem o código em ~/app e criem ~/app/start.sh, rodando em primeiro plano e com `exec`:

    #!/usr/bin/env bash
    exec mise exec -- node server.js

Depois: `chmod +x ~/app/start.sh && systemctl --user restart app`.
Status: `systemctl --user status app`. Logs: `journalctl --user -u app -f`.
Variáveis disponíveis: PORT=3002, HOST=127.0.0.1, DATA_DIR=$HOME/data, DUPLA=dupla02.

## Jeito 4 — Só arquivos (HTML, JS, CSS)

    rsync -av --delete ./dist/ dupla02@184.194.31.153:www/
    ssh dupla02@184.194.31.153 'chmod -R a+rX www'

O `chmod` deixa o servidor ler os arquivos. No Windows sem rsync, troque a primeira
linha por `scp -r ./dist/* dupla02@184.194.31.153:www/`.

Arquivos que existem em ~/www têm prioridade; o que não existir lá vai para a porta 3002.
Dá para misturar: front em ~/www, API na porta. Só com arquivos, rotas de página como
/ranking não existem: usem uma página só ou rotas com #.

## Limites e regras

- 1536M de RAM, 100% de um vCPU e 2048 processos para tudo o que vocês
  rodam (containers, builds, VS Code). Estourar a memória derruba só o que é de vocês.
- O disco é compartilhado: limpem imagens velhas com `docker system prune`.
- Imagens do Docker Hub vêm de um espelho. Se alguma der erro de limite ou não for
  encontrada, usem `public.ecr.aws/docker/library/<imagem>` (ex.: public.ecr.aws/docker/library/node:22).
- Sem sudo. Usem só a sua porta (3002). Ocupar a porta ou a área de outra dupla,
  ou derrubar a máquina, desclassifica a dupla.
