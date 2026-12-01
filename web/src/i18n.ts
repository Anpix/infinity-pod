import { CONFIG } from './config';

/**
 * Idiomas do jogo: português (o texto que está no código e no HTML) e inglês.
 *
 * O texto em português é a própria chave: `t('Jogar')` devolve "Jogar" ou "Play". Para um texto novo,
 * escreva em português no código/HTML e acrescente a tradução em `EN`; sem tradução, aparece em português.
 * O HTML estático é traduzido por `translateDom()`, que percorre os textos e os atributos
 * `title`/`aria-label`/`placeholder`. Trocar de idioma salva a escolha e recarrega a página.
 */
export type Lang = 'pt' | 'en';

const EN: Record<string, string> = {
  // ---- menu ----
  'Canyon Run · Setor 7': 'Canyon Run · Sector 7',
  'Feita por Andrew': 'Made by Andrew',
  'Pavam e Rafael': 'Pavam and Rafael',
  'Acelere sem fim: tire fina, carregue o turbo e não bata.':
    "Race forever: skim obstacles, charge the turbo, don't crash.",
  Corrida: 'Race',
  Configurações: 'Settings',
  'Como jogar': 'How to play',
  'Piloto / Nick': 'Pilot / Nick',
  'SEU NICK': 'YOUR NICK',
  PILOTO: 'PILOT',
  'Piloto autenticado neste aparelho.': 'Pilot signed in on this device.',
  Sair: 'Sign out',
  Senha: 'Password',
  'para salvar no ranking': 'to save to the leaderboard',
  Entrar: 'Sign in',
  Jogar: 'Play',
  'Nenhuma corrida registrada ainda.': 'No races recorded yet.',
  '{n}º': '#{n}',

  // ---- configurações ----
  Nave: 'Ship',
  'Nave anterior': 'Previous ship',
  'Nave anterior (←)': 'Previous ship (←)',
  'Próxima nave': 'Next ship',
  'Próxima nave (→)': 'Next ship (→)',
  'Nave {name}': 'Ship {name}',
  'Muda o visual e o som do motor — todas têm a mesma performance.':
    'Changes the look and the engine sound — every ship performs the same.',
  'Cenário inicial': 'Starting scenery',
  'Cenário anterior': 'Previous scenery',
  'Cenário anterior (↑)': 'Previous scenery (↑)',
  'Próximo cenário': 'Next scenery',
  'Próximo cenário (↓)': 'Next scenery (↓)',
  'Cenário {name}': 'Scenery {name}',
  Som: 'Sound',
  'Motor da nave': 'Ship engine',
  Música: 'Music',
  Controles: 'Controls',
  'Restaurar padrão': 'Restore defaults',
  'Tipo de controle': 'Controller type',
  Automático: 'Automatic',
  'Automático ({name})': 'Automatic ({name})',
  'PlayStation 2 (adaptador USB)': 'PlayStation 2 (USB adapter)',
  'Clique numa tecla ou botão e aperte o novo (Esc cancela). Direcional e analógico sempre trocam de faixa.':
    'Click a key or button and press the new one (Esc cancels). D-pad and stick always change lanes.',
  Ação: 'Action',
  Teclado: 'Keyboard',
  Controle: 'Controller',
  'Faixa à esquerda': 'Lane left',
  'Faixa à direita': 'Lane right',
  Pular: 'Jump',
  'Descer rápido': 'Fast drop',
  Pausar: 'Pause',
  'Voltar ao menu': 'Back to menu',
  'Trocar de faixa': 'Change lane',
  Espaço: 'Space',
  '{action}: trocar a tecla': '{action}: change key',
  '{action}: trocar o botão do controle': '{action}: change controller button',
  'Aperte a tecla…': 'Press a key…',
  'Aperte o botão…': 'Press a button…',
  'Tecla reservada: escolha outra': 'Reserved key: pick another',
  'Controles restaurados': 'Controls restored',
  'Controle conectado': 'Controller connected',
  'Controle conectado: {name}': 'Controller connected: {name}',
  'Controle desconectado': 'Controller disconnected',

  // ---- como jogar ----
  Objetivo: 'Goal',
  ': ir o mais longe possível sem bater. A velocidade só aumenta.':
    ': get as far as you can without crashing. Speed only goes up.',
  Âmbar: 'Amber',
  ': pule.': ': jump.',
  Rosa: 'Pink',
  'e rocha: desvie. Rampas': 'and rock: dodge.',
  ciano: 'Cyan',
  'levam às plataformas.': 'ramps lead up to the platforms.',
  ': passar colado num obstáculo dá bônus, sobe o combo (até x9) e carrega o turbo.':
    ': passing right next to an obstacle gives a bonus, raises the combo (up to x9) and charges the turbo.',
  '(barra ≥ 30%): mais velocidade, pontos em dobro e o pod quebra obstáculos.':
    '(bar ≥ 30%): more speed, double points and the pod smashes through obstacles.',
  Anéis: 'Rings',
  'dão pontos e turbo. O': 'give points and turbo. The',
  escudo: 'shield',
  'absorve uma batida.': 'absorbs one hit.',
  Toque: 'Touch',
  'Deslize ← → (uma faixa por gesto), ↑ pula, ↓ desce. Tocar na barra liga o overdrive.':
    'Swipe ← → (one lane per swipe), ↑ jumps, ↓ drops. Tap the TURBO button or the bar for overdrive.',
  'No menu': 'In the menu',
  'trocam a nave,': 'change the ship,',
  'o cenário. No controle, os botões de faixa trocam de aba.':
    'the scenery. On a controller, the lane buttons switch tabs.',

  // ---- HUD e avisos em corrida ----
  Pontuação: 'Score',
  Carregando: 'Charging',
  'Ativo · 2x pontos': 'Active · 2x points',
  'Pronto · {key}': 'Ready · {key}',
  'Pronto · Toque': 'Ready · Tap',
  Escudo: 'Shield',
  'Escudo defletor': 'Deflector shield',
  'Pausar ({key})': 'Pause ({key})',
  Silenciar: 'Mute',
  'Ativar som': 'Unmute',
  'Som (M)': 'Sound (M)',
  'POR CIMA +{n}!': 'OVER THE TOP +{n}!',
  'ESCUDO ABSORVEU!': 'SHIELD ABSORBED!',
  'ESCUDO ATIVO': 'SHIELD ON',
  'SETOR: {name}': 'SECTOR: {name}',
  ANOITECEU: 'NIGHT FALLS',
  AMANHECEU: 'DAYBREAK',

  // ---- pausa e fim de corrida ----
  Pausado: 'Paused',
  Continuar: 'Resume',
  'Sair para o menu': 'Quit to menu',
  '★ Novo recorde ★': '★ New record ★',
  'Fim de corrida': 'Race over',
  'Pontuação final': 'Final score',
  'Vel. máxima': 'Top speed',
  Saltos: 'Hops',
  Tempo: 'Time',
  'Salvar no ranking': 'Save to the leaderboard',
  'Entre com nick e senha para registrar a pontuação. Nick novo? A senha que você digitar agora passa a ser a dele.':
    'Sign in with nick and password to save your score. New nick? The password you type now becomes its password.',
  'Entrar e salvar': 'Sign in and save',
  'Mostrar menos': 'Show less',
  'Ver top {n}': 'See top {n}',
  'Ver top 10': 'See top 10',
  'Jogar novamente': 'Play again',

  // ---- login ----
  'Não foi possível entrar agora. Tente de novo.': 'Could not sign in right now. Try again.',
  'Use um nick de {minName} a {maxName} caracteres e uma senha de {min} a {max}.':
    'Use a nick of {minName} to {maxName} characters and a password of {min} to {max}.',
  'Ranking online indisponível no momento.': 'Online leaderboard unavailable right now.',
  'Pontuação recusada pelo servidor.': 'Score rejected by the server.',
  'Ranking online indisponível: a pontuação não foi salva.': 'Online leaderboard unavailable: your score was not saved.',
  'Senha incorreta para este nick. Se o nick não for seu, escolha outro.':
    'Wrong password for this nick. If the nick is not yours, pick another.',
  'Muitas tentativas. Espere um minuto e tente de novo.': 'Too many attempts. Wait a minute and try again.',
  'Ranking online indisponível. Tente de novo em instantes.': 'Online leaderboard unavailable. Try again in a moment.',
  'Não foi possível salvar a pontuação. Entre de novo.': 'Could not save your score. Sign in again.',
  'Piloto {name} registrado': 'Pilot {name} registered',
  'Bem-vindo de volta, {name}': 'Welcome back, {name}',

  // ---- erro fatal ----
  'WebGL indisponível': 'WebGL unavailable',
  'Não foi possível iniciar o renderizador 3D neste navegador.': 'Could not start the 3D renderer in this browser.',
  'Não foi possível iniciar o renderizador 3D: {msg}': 'Could not start the 3D renderer: {msg}',
  'Erro desconhecido.': 'Unknown error.',

  // ---- cenários (contexto "bioma": "Nave" aqui é o interior de uma nave, não a nave do jogador) ----
  'bioma|Cânion': 'Canyon',
  'bioma|Deserto': 'Desert',
  'bioma|Floresta': 'Forest',
  'bioma|Lua': 'Moon',
  'bioma|Nave': 'Starship',
  'bioma|Neve': 'Snow',

  // ---- naves ----
  Trapaceiro: 'Trickster',
  'Asa Cruzada': 'Crosswing',
  Sentinela: 'Sentinel',
  Tufão: 'Typhoon',
  Quarteto: 'Quartet',
  Brasa: 'Ember',
  Vespa: 'Wasp',
  Cometa: 'Comet',
  'A original: turbinas cilíndricas prata com faixa laranja e cockpit em gota.':
    'The original: silver cylinder turbines with an orange stripe and a teardrop cockpit.',
  'Motores laranja abertos em X, grelhas pretas e motor em batidas.':
    'Orange engines split in an X, black louvers and a thumping engine.',
  'Caça branco de quatro motores, asas em X e canhões nas pontas.':
    'White four-engine fighter with X-shaped wings and cannons on the tips.',
  'Cabine em bola, janela octogonal e painéis hexagonais em pé.':
    'Ball cockpit, octagonal window and upright hexagonal panels.',
  'Turbinas-barril verde-oliva com bocal largo, aletas de radiador e frisos âmbar.':
    'Olive-green barrel turbines with a wide intake, radiator ribs and amber trim.',
  'Pares de turbinas empilhadas, armação exposta e coletor traseiro único.':
    'Stacked turbine pairs, exposed frame and a single rear collector.',
  'Casco sextavado vermelho-escuro com mandíbulas laterais laranja e cockpit em cunha.':
    'Dark red hexagonal hull with orange side jaws and a wedge cockpit.',
  'Ovos listrados amarelo e preto com spinner gigante e cockpit de ferrão.':
    'Yellow-and-black striped eggs with a giant spinner and a stinger cockpit.',
  'Fuselagem roxa com lâminas dorsais magenta e cockpit achatado em arraia.':
    'Purple fuselage with magenta dorsal blades and a flat, ray-shaped cockpit.',
};

function detect(): Lang {
  try {
    const saved = localStorage.getItem(CONFIG.storage.lang);
    if (saved === 'pt' || saved === 'en') return saved;
  } catch {
    /* sem armazenamento: usa o idioma do navegador */
  }
  return (navigator.language ?? 'pt').toLowerCase().startsWith('pt') ? 'pt' : 'en';
}

/** Idioma em uso (fixo durante a sessão: trocar recarrega a página). */
export const lang: Lang = detect();

/** Localidade para formatar números. */
export const locale = lang === 'en' ? 'en-US' : 'pt-BR';

function fill(text: string, vars?: Record<string, string | number>): string {
  if (!vars) return text;
  let out = text;
  for (const key of Object.keys(vars)) out = out.split(`{${key}}`).join(String(vars[key]));
  return out;
}

/** Traduz um texto escrito em português; `{nome}` é trocado pelos valores de `vars`. */
export function t(text: string, vars?: Record<string, string | number>): string {
  return fill(lang === 'en' ? (EN[text] ?? text) : text, vars);
}

/** Igual a `t`, para palavras que mudam de tradução conforme o contexto (ex.: `tc('bioma', 'Nave')`). */
export function tc(context: string, text: string): string {
  return lang === 'en' ? (EN[`${context}|${text}`] ?? EN[text] ?? text) : text;
}

/** Salva o idioma e recarrega a página para tudo nascer já traduzido. */
export function setLang(next: Lang): void {
  if (next === lang) return;
  try {
    localStorage.setItem(CONFIG.storage.lang, next);
  } catch {
    return;
  }
  location.reload();
}

const ATTRS = ['title', 'aria-label', 'placeholder'] as const;

/** Traduz o HTML estático: cada trecho de texto e os atributos visíveis. Chamar uma vez, antes de montar a tela. */
export function translateDom(root: ParentNode = document.body): void {
  document.documentElement.lang = lang === 'en' ? 'en' : 'pt-BR';
  if (lang === 'pt') return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const raw = node.nodeValue ?? '';
    const key = raw.trim();
    const translated = key ? EN[key] : undefined;
    if (translated !== undefined) node.nodeValue = raw.replace(key, translated);
  }
  for (const el of root.querySelectorAll<HTMLElement>('[title], [aria-label], [placeholder]')) {
    for (const attr of ATTRS) {
      const value = el.getAttribute(attr);
      const translated = value ? EN[value] : undefined;
      if (translated !== undefined) el.setAttribute(attr, translated);
    }
  }
}
