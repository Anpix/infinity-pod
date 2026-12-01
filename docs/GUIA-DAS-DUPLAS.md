# START() WARS — Guia das duplas

Versão de 30/11/2026.

Cada dupla tem um endereço, uma porta e um Docker só dela. Linguagem, framework e banco são livres, desde que cumpram as três condições de A regra.

## O que vocês recebem

Troquem 07 pelo número da dupla (01 a 10). O `ACESSO.txt` do pacote traz tudo preenchido.

| Item            | dupla07                                                      |
| --------------- | ------------------------------------------------------------ |
| Endereço        | `https://dupla07.184-194-31-153.sslip.io/`                   |
| Porta           | `3007`: tudo o que chega no endereço vai para ela            |
| Acesso          | `ssh dupla07@184.194.31.153`, com a chave do pacote          |
| Docker          | Um Docker só da dupla: `docker`, `docker compose`            |
| Sem Docker      | Node 22 e Python 3 prontos; outras linguagens pelo `mise`    |
| Dados           | Volumes do Docker ou `~/data`                                |
| Limites (fixos) | 1,5 GB de RAM (+512 MB de swap), 1 vCPU, 2.048 processos     |
| Máquina         | Ubuntu 24.04, amd64, sem sudo, compartilhada pelas 10 duplas |

## A regra

Qualquer tecnologia vale, desde que a aplicação:

1. **responda HTTP na porta da dupla**;
2. **volte sozinha depois de um reboot** da máquina;
3. **guarde os dados em disco** (volume do Docker ou `~/data`).

O resto é livre: linguagem, banco, WebSocket, um container ou vários, e o jeito de publicar.

## Como o tráfego chega na aplicação

```
jogador ──> Caddy (HTTPS, WebSocket) ──> o arquivo existe em ~/www?
                                           ├── sim ──> entrega o arquivo de ~/www
                                           └── não ──> porta 3007 (127.0.0.1:3007)
                                                         ├── Docker Compose, processo sem Docker...
                                                         └── nada escutando ──> página 502
```

Um site só de arquivos fica em `~/www`; uma aplicação, com ou sem Docker, escuta na porta. Sem nada na porta, aparece a página 502.

## Primeiro acesso

Façam antes do evento, da rede onde vão trabalhar.

1. **Guardem a chave** (arquivo `dupla07`):
   - Mac/Linux: `mkdir -p ~/.ssh && cp dupla07 ~/.ssh/startwars-dupla07 && chmod 600 ~/.ssh/startwars-dupla07`
   - Windows (PowerShell): `copy dupla07 $env:USERPROFILE\.ssh\startwars-dupla07` e depois `icacls "$env:USERPROFILE\.ssh\startwars-dupla07" /inheritance:r /grant:r "$($env:USERNAME):(R)"`
2. **Criem o atalho** em `~/.ssh/config` (Windows: `%USERPROFILE%\.ssh\config`):

   ```
   Host startwars
     HostName 184.194.31.153
     User dupla07
     IdentityFile ~/.ssh/startwars-dupla07
   ```

3. **Testem:** `ssh startwars` deve abrir um terminal, e `cat ~/LEIAME.md` mostra as instruções da dupla. Se travar, a rede pode estar bloqueando a porta 22: avisem um Mestre.

Daqui em diante, `startwars` substitui `dupla07@184.194.31.153`. A chave é só da dupla: nada de repositório, imagem ou chat.

## Publicar

Escolham um jeito; dá para misturar (front em `~/www`, API na porta).

### 1. Docker Compose na máquina

Em `ssh startwars`, tragam o projeto (`git clone`) e rodem `docker compose up -d --build`. Exemplo com app e Postgres:

```yaml
services:
  app:
    build: .
    ports: ['127.0.0.1:3007:8080'] # 8080 = porta da aplicação dentro do container
    restart: unless-stopped # é isto que faz voltar depois do reboot
    environment:
      DATABASE_URL: postgres://jam:jam@db:5432/jam
    depends_on:
      db: { condition: service_healthy }
  db:
    image: postgres:17-alpine
    restart: unless-stopped
    environment: { POSTGRES_USER: jam, POSTGRES_PASSWORD: jam }
    volumes: [dados:/var/lib/postgresql/data]
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U jam']
      interval: 3s
      retries: 20
volumes:
  dados:
```

### 2. Docker do notebook

Com Docker no notebook e o atalho `startwars`, o build roda na máquina do evento:

```bash
docker context create startwars --docker "host=ssh://startwars"
docker --context startwars compose up -d --build
```

### 3. Sem Docker

1. Instalem a linguagem: `mise use -g go@1.23` (ou `node@22`, `python@3.12`, `java@21`; `mise registry` lista todas).
2. Coloquem o código em `~/app` com um `~/app/start.sh` que roda em primeiro plano e termina com `exec`:

   ```bash
   #!/usr/bin/env bash
   exec mise exec -- node server.js
   ```

3. Rodem `chmod +x ~/app/start.sh && systemctl --user restart app`.

O serviço recebe `PORT=3007`, `HOST=127.0.0.1`, `DATA_DIR` e `DUPLA`; variáveis do `.bashrc` não chegam a ele.

### 4. Só arquivos (HTML, JS, CSS)

```bash
rsync -av --delete ./dist/ startwars:www/
ssh startwars 'chmod -R a+rX www'
```

O `chmod` deixa o servidor ler os arquivos. Sem rsync (Windows): `scp -r ./dist/* startwars:www/`. Sem aplicação na porta, rotas como `/ranking` não existem: usem uma página só ou rotas com `#`.

## Ao codar

O que mais derruba um deploy:

- **Porta e bind.** Sem Docker, escutem em `HOST:PORT`. Com Docker, escutem em `0.0.0.0` dentro do container e publiquem em `127.0.0.1:3007`; `127.0.0.1` dentro do container dá 502.
- **Raiz, sem prefixo.** A aplicação responde em `/`: caminhos absolutos funcionam, e front e API no mesmo endereço dispensam CORS.
- **HTTPS e WebSocket.** O certificado fica com o servidor; a aplicação recebe HTTP comum. WebSocket funciona (`wss://`), e o IP do jogador vem em `X-Forwarded-For`.
- **Placar.** Melhor pontuação por pessoa, que sobrevive ao F5 e aparece em outro dispositivo: guardem no servidor, não no `localStorage`.
- **Dados.** Em volume nomeado ou `~/data`; o que fica só dentro do container some no próximo `--build`.
- **Reboot.** `restart: unless-stopped` em todo serviço Docker (o serviço `app` já volta sozinho). Se a aplicação depende do banco, usem `healthcheck` com `depends_on` ou tentem conectar de novo.
- **Limites fixos.** 1,5 GB de RAM e 1 vCPU para tudo da dupla, inclusive builds e o VS Code Remote-SSH; não há como aumentar. Ao estourar, o kernel mata o maior processo da dupla. Desenvolvam no notebook e publiquem aqui.
- **Imagens e arquitetura.** A máquina é amd64: imagem gerada em Mac M1/M2/M3 precisa de `--platform linux/amd64` (o jeito 2 evita isso). Imagens do Docker Hub vêm por um espelho; se falhar, usem `public.ecr.aws/docker/library/<imagem>`.
- **Segredos.** Nada de senhas ou chaves em `~/www`, no repositório ou em imagens.

## Checkpoints

CP1 e CP2 contam a partir do início do desenvolvimento.

| Momento                           | O que é conferido                                                                                               |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| CP1 (1 h)                         | O endereço da dupla responde 200                                                                                |
| CP2 (2 h)                         | O placar: melhor pontuação por pessoa, que sobrevive ao F5, e o top 10 em outro dispositivo                     |
| Code freeze (horário a confirmar) | A partir dele, nenhum deploy                                                                                    |
| Teste de reinício                 | Após o code freeze, a máquina é reiniciada; quem volta sozinho em cerca de 1 minuto pontua em qualidade técnica |

Para simular o reinício antes: `systemctl --user restart docker` (ou `restart app`) e confiram que tudo volta.

## Regras de convivência

A máquina é compartilhada, e os Mestres acompanham num painel o site, a memória e o dono de cada porta de todas as duplas.

- Usem só a porta da dupla.
- Não acessem a área, os containers ou os dados de outra dupla.
- **Ocupar a porta ou a área de outra dupla, ou derrubar a máquina, desclassifica a dupla.**

## Quando algo dá errado

| Sintoma                                          | Causa provável                                                | O que fazer                                                 |
| ------------------------------------------------ | ------------------------------------------------------------- | ----------------------------------------------------------- |
| Página 502 "nada respondendo na porta"           | Nada na 3007, ou app em `127.0.0.1` dentro do container       | `docker compose ps` e `logs`; app em `0.0.0.0` no container |
| Arquivo de `~/www` dá 502                        | Arquivo sem permissão de leitura                              | `ssh startwars 'chmod -R a+rX www'`                         |
| A raiz mostra um arquivo antigo, não a aplicação | Existe `~/www/index.html`                                     | Esvaziem `~/www`                                            |
| `Permission denied (publickey)`                  | Chave errada ou com permissão aberta                          | `chmod 600` na chave; conferir o atalho                     |
| SSH parado até dar timeout                       | Rede bloqueando a porta 22                                    | Tentem outra rede e avisem um Mestre                        |
| `toomanyrequests` ou imagem não encontrada       | Limite do Docker Hub ou imagem fora do espelho                | `public.ecr.aws/docker/library/<imagem>`                    |
| `exec format error`                              | Imagem ARM gerada no Mac                                      | Jeito 2 ou `--platform linux/amd64`                         |
| `Exited (137)` ou reinício sem parar             | Falta de memória                                              | Reduzam o consumo: o limite não aumenta                     |
| O site não volta após o reboot                   | Falta `restart: unless-stopped`, ou `start.sh` sem `chmod +x` | Corrijam e simulem com `systemctl --user restart docker`    |
| `Cannot connect to the Docker daemon`            | Docker da dupla parado                                        | `systemctl --user start docker`                             |
| `no space left on device`                        | Disco da máquina cheio                                        | `docker system prune` e avisem um Mestre                    |

## Cola de comandos

```bash
# entrar na máquina e ler as instruções da dupla
ssh startwars
cat ~/LEIAME.md

# Docker (na máquina, ou do notebook com --context startwars)
docker compose up -d --build      # subir ou atualizar
docker compose ps                 # o que está rodando
docker compose logs -f            # logs ao vivo
docker compose down               # parar (os volumes ficam)
docker system prune               # limpar imagens e containers parados

# sem Docker
mise use -g node@22               # instalar uma linguagem
systemctl --user restart app      # subir ou reiniciar ~/app/start.sh
journalctl --user -u app -f       # logs ao vivo

# só arquivos
rsync -av --delete ./dist/ startwars:www/ && ssh startwars 'chmod -R a+rX www'

# conferir de fora
curl -I https://dupla07.184-194-31-153.sslip.io/
```
