# Infinity Pod — web

O jogo. Corrida infinita 3D de podracer em um cânion desértico. Vite + TypeScript + Three.js + Web Audio API.

**Zero assets externos**: modelos, texturas e sons são 100% procedurais (gerados em código).
O ranking é online, servido pela API em [`../api`](../api/README.md). Sem a API, o jogo funciona sem ranking.

## Rodar

Todos os comandos são executados dentro desta pasta (`web/`):

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # checagem de tipos + bundle em dist/
npm run preview  # serve o build
```

## Controles

Padrões (teclas e botões das ações de jogo podem ser trocados no menu, aba **Configurações**):

| Ação | Teclado | Controle (Xbox / PlayStation) | Toque |
| --- | --- | --- | --- |
| Trocar de faixa | `←` `→` ou `A` `D` | D-pad, analógico esquerdo, `LB`/`RB` (`L1`/`R1`) | deslizar para os lados (uma faixa por gesto) / tocar na metade da tela |
| Pular | `Espaço`, `W` ou `↑` | `A` (`✕`) | deslizar para cima |
| Descer rápido (no ar) | `↓` ou `S` | `B` (`○`), D-pad ↓ | deslizar para baixo |
| Overdrive (barra ≥ 30%) | `Shift`, `E` ou `F` | `X`, `Y`, `RT`, `LT` (`□`, `△`, `R2`, `L2`) | botão redondo TURBO no canto direito (ou tocar na barra) |
| Pausar / continuar | `P` ou `Esc` | `Start` (`Options`) | botão de pausa |
| Jogar / reiniciar | `Enter` / `Espaço` | botão de pular ou de pausar | botão |
| Voltar ao menu | `Esc` (game over) | `B` (`○`) | botão |
| Menu: trocar a nave | `←` `→` | D-pad ← → | setas ‹ › |
| Menu: trocar o cenário inicial | `↑` `↓` | D-pad ↑ ↓ | setas ‹ › |
| Menu: trocar de aba | clique | `LB`/`RB` (`L1`/`R1`) | toque |
| Som | `M` | — | botão de som |

O jogo tem português e inglês: o botão **Idioma / Language** fica na aba **Configurações** (a troca recarrega a
página; sem escolha salva, vale o idioma do navegador).

O volume do motor da nave e o da música têm controles separados no menu, aba **Configurações** (ficam salvos).
Os efeitos (near miss, anéis, batida) não mudam com eles; o botão de som silencia tudo.

O controle usa a Gamepad API e vibra em batidas, near miss, turbo e pouso. Xbox, PS5 (DualSense) e PS4
(DualShock 4) usam o mapeamento padrão do navegador; o jogo só troca os nomes dos botões. O PS2 entra por
adaptador USB, que não tem mapeamento padrão: o jogo traz a ordem de botões do adaptador mais comum e lê o
direcional pelo "chapéu"; se o seu adaptador for diferente, remapeie os botões na aba Configurações (e, em
"Tipo de controle", escolha o tipo na mão se a detecção automática errar). O pulo é só no botão: o analógico
para cima não pula.
Jogando só com o controle, o navegador pode manter o áudio mudo até o primeiro clique ou tecla.

## Mecânicas

- **5 faixas**, colisão por faixa + profundidade (Z) + altura, sem engine de física.
- **Código de cores**: âmbar (cercas baixas, destroços) dá para pular; rosa (barreiras altas) e rocha, só desviando.
- **Plataformas elevadas**: ocupam uma faixa. Com rampa ciano, é só entrar de frente; sem rampa (frente vermelha),
  só pulando de lado. Em cima há anéis e nenhum obstáculo; bater na lateral é colisão.
- **Dificuldade**: a velocidade não tem teto prático (rampa infinita depois de 60 s), as ondas ficam mais
  próximas, com menos faixas livres, ondas que obrigam a pular e plataformas dividindo a pista.
- **Cenários**: a corrida começa no cenário escolhido no menu (padrão: cânion; o menu já mostra ele ao fundo)
  e troca de bioma a cada 30 s (cânion, deserto de lama rachada, floresta de sequoias, Lua, lava, interior de
  nave, neve; o inicial pode voltar). A troca é espacial: o novo
  cenário nasce no fundo, dentro da neblina, e a fronteira vem até o pod. A cada 90 s alterna dia e noite,
  com céu, neblina e luzes próprios por bioma.
- **Near miss ("tirando fina")**: passar na faixa vizinha de um obstáculo dá bônus, carrega o turbo e
  alimenta o combo. O multiplicador cresce com a cadeia: x2 com 1, x3 com 4, x4 com 9… até x9.
- **Overdrive**: velocidade 1.5x, FOV abre, pontos em dobro e o pod atravessa quebrando obstáculos.
- **Escudo defletor** (raro): absorve uma colisão e dá uma breve invencibilidade.
- **Anéis de energia**: pontos e carga de turbo.
- O gerador de ondas mantém sempre um caminho alcançável: nas ondas normais há uma faixa totalmente livre;
  nas ondas de pulo a faixa do caminho só tem obstáculo baixo, com folga extra antes e depois.

## Estrutura

| Arquivo | Responsabilidade |
| --- | --- |
| `src/config.ts` | Todo o balanceamento: velocidades, dificuldade, pontuação, hitbox, câmera, cores |
| `src/podracer.ts` | Modelo procedural do pod, animações, chamas, escudo, explosão |
| `src/world.ts` | Céu, chão (textura em canvas), paredes, arcos, obstáculos, coletáveis, gerador de ondas |
| `src/biomes.ts` | Biomas: paletas de dia/noite, textura do chão, cenário lateral e pano de fundo de cada um |
| `src/procgen.ts` | Helpers procedurais compartilhados (RNG com semente, deslocamento, pintura, merge) |
| `src/particles.ts` | Sistema de partículas compartilhado (faíscas, poeira, explosões) |
| `src/audio.ts` | `SoundEngine`: motor contínuo (um timbre por nave, `ENGINE_VOICES`) e efeitos sintetizados |
| `src/music.ts` | `MusicPlayer`: trilha 16-bit procedural (menu lo-fi animado; corrida de ação em Ré frígio com vinheta de largada e risers; crossfade e "fita parando" na batida), sequenciador look-ahead no relógio de áudio; BPM e volume em `CONFIG.music` |
| `src/pods/` | As naves: visual e timbre de cada uma (ver `src/pods/README.md`) |
| `src/leaderboard.ts` | Ranking (API), bilhete da partida e sessão do piloto (nick + senha) |
| `src/game.ts` | Loop, máquina de estados, controles, pulo, câmera, colisão e pontuação |
| `src/gamepad.ts` | Leitura do controle (Gamepad API) com repetição e vibração |
| `src/controls.ts` | Controles remapeáveis: teclas e botões de cada ação, tipos de controle (Xbox, PS5, PS4, PS2) |
| `src/i18n.ts` | Idiomas (português e inglês): dicionário PT→EN, `t()` e tradução do HTML estático |
| `src/main.ts` | Bootstrap e ligação com o HUD/telas em HTML |

## Ajustes rápidos

Quase tudo se calibra em `src/config.ts`:

- `speed.start` / `speed.max` / `speed.rampSeconds` / `speed.endless*`: curva de velocidade.
- `jump.*`: altura e tempo de pulo. `platform.*`: tamanho e frequência das plataformas.
- `overdrive.*Charge` / `passivePerSec`: quão rápido a barra de turbo enche.
- `difficulty.rowGapStart` / `rowGapEnd`: espaçamento entre ondas (em segundos de viagem).
- `hitbox.forgiveness`: abaixo de 1 perdoa raspões (0.85 = 15% mais generoso).
- `biome.seconds` / `biome.dayNightSeconds`: ritmo da troca de cenário e do ciclo dia/noite.
- `fx.bloom`: desligue em máquinas fracas.

O ranking usa a interface `LeaderboardBackend` (`src/leaderboard.ts`). O `RemoteBackend` chama a API em `leaderboard.apiBase` (padrão `/api`, sobrescrito por `VITE_API_BASE`) Se ela falhar ou passar de `leaderboard.apiTimeoutMs`, as telas mostram "Ranking online indisponível" e nada é gravado localmente. No `npm run dev`, o Vite repassa `/api` para `127.0.0.1:8080`; suba a API com `npm --prefix ../api run dev` para testar o ranking online.

Qualquer pessoa joga, mas a pontuação só é enviada com sessão (nick + senha). Dá para entrar na tela inicial (campo de senha abaixo do nick) ou, sem sessão, no game over, que mostra o formulário "Salvar no ranking": o primeiro login com um nick cria a conta, e os seguintes conferem a senha. Sem login, nada é gravado. A sessão fica em `storage.session`, é conferida com a API ao abrir o jogo e é descartada quando a API responde 401.

Cada corrida pede um bilhete à API ao começar (`POST /api/runs`) e o envio do score leva esse bilhete. Se a API não respondeu no início da corrida, a pontuação não pode ser salva e o game over avisa.
