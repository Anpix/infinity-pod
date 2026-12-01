# Infinity Pod

Corrida infinita 3D de podracer em um cânion desértico. Vite + TypeScript + Three.js + Web Audio API.

**Zero assets externos**: modelos, texturas e sons são 100% procedurais (gerados em código).
O ranking é local (`localStorage`), sem backend.

## Rodar

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # checagem de tipos + bundle em dist/
npm run preview  # serve o build
```

## Controles

| Ação | Teclado | Toque |
| --- | --- | --- |
| Trocar de faixa | `←` `→` ou `A` `D` | deslizar para os lados / tocar na metade da tela |
| Overdrive (barra ≥ 30%) | `Espaço`, `W` ou `↑` | deslizar para cima / tocar na barra |
| Pausar | `P` ou `Esc` | botão de pausa |
| Reiniciar no game over | `Espaço` ou `Enter` | botão |
| Som | `M` | botão de som |

## Mecânicas

- **5 faixas**, colisão por faixa + profundidade (Z), sem engine de física.
- **Near miss ("tirando fina")**: passar na faixa vizinha de um obstáculo dá bônus, carrega o turbo e
  alimenta o combo. O multiplicador cresce com a cadeia: x2 com 1, x3 com 4, x4 com 9… até x9.
- **Overdrive**: velocidade 1.5x, FOV abre, pontos em dobro e o pod atravessa quebrando obstáculos.
- **Escudo defletor** (raro): absorve uma colisão e dá uma breve invencibilidade.
- **Anéis de energia**: pontos e carga de turbo.
- O gerador de ondas mantém sempre um caminho livre alcançável (1 a 2 faixas livres por onda).

## Estrutura

| Arquivo | Responsabilidade |
| --- | --- |
| `src/config.ts` | Todo o balanceamento: velocidades, dificuldade, pontuação, hitbox, câmera, cores |
| `src/podracer.ts` | Modelo procedural do pod, animações, chamas, escudo, explosão |
| `src/world.ts` | Céu, chão (textura em canvas), paredes, arcos, obstáculos, coletáveis, gerador de ondas |
| `src/particles.ts` | Sistema de partículas compartilhado (faíscas, poeira, explosões) |
| `src/audio.ts` | `SoundEngine`: motor contínuo e efeitos sintetizados |
| `src/leaderboard.ts` | Ranking local com scores iniciais fictícios |
| `src/game.ts` | Loop, máquina de estados, controles, câmera, colisão e pontuação |
| `src/main.ts` | Bootstrap e ligação com o HUD/telas em HTML |

## Ajustes rápidos

Quase tudo se calibra em `src/config.ts`:

- `speed.start` / `speed.max` / `speed.rampSeconds`: curva de velocidade.
- `difficulty.rowGapStart` / `rowGapEnd`: espaçamento entre ondas (em segundos de viagem).
- `hitbox.forgiveness`: abaixo de 1 perdoa raspões (0.85 = 15% mais generoso).
- `fx.bloom`: desligue em máquinas fracas.

O ranking usa a interface `LeaderboardBackend` (`src/leaderboard.ts`); para um ranking online basta
implementar `top()` e `submit()` e trocar a instância `backend`.
