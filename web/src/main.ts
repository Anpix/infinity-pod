import { CONFIG } from './config';
import { SoundEngine } from './audio';
import { Game, type FlashKind, type GameResult, type GameState, type HudData, type PopupKind } from './game';
import {
  AuthRequiredError,
  LoginError,
  ScoreRejectedError,
  leaderboard,
  sanitizeName,
  type NewScore,
  type ScoreEntry,
  type Session,
} from './leaderboard';
import { POD_VARIANTS } from './pods';
import { BIOMES, BIOME_IDS } from './biomes';
import { lang, locale, setLang, t, tc, translateDom, type Lang } from './i18n';
import {
  ACTION_LABELS,
  PAD_ACTIONS,
  PAD_LAYOUTS,
  PAD_LAYOUT_LABELS,
  controls,
  type KeyAction,
  type PadAction,
  type PadLayoutChoice,
} from './controls';

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Elemento #${id} não encontrado`);
  return node as T;
}

// o HTML nasce em português: traduz antes de qualquer coisa ler ou montar a tela
translateDom();
// só agora a tela aparece (o index.html esconde o #app até aqui): nada de HTML cru ou no idioma errado
document.documentElement.classList.add('ready');

const fmt = new Intl.NumberFormat(locale);
const isTouch = window.matchMedia('(pointer: coarse)').matches;
let padConnected = false;
/** Aba do menu a reabrir depois do recarregamento da troca de idioma. */
const REOPEN_TAB_KEY = 'infinitypod.reopenTab';
const readyHint = (): string => {
  if (padConnected) return t('Pronto · {key}', { key: controls.padLabels('overdrive')[0] ?? '—' });
  return isTouch ? t('Pronto · Toque') : t('Pronto · {key}', { key: controls.keyLabels('overdrive')[0] ?? '—' });
};

const app = el('app');
const canvas = el<HTMLCanvasElement>('game');
const hud = el('hud');
const menu = el('menu');
const pauseScreen = el('pause');
const overScreen = el('gameover');
const flash = el('fx-flash');
const popups = el('popups');

const hudScore = el('hud-score');
const hudMult = el('hud-mult');
const hudCombo = el('hud-combo-bar');
const hudKmh = el('hud-kmh');
const hudOverdrive = el<HTMLButtonElement>('hud-overdrive');
const hudOdBtn = el<HTMLButtonElement>('hud-od-btn');
const hudOdBar = el('hud-od-bar');
const hudOdHint = el('hud-od-hint');
const hudShield = el('hud-shield');

const pilotInput = el<HTMLInputElement>('pilot');
const startForm = el<HTMLFormElement>('start-form');
const btnPause = el<HTMLButtonElement>('btn-pause');
const btnMute = el<HTMLButtonElement>('btn-mute');
const btnResume = el<HTMLButtonElement>('btn-resume');
const btnQuit = el<HTMLButtonElement>('btn-quit');
const btnAgain = el<HTMLButtonElement>('btn-again');
const btnMenu = el<HTMLButtonElement>('btn-menu');
const sessionBar = el('session-bar');
const btnLogout = el<HTMLButtonElement>('btn-logout');
const menuLogin = el('menu-login');
const menuAuthForm = el<HTMLFormElement>('menu-auth');
const menuPass = el<HTMLInputElement>('menu-pass');
const menuAuthError = el('menu-auth-error');
const btnMenuLogin = el<HTMLButtonElement>('btn-menu-login');
const authForm = el<HTMLFormElement>('over-auth');
const authName = el<HTMLInputElement>('auth-name');
const authPass = el<HTMLInputElement>('auth-pass');
const authError = el('auth-error');
const btnAuth = el<HTMLButtonElement>('btn-auth');

const menuBoard = el('menu-board');
const overBoard = el('over-board');
const overBoardTitle = el('over-board-title');
const overBoardToggle = el<HTMLButtonElement>('over-board-toggle');
const overRecord = el('over-record');
const overScore = el('over-score');
const overSpeed = el('over-speed');
const overNear = el('over-near');
const overRings = el('over-rings');
const overTime = el('over-time');
const overHops = el('over-hops');
const padChip = el('pad-chip');
const shipName = el('ship-name');
const shipDesc = el('ship-desc');
const shipDots = el('ship-dots');
const menuCard = menu.querySelector<HTMLElement>('.menu-card')!;
const shipPrev = el<HTMLButtonElement>('ship-prev');
const shipNext = el<HTMLButtonElement>('ship-next');
const biomeName = el('biome-name');
const biomeDots = el('biome-dots');
const biomePrev = el<HTMLButtonElement>('biome-prev');
const biomeNext = el<HTMLButtonElement>('biome-next');
const bindsGrid = el('binds');
const bindsReset = el<HTMLButtonElement>('binds-reset');
const padLayout = el<HTMLSelectElement>('pad-layout');
const howTo = el('howto');
const toast = el('toast');

// ---------------------------------------------------------------------------
// Áudio (só inicializa de verdade após a primeira interação)
// ---------------------------------------------------------------------------

const audio = new SoundEngine(leaderboard.getMuted());
audio.setEngineVolume(leaderboard.getVolume('ship') / 100);
audio.setMusicVolume(leaderboard.getVolume('music') / 100);

function syncMuteButton(): void {
  btnMute.classList.toggle('muted', audio.isMuted);
  btnMute.setAttribute('aria-label', t(audio.isMuted ? 'Ativar som' : 'Silenciar'));
}

function toggleMute(): void {
  audio.init();
  const muted = audio.toggleMute();
  leaderboard.setMuted(muted);
  syncMuteButton();
}

// O navegador só deixa o áudio tocar depois de um gesto do jogador. Tentamos já na carga (toca na hora quando
// o site já tem permissão, ex.: depois de recarregar) e, se o contexto nascer suspenso, o primeiro gesto destrava.
// No toque quem vale como gesto é o FIM dele (pointerup/touchend/click), não o pointerdown: sem esses eventos a
// música do menu só começava no segundo toque.
const unlockAudio = (): void => audio.init();
for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const) {
  window.addEventListener(type, unlockAudio, { passive: true });
}
audio.init();

// ---------------------------------------------------------------------------
// Ranking
// ---------------------------------------------------------------------------

function boardRow(entry: ScoreEntry, position: number, highlight: boolean): HTMLLIElement {
  const li = document.createElement('li');
  if (highlight) li.classList.add('me');
  const cell = (cls: string, text: string): void => {
    const span = document.createElement('span');
    span.className = cls;
    span.textContent = text;
    li.appendChild(span);
  };
  cell('pos', t('{n}º', { n: position }));
  cell('name', entry.name);
  cell('spd', `${fmt.format(entry.maxSpeed)} km/h`);
  cell('pts', fmt.format(entry.score));
  return li;
}

function renderBoardMessage(target: HTMLElement, text: string): void {
  const li = document.createElement('li');
  li.className = 'empty';
  li.textContent = text;
  target.replaceChildren(li);
}

function renderBoard(target: HTMLElement, entries: ScoreEntry[], limit: number, highlightId?: string): void {
  target.replaceChildren();
  if (entries.length === 0) {
    renderBoardMessage(target, t('Nenhuma corrida registrada ainda.'));
    return;
  }
  entries.slice(0, limit).forEach((entry, i) => target.appendChild(boardRow(entry, i + 1, entry.id === highlightId)));
  // jogador fora do Top: mostra a posição real logo abaixo
  if (highlightId) {
    const index = entries.findIndex((e) => e.id === highlightId);
    if (index >= limit) target.appendChild(boardRow(entries[index], index + 1, true));
  }
}

// ranking do game over: recolhido mostra só o pódio e o jogador; o botão abre o Top completo
let overEntries: ScoreEntry[] = [];
let overEntryId: string | undefined;
let overExpanded = false;

function renderOverBoard(): void {
  const { top, overPreview } = CONFIG.leaderboard;
  const limit = overExpanded ? top : overPreview;
  renderBoard(overBoard, overEntries, limit, overEntryId);
  overBoardTitle.textContent = `Top ${limit}`;
  overBoardToggle.textContent = overExpanded ? t('Mostrar menos') : t('Ver top {n}', { n: top });
  overBoardToggle.setAttribute('aria-expanded', String(overExpanded));
  overBoardToggle.classList.toggle('hidden', overEntries.length <= overPreview);
}

/** Busca o ranking do game over e mostra recolhido; `highlightId` é a pontuação recém-salva do jogador. */
async function loadOverBoard(highlightId?: string): Promise<void> {
  overEntryId = highlightId;
  overExpanded = false;
  try {
    overEntries = await leaderboard.top(CONFIG.leaderboard.keep);
    renderOverBoard();
  } catch (err) {
    console.warn('[leaderboard]', err);
    overEntries = [];
    overBoardToggle.classList.add('hidden');
    renderBoardMessage(overBoard, t('Ranking online indisponível no momento.'));
  }
}

async function loadBoard(target: HTMLElement, fetchLimit: number, showLimit: number, highlightId?: string): Promise<void> {
  try {
    renderBoard(target, await leaderboard.top(fetchLimit), showLimit, highlightId);
  } catch (err) {
    console.warn('[leaderboard]', err);
    renderBoardMessage(target, t('Ranking online indisponível no momento.'));
  }
}

async function refreshMenuBoard(): Promise<void> {
  await loadBoard(menuBoard, CONFIG.leaderboard.menuPreview, CONFIG.leaderboard.menuPreview);
}

function submitFailureMessage(err: unknown): string {
  return err instanceof ScoreRejectedError
    ? t('Pontuação recusada pelo servidor.')
    : t('Ranking online indisponível: a pontuação não foi salva.');
}

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------

const hudCache = {
  score: -1,
  multiplier: -1,
  combo: -1,
  kmh: -1,
  overdrive: -1,
  odState: '',
  shield: false,
};

function resetHudCache(): void {
  hudCache.score = -1;
  hudCache.multiplier = -1;
  hudCache.combo = -1;
  hudCache.kmh = -1;
  hudCache.overdrive = -1;
  hudCache.odState = '';
  hudCache.shield = false;
  hudShield.classList.remove('on');
  app.classList.remove('overdrive', 'shielded');
}

function updateHud(h: HudData): void {
  if (h.score !== hudCache.score) {
    hudCache.score = h.score;
    hudScore.textContent = fmt.format(h.score);
  }
  if (h.multiplier !== hudCache.multiplier) {
    const grew = h.multiplier > hudCache.multiplier && hudCache.multiplier > 0;
    hudCache.multiplier = h.multiplier;
    hudMult.textContent = `x${h.multiplier}`;
    hudMult.classList.toggle('hot', h.multiplier >= 4);
    if (grew) {
      hudMult.classList.remove('bump');
      void hudMult.offsetWidth;
      hudMult.classList.add('bump');
    }
  }
  const combo = Math.round(h.comboFrac * 100);
  if (combo !== hudCache.combo) {
    hudCache.combo = combo;
    hudCombo.style.transform = `scaleX(${combo / 100})`;
  }
  if (h.kmh !== hudCache.kmh) {
    hudCache.kmh = h.kmh;
    hudKmh.textContent = String(h.kmh);
  }
  const od = Math.round(h.overdrive * 200);
  if (od !== hudCache.overdrive) {
    hudCache.overdrive = od;
    hudOdBar.style.transform = `scaleX(${od / 200})`;
    hudOdBtn.style.setProperty('--od', String(od / 200));
  }
  const odState = h.overdriveActive ? 'active' : h.overdriveReady ? 'ready' : 'charging';
  if (odState !== hudCache.odState) {
    hudCache.odState = odState;
    hudOverdrive.classList.toggle('active', odState === 'active');
    hudOverdrive.classList.toggle('ready', odState === 'ready');
    hudOdBtn.classList.toggle('active', odState === 'active');
    hudOdBtn.classList.toggle('ready', odState === 'ready');
    hudOdHint.textContent =
      odState === 'active' ? t('Ativo · 2x pontos') : odState === 'ready' ? readyHint() : t('Carregando');
    app.classList.toggle('overdrive', odState === 'active');
  }
  if (h.shield !== hudCache.shield) {
    hudCache.shield = h.shield;
    hudShield.classList.toggle('on', h.shield);
    app.classList.toggle('shielded', h.shield);
  }
}

function showPopup(text: string, kind: PopupKind, side: number): void {
  const node = document.createElement('div');
  node.className = `popup ${kind}`;
  if (kind === 'near' && side !== 0) node.classList.add(side < 0 ? 'left' : 'right');
  if (kind === 'ring') node.style.left = `${46 + Math.random() * 8}%`;
  node.textContent = text;
  popups.appendChild(node);
  node.addEventListener('animationend', () => node.remove(), { once: true });
  while (popups.childElementCount > 8) popups.firstElementChild?.remove();
}

let toastTimer = 0;
function showToast(text: string): void {
  toast.textContent = text;
  toast.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove('show'), 2600);
}

/** Tabela "ação · teclado · controle" da aba Como jogar, sempre com os controles atuais. */
function renderHowTo(): void {
  const row = (name: string, keys: string[], pad: string, head = false): void => {
    const li = document.createElement('li');
    if (head) li.className = 'howto-head';
    const nameCell = document.createElement('span');
    nameCell.textContent = name;
    const keyCell = document.createElement('span');
    keyCell.className = 'keys';
    for (const k of keys) {
      const node = document.createElement(head ? 'span' : 'kbd');
      node.textContent = k;
      keyCell.appendChild(node);
    }
    const padCell = document.createElement('span');
    padCell.className = 'keys pad';
    padCell.textContent = pad;
    li.append(nameCell, keyCell, padCell);
    howTo.appendChild(li);
  };
  const keys = (action: KeyAction): string[] => controls.keyLabels(action).slice(0, 3);
  const pad = (action: PadAction, max = 2): string => controls.padLabels(action).slice(0, max).join(' ') || '—';
  const left = controls.keyLabels('left');
  const right = controls.keyLabels('right');
  const lanes: string[] = [];
  for (let i = 0; i < Math.max(left.length, right.length) && lanes.length < 4; i++) {
    if (left[i]) lanes.push(left[i]);
    if (right[i]) lanes.push(right[i]);
  }

  howTo.replaceChildren();
  row(t('Ação'), [t('Teclado')], PAD_LAYOUT_LABELS[controls.layout].replace(/ \(.*\)/, ''), true);
  row(t('Trocar de faixa'), lanes, `← → ${pad('left', 1)} ${pad('right', 1)}`);
  row(t(ACTION_LABELS.jump), keys('jump'), pad('jump'));
  row(t(ACTION_LABELS.dive), keys('dive'), `↓ ${pad('dive')}`);
  row(t(ACTION_LABELS.overdrive), keys('overdrive'), pad('overdrive'));
  row(t(ACTION_LABELS.pause), [...keys('pause').slice(0, 2), 'Esc'], pad('pause'));
  row(t(ACTION_LABELS.back), ['Esc'], pad('back'));
}

/** Troca as dicas de tecla dos botões conforme o dispositivo em uso e os controles configurados. */
function syncInputHints(): void {
  app.classList.toggle('pad', padConnected);
  padChip.classList.toggle('hidden', !padConnected);
  const padLabel = (node: HTMLElement): string => controls.padLabels(node.dataset.padAction as PadAction)[0] ?? '—';
  document.querySelectorAll<HTMLElement>('[data-key]').forEach((node) => {
    const keyAction = node.dataset.keyAction as KeyAction | undefined;
    const key = (keyAction && controls.keyLabels(keyAction)[0]) || t(node.dataset.key ?? '');
    node.textContent = padConnected && node.dataset.padAction ? padLabel(node) : key;
  });
  document.querySelectorAll<HTMLElement>('.pad-only[data-pad-action]').forEach((node) => {
    node.textContent = padLabel(node);
  });
  btnPause.title = t('Pausar ({key})', { key: controls.keyLabels('pause')[0] ?? 'Esc' });
  hudCache.odState = '';
  renderHowTo();
}

function onGamepad(connected: boolean, name: string): void {
  padConnected = connected;
  syncInputHints();
  const short = name.replace(/\s*\(.*\)\s*/g, '').trim() || t('Controle');
  showToast(connected ? t('Controle conectado: {name}', { name: short }) : t('Controle desconectado'));
}

function showFlash(kind: FlashKind): void {
  flash.className = '';
  void flash.offsetWidth;
  flash.className = kind;
}

// ---------------------------------------------------------------------------
// Fluxo de telas
// ---------------------------------------------------------------------------

function onStateChange(state: GameState, previous: GameState): void {
  menu.classList.toggle('hidden', state !== 'MENU');
  pauseScreen.classList.toggle('hidden', state !== 'PAUSED');
  overScreen.classList.toggle('hidden', state !== 'GAMEOVER');
  hud.classList.toggle('hidden', state !== 'PLAYING' && state !== 'PAUSED');
  btnPause.classList.toggle('hidden', state !== 'PLAYING');

  if (state === 'PLAYING' && previous !== 'PAUSED') {
    leaderboard.beginRun();
    resetHudCache();
    popups.replaceChildren();
    canvas.focus({ preventScroll: true });
  }
  if (state === 'GAMEOVER' || state === 'MENU') {
    app.classList.remove('overdrive', 'shielded');
  }
  if (state === 'MENU') {
    void refreshMenuBoard();
    if (profilePending) applyProfile();
  }
  if (state === 'PAUSED') btnResume.focus({ preventScroll: true });
  if (state !== 'GAMEOVER') hideAuthForm();
}

// ---------------------------------------------------------------------------
// Sessão do piloto (nick + senha)
// ---------------------------------------------------------------------------

let pendingScore: NewScore | null = null;
let authBusy = false;

// Perfil do piloto (nave e cenário salvos na API): `boot()` define como aplicar na tela.
let applyProfile: () => void = () => undefined;
/** Perfil chegou fora do menu (login no fim de corrida): aplica quando voltar para o menu. */
let profilePending = false;

/** Com sessão, traz da API a nave, o cenário e o recorde do piloto e mostra no menu. */
async function syncProfile(): Promise<void> {
  if (await leaderboard.loadProfile()) applyProfile();
}

function syncSessionUi(): void {
  const session = leaderboard.getSession();
  if (session) pilotInput.value = session.name;
  pilotInput.readOnly = !!session;
  sessionBar.classList.toggle('hidden', !session);
  menuLogin.classList.toggle('hidden', !!session);
  if (session) {
    menuPass.value = '';
    menuAuthError.textContent = '';
  }
}

function hideAuthForm(): void {
  pendingScore = null;
  authForm.classList.add('hidden');
}

function askLogin(score: NewScore): void {
  pendingScore = score;
  authName.value = pilotInput.value.trim() ? sanitizeName(pilotInput.value) : '';
  authPass.value = '';
  authError.textContent = '';
  authForm.classList.remove('hidden');
}

function loginMessage(err: unknown): string {
  if (!(err instanceof LoginError)) return t('Não foi possível entrar agora. Tente de novo.');
  switch (err.reason) {
    case 'invalid':
      return t('Use um nick de {minName} a {maxName} caracteres e uma senha de {min} a {max}.', {
        minName: CONFIG.leaderboard.minNameLength,
        maxName: CONFIG.leaderboard.maxNameLength,
        min: CONFIG.leaderboard.minPasswordLength,
        max: CONFIG.leaderboard.maxPasswordLength,
      });
    case 'wrong-password':
      return t('Senha incorreta para este nick. Se o nick não for seu, escolha outro.');
    case 'rate-limited':
      return t('Muitas tentativas. Espere um minuto e tente de novo.');
    case 'offline':
      return t('Ranking online indisponível. Tente de novo em instantes.');
  }
}

async function tryLogin(name: string, password: string, errorEl: HTMLElement, button: HTMLButtonElement): Promise<Session | null> {
  const { minNameLength, maxNameLength, minPasswordLength, maxPasswordLength } = CONFIG.leaderboard;
  const nick = name.replace(/\s+/g, ' ').trim();
  if (
    nick.length < minNameLength ||
    nick.length > maxNameLength ||
    password.length < minPasswordLength ||
    password.length > maxPasswordLength
  ) {
    errorEl.textContent = loginMessage(new LoginError('invalid'));
    return null;
  }
  if (authBusy) return null;
  authBusy = true;
  button.disabled = true;
  errorEl.textContent = '';
  try {
    const { session, created } = await leaderboard.login(name, password);
    syncSessionUi();
    void syncProfile();
    showToast(t(created ? 'Piloto {name} registrado' : 'Bem-vindo de volta, {name}', { name: session.name }));
    return session;
  } catch (err) {
    errorEl.textContent = loginMessage(err);
    return null;
  } finally {
    authBusy = false;
    button.disabled = false;
  }
}

async function onMenuLogin(): Promise<void> {
  if (await tryLogin(pilotInput.value, menuPass.value, menuAuthError, btnMenuLogin)) menuPass.blur();
}

async function submitAndShow(score: NewScore): Promise<void> {
  const entry = await leaderboard.submit(score);
  await loadOverBoard(entry.id);
}

async function onAuthSubmit(): Promise<void> {
  const score = pendingScore;
  if (!score) return;
  const session = await tryLogin(authName.value, authPass.value, authError, btnAuth);
  if (!session) return;
  if (pendingScore === score) hideAuthForm();
  authPass.value = '';
  try {
    await submitAndShow({ ...score, name: session.name });
  } catch (err) {
    if (err instanceof AuthRequiredError) {
      syncSessionUi();
      askLogin(score);
      authError.textContent = t('Não foi possível salvar a pontuação. Entre de novo.');
      return;
    }
    showToast(submitFailureMessage(err));
    await loadOverBoard();
  }
}

async function onGameOver(result: GameResult): Promise<void> {
  overScore.textContent = fmt.format(result.score);
  overSpeed.textContent = fmt.format(result.maxKmh);
  overNear.textContent = fmt.format(result.nearMisses);
  overRings.textContent = fmt.format(result.rings);
  overHops.textContent = fmt.format(result.hops);
  overTime.textContent = `${Math.round(result.seconds)}s`;

  const isRecord = result.score > 0 && leaderboard.commitBest(result.score);
  overRecord.classList.toggle('hidden', !isRecord);

  hideAuthForm();
  const runId = await leaderboard.takeRun();
  const score: NewScore = { name: pilotInput.value, score: result.score, maxSpeed: result.maxKmh, runId };
  if (leaderboard.getSession()) {
    try {
      await submitAndShow(score);
      return;
    } catch (err) {
      if (err instanceof AuthRequiredError) {
        syncSessionUi();
      } else {
        showToast(submitFailureMessage(err));
        await loadOverBoard();
        return;
      }
    }
  }
  if (result.score > 0) {
    if (runId) askLogin(score);
    else showToast(submitFailureMessage(null));
  }
  await loadOverBoard();
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

function boot(): void {
  let game: Game;
  let startRun: () => void = () => undefined;
  let cycleShip: (dir: number) => void = () => undefined;
  let cycleBiome: (dir: number) => void = () => undefined;
  let cycleTab: (dir: number) => void = () => undefined;
  try {
    game = new Game(canvas, audio, {
      onStateChange,
      onHud: updateHud,
      onPopup: showPopup,
      onFlash: showFlash,
      onGameOver: (result) => void onGameOver(result),
      onMenuStart: () => startRun(),
      onMenuShip: (dir) => cycleShip(dir),
      onMenuBiome: (dir) => cycleBiome(dir),
      onMenuTab: (dir) => cycleTab(dir),
      onGamepad,
    });
  } catch (err) {
    menu.classList.add('hidden');
    el('fatal').classList.remove('hidden');
    el('fatal-msg').textContent =
      err instanceof Error
        ? t('Não foi possível iniciar o renderizador 3D: {msg}', { msg: err.message })
        : t('Erro desconhecido.');
    console.error(err);
    return;
  }

  // --- escolha de nave (só visual) ---
  let shipIndex = Math.max(0, POD_VARIANTS.findIndex((v) => v.id === leaderboard.getShip()));
  const dots = POD_VARIANTS.map((v, i) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'ship-dot';
    dot.title = t(v.name);
    dot.setAttribute('aria-label', t('Nave {name}', { name: t(v.name) }));
    dot.addEventListener('click', () => cycleShip(i - shipIndex));
    shipDots.appendChild(dot);
    return dot;
  });
  const showShip = (): void => {
    const v = POD_VARIANTS[shipIndex];
    game.setShip(v);
    audio.setEngineVoice(v.voice);
    shipName.textContent = t(v.name);
    shipDesc.textContent = t(v.description);
    dots.forEach((d, i) => d.classList.toggle('on', i === shipIndex));
  };
  cycleShip = (dir: number): void => {
    if (game.currentState !== 'MENU' || dir === 0) return;
    shipIndex = (shipIndex + dir + POD_VARIANTS.length) % POD_VARIANTS.length;
    leaderboard.setShip(POD_VARIANTS[shipIndex].id);
    audio.uiClick();
    showShip();
  };
  showShip();
  shipPrev.addEventListener('click', () => cycleShip(-1));
  shipNext.addEventListener('click', () => cycleShip(1));

  // --- cenário inicial: o menu já mostra o bioma escolhido ao fundo ---
  let biomeIndex = Math.max(0, BIOME_IDS.findIndex((id) => id === leaderboard.getBiome()));
  const biomeDotList = BIOME_IDS.map((id, i) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'ship-dot';
    dot.title = tc('bioma', BIOMES[id].label);
    dot.setAttribute('aria-label', t('Cenário {name}', { name: tc('bioma', BIOMES[id].label) }));
    dot.addEventListener('click', () => cycleBiome(i - biomeIndex));
    biomeDots.appendChild(dot);
    return dot;
  });
  const showBiome = (): void => {
    const id = BIOME_IDS[biomeIndex];
    game.setStartBiome(id);
    biomeName.textContent = tc('bioma', BIOMES[id].label);
    biomeDotList.forEach((d, i) => d.classList.toggle('on', i === biomeIndex));
  };
  cycleBiome = (dir: number): void => {
    if (game.currentState !== 'MENU' || dir === 0) return;
    biomeIndex = (biomeIndex + dir + BIOME_IDS.length) % BIOME_IDS.length;
    leaderboard.setBiome(BIOME_IDS[biomeIndex]);
    audio.uiClick();
    showBiome();
  };
  showBiome();
  biomePrev.addEventListener('click', () => cycleBiome(-1));
  biomeNext.addEventListener('click', () => cycleBiome(1));

  // perfil do piloto: a nave e o cenário salvos na API valem sobre os deste aparelho
  applyProfile = (): void => {
    if (game.currentState !== 'MENU') {
      profilePending = true;
      return;
    }
    profilePending = false;
    // idioma do perfil diferente do que está na tela: recarrega já nele (só no menu, para não cortar uma corrida)
    const saved = leaderboard.getLang();
    if ((saved === 'pt' || saved === 'en') && saved !== lang) {
      location.reload();
      return;
    }
    const ship = POD_VARIANTS.findIndex((v) => v.id === leaderboard.getShip());
    const biome = BIOME_IDS.findIndex((id) => id === leaderboard.getBiome());
    if (ship >= 0 && ship !== shipIndex) {
      shipIndex = ship;
      showShip();
    }
    if (biome >= 0 && biome !== biomeIndex) {
      biomeIndex = biome;
      showBiome();
    }
  };

  // --- controles remapeáveis (aba Configurações) ---
  type Device = 'key' | 'pad';
  interface BindCell {
    button: HTMLButtonElement;
    device: Device;
    action: PadAction;
  }
  const bindCells: BindCell[] = [];
  let listening: { cell: BindCell; stop: () => void } | null = null;

  const refreshBinds = (): void => {
    for (const cell of bindCells) {
      if (listening?.cell === cell) continue;
      const labels =
        cell.device === 'key' ? controls.keyLabels(cell.action as KeyAction) : controls.padLabels(cell.action);
      cell.button.classList.remove('listening');
      cell.button.textContent = labels.join(' · ') || '—';
    }
    const auto = padLayout.querySelector<HTMLOptionElement>('option[value="auto"]');
    if (auto) {
      const detected = PAD_LAYOUT_LABELS[controls.layout].replace(/ \(.*\)/, '');
      auto.textContent =
        controls.layoutChoice === 'auto' ? t('Automático ({name})', { name: detected }) : t('Automático');
    }
    padLayout.value = controls.layoutChoice;
  };

  const cancelRebind = (): void => {
    if (!listening) return;
    listening.stop();
    listening = null;
    game.setInputLocked(false);
    refreshBinds();
  };

  const startRebind = (cell: BindCell): void => {
    const again = listening?.cell === cell;
    cancelRebind();
    if (again) return;
    cell.button.classList.add('listening');
    cell.button.textContent = t(cell.device === 'key' ? 'Aperte a tecla…' : 'Aperte o botão…');
    game.setInputLocked(true);

    const onKey = (e: KeyboardEvent): void => {
      // a tecla vai para o remapeamento: não pode virar ação no jogo nem no menu
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.code === 'Escape') {
        cancelRebind();
      } else if (cell.device === 'key') {
        if (controls.bindKey(cell.action as KeyAction, e.code)) cancelRebind();
        else showToast(t('Tecla reservada: escolha outra'));
      }
    };
    const onOutside = (e: PointerEvent): void => {
      if (e.target !== cell.button) cancelRebind();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onOutside, true);
    if (cell.device === 'pad') {
      game.captureGamepadButton((button) => {
        controls.bindPad(cell.action, button);
        cancelRebind();
      });
    }
    listening = {
      cell,
      stop: () => {
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('pointerdown', onOutside, true);
        game.captureGamepadButton(null);
      },
    };
  };

  const text = (cls: string, content: string): HTMLSpanElement => {
    const span = document.createElement('span');
    span.className = cls;
    span.textContent = content;
    return span;
  };
  bindsGrid.append(text('bind-head', t('Ação')), text('bind-head', t('Teclado')), text('bind-head', t('Controle')));
  for (const action of PAD_ACTIONS) {
    bindsGrid.appendChild(text('bind-name', t(ACTION_LABELS[action])));
    for (const device of ['key', 'pad'] as const) {
      if (device === 'key' && action === 'back') {
        bindsGrid.appendChild(text('bind-fixed', 'Esc'));
        continue;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `bind-btn ${device}`;
      button.setAttribute(
        'aria-label',
        t(device === 'key' ? '{action}: trocar a tecla' : '{action}: trocar o botão do controle', {
          action: t(ACTION_LABELS[action]),
        }),
      );
      const cell: BindCell = { button, device, action };
      button.addEventListener('click', () => startRebind(cell));
      bindsGrid.appendChild(button);
      bindCells.push(cell);
    }
  }
  for (const choice of ['auto', ...PAD_LAYOUTS] as const) {
    const option = document.createElement('option');
    option.value = choice;
    option.textContent = t(PAD_LAYOUT_LABELS[choice]);
    padLayout.appendChild(option);
  }
  // --- volumes (aba Configurações): motor da nave e música, cada um no seu controle ---
  for (const kind of ['ship', 'music'] as const) {
    const slider = el<HTMLInputElement>(`vol-${kind}`);
    const label = el(`vol-${kind}-value`);
    const apply = (value: number): void => {
      label.textContent = `${value}%`;
      if (kind === 'ship') audio.setEngineVolume(value / 100);
      else audio.setMusicVolume(value / 100);
    };
    slider.value = String(leaderboard.getVolume(kind));
    apply(Number(slider.value));
    slider.addEventListener('input', () => {
      const value = Number(slider.value);
      audio.init();
      apply(value);
      leaderboard.setVolume(kind, value);
    });
  }

  padLayout.addEventListener('change', () => {
    cancelRebind();
    controls.setLayoutChoice(padLayout.value as PadLayoutChoice);
  });
  bindsReset.addEventListener('click', () => {
    cancelRebind();
    controls.reset();
    audio.uiClick();
    showToast(t('Controles restaurados'));
  });
  controls.onChange(() => {
    refreshBinds();
    syncInputHints();
  });
  refreshBinds();
  syncInputHints();

  // --- idioma: trocar salva a escolha e recarrega; a aba Configurações reabre sozinha ---
  for (const button of menu.querySelectorAll<HTMLButtonElement>('.lang-btn')) {
    button.classList.toggle('on', button.dataset.lang === lang);
    button.addEventListener('click', () => {
      if (button.dataset.lang === lang) return;
      try {
        sessionStorage.setItem(REOPEN_TAB_KEY, 'settings');
      } catch {
        /* sem sessionStorage: só volta para a primeira aba */
      }
      // setLang salva e recarrega; a gravação pendente do perfil sai no fechamento da página, já com o idioma novo
      leaderboard.markProfileDirty();
      setLang(button.dataset.lang as Lang);
    });
  }

  // --- abas do menu ---
  const tabs = [...menu.querySelectorAll<HTMLButtonElement>('.tab')];
  const panels = [...menu.querySelectorAll<HTMLElement>('.tab-panel')];
  let tabIndex = 0;
  const selectTab = (index: number): void => {
    cancelRebind();
    tabIndex = (index + tabs.length) % tabs.length;
    tabs.forEach((tab, i) => {
      tab.classList.toggle('on', i === tabIndex);
      tab.setAttribute('aria-selected', String(i === tabIndex));
    });
    for (const panel of panels) panel.classList.toggle('hidden', panel.dataset.panel !== tabs[tabIndex].dataset.tab);
    menu.scrollTop = 0;
  };
  tabs.forEach((tab, i) =>
    tab.addEventListener('click', () => {
      audio.uiClick();
      selectTab(i);
    }),
  );
  // voltou de uma troca de idioma: reabre a aba em que o jogador estava
  try {
    const reopen = sessionStorage.getItem(REOPEN_TAB_KEY);
    sessionStorage.removeItem(REOPEN_TAB_KEY);
    const index = tabs.findIndex((tab) => tab.dataset.tab === reopen);
    if (index > 0) selectTab(index);
  } catch {
    /* sem sessionStorage */
  }
  cycleTab = (dir: number): void => {
    if (game.currentState !== 'MENU' || dir === 0) return;
    audio.uiClick();
    selectTab(tabIndex + dir);
  };

  // enquadra a nave do menu na maior área livre da tela (ao lado do card ou acima dele)
  const frameMenu = (): void => {
    const r = menuCard.getBoundingClientRect();
    if (r.width === 0) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const areas = [
      { w: w - r.right, h, cx: (r.right + w) / 2, cy: h / 2 },
      { w, h: r.top, cx: w / 2, cy: r.top / 2 },
    ].filter((a) => a.w >= 240 && a.h >= 170);
    const best = areas.sort((a, b) => b.w * b.h - a.w * a.h)[0];
    game.setMenuFocus(best ? (best.cx / w) * 2 - 1 : 0, best ? 1 - (best.cy / h) * 2 : 0);
  };
  new ResizeObserver(frameMenu).observe(menuCard);
  window.addEventListener('resize', frameMenu);
  menu.addEventListener('scroll', frameMenu, { passive: true });
  frameMenu();

  pilotInput.value = leaderboard.getPilot();
  syncSessionUi();
  void leaderboard.verifySession().then(() => {
    syncSessionUi();
    void syncProfile();
  });
  syncMuteButton();
  void refreshMenuBoard();

  btnLogout.addEventListener('click', () => {
    void leaderboard.logout();
    syncSessionUi();
    pilotInput.focus();
  });
  authForm.addEventListener('submit', (e) => {
    e.preventDefault();
    void onAuthSubmit();
  });
  menuAuthForm.addEventListener('submit', (e) => {
    e.preventDefault();
    void onMenuLogin();
  });

  startRun = (): void => {
    cancelRebind();
    const name = sanitizeName(pilotInput.value);
    pilotInput.value = name;
    leaderboard.setPilot(name);
    pilotInput.blur();
    audio.init();
    audio.uiClick();
    game.start();
  };

  startForm.addEventListener('submit', (e) => {
    e.preventDefault();
    startRun();
  });

  btnAgain.addEventListener('click', () => {
    audio.init();
    game.start();
  });
  btnMenu.addEventListener('click', () => {
    audio.uiClick();
    game.toMenu();
  });
  btnPause.addEventListener('click', () => game.pause());
  btnResume.addEventListener('click', () => game.resume());
  btnQuit.addEventListener('click', () => game.toMenu());
  btnMute.addEventListener('click', () => {
    toggleMute();
    btnMute.blur();
  });
  for (const trigger of [hudOverdrive, hudOdBtn]) {
    trigger.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      game.tryOverdrive();
    });
  }
  overBoardToggle.addEventListener('click', () => {
    overExpanded = !overExpanded;
    audio.uiClick();
    renderOverBoard();
  });

  window.addEventListener('keydown', (e) => {
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName ?? '';
    const typing = tag === 'INPUT' || tag === 'SELECT';
    if (e.code === 'KeyM' && !typing && !e.repeat) {
      toggleMute();
      return;
    }
    // ← → no menu trocam a nave (exceto digitando o nick)
    if ((e.code === 'ArrowLeft' || e.code === 'ArrowRight') && !typing && game.currentState === 'MENU') {
      e.preventDefault();
      cycleShip(e.code === 'ArrowLeft' ? -1 : 1);
      return;
    }
    // ↑ ↓ no menu trocam o cenário inicial
    if ((e.code === 'ArrowUp' || e.code === 'ArrowDown') && !typing && game.currentState === 'MENU') {
      e.preventDefault();
      cycleBiome(e.code === 'ArrowUp' ? -1 : 1);
      return;
    }
    // Enter no menu inicia a corrida mesmo sem foco no formulário (num botão, Enter aperta o botão)
    if (e.code === 'Enter' && game.currentState === 'MENU' && !startForm.contains(target) && tag !== 'BUTTON' && !typing) {
      e.preventDefault();
      startRun();
    }
  });

  // evita menu de contexto/arrasto atrapalhando o swipe
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.tabIndex = -1;

  if (import.meta.env.DEV) {
    (window as unknown as { __game: Game }).__game = game;
  }

  game.run();
}

boot();
