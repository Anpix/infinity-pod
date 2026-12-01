import './style.css';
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

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Elemento #${id} não encontrado`);
  return node as T;
}

const fmt = new Intl.NumberFormat('pt-BR');
const isTouch = window.matchMedia('(pointer: coarse)').matches;
let padConnected = false;
const readyHint = (): string => (padConnected ? 'Pronto · X' : isTouch ? 'Pronto · Toque' : 'Pronto · Shift');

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
const toast = el('toast');

// ---------------------------------------------------------------------------
// Áudio (só inicializa de verdade após a primeira interação)
// ---------------------------------------------------------------------------

const audio = new SoundEngine(leaderboard.getMuted());

function syncMuteButton(): void {
  btnMute.classList.toggle('muted', audio.isMuted);
  btnMute.setAttribute('aria-label', audio.isMuted ? 'Ativar som' : 'Silenciar');
}

function toggleMute(): void {
  audio.init();
  const muted = audio.toggleMute();
  leaderboard.setMuted(muted);
  syncMuteButton();
}

// só com controle o navegador pode manter o áudio suspenso: qualquer clique/tecla posterior destrava
const unlockAudio = (): void => audio.init();
window.addEventListener('pointerdown', unlockAudio);
window.addEventListener('keydown', unlockAudio);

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
  cell('pos', `${position}º`);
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
    renderBoardMessage(target, 'Nenhuma corrida registrada ainda.');
    return;
  }
  entries.slice(0, limit).forEach((entry, i) => target.appendChild(boardRow(entry, i + 1, entry.id === highlightId)));
  // jogador fora do Top: mostra a posição real logo abaixo
  if (highlightId) {
    const index = entries.findIndex((e) => e.id === highlightId);
    if (index >= limit) target.appendChild(boardRow(entries[index], index + 1, true));
  }
}

async function loadBoard(target: HTMLElement, fetchLimit: number, showLimit: number, highlightId?: string): Promise<void> {
  try {
    renderBoard(target, await leaderboard.top(fetchLimit), showLimit, highlightId);
  } catch (err) {
    console.warn('[leaderboard]', err);
    renderBoardMessage(target, 'Ranking online indisponível no momento.');
  }
}

async function refreshMenuBoard(): Promise<void> {
  await loadBoard(menuBoard, CONFIG.leaderboard.menuPreview, CONFIG.leaderboard.menuPreview);
}

function submitFailureMessage(err: unknown): string {
  return err instanceof ScoreRejectedError
    ? 'Pontuação recusada pelo servidor.'
    : 'Ranking online indisponível: a pontuação não foi salva.';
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
  }
  const odState = h.overdriveActive ? 'active' : h.overdriveReady ? 'ready' : 'charging';
  if (odState !== hudCache.odState) {
    hudCache.odState = odState;
    hudOverdrive.classList.toggle('active', odState === 'active');
    hudOverdrive.classList.toggle('ready', odState === 'ready');
    hudOdHint.textContent = odState === 'active' ? 'Ativo · 2x pontos' : odState === 'ready' ? readyHint() : 'Carregando';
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

/** Troca as dicas de tecla dos botões conforme o dispositivo em uso. */
function syncInputHints(): void {
  app.classList.toggle('pad', padConnected);
  padChip.classList.toggle('hidden', !padConnected);
  document.querySelectorAll<HTMLElement>('[data-key]').forEach((node) => {
    node.textContent = padConnected ? (node.dataset.pad ?? '') : (node.dataset.key ?? '');
  });
  hudCache.odState = '';
}

function onGamepad(connected: boolean, name: string): void {
  padConnected = connected;
  syncInputHints();
  const short = name.replace(/\s*\(.*\)\s*/g, '').trim() || 'Controle';
  showToast(connected ? `Controle conectado: ${short}` : 'Controle desconectado');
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
  }
  if (state === 'PAUSED') btnResume.focus({ preventScroll: true });
  if (state !== 'GAMEOVER') hideAuthForm();
}

// ---------------------------------------------------------------------------
// Sessão do piloto (nick + senha)
// ---------------------------------------------------------------------------

let pendingScore: NewScore | null = null;
let authBusy = false;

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
  if (!(err instanceof LoginError)) return 'Não foi possível entrar agora. Tente de novo.';
  switch (err.reason) {
    case 'invalid':
      return `Use um nick de ${CONFIG.leaderboard.minNameLength} a ${CONFIG.leaderboard.maxNameLength} caracteres e uma senha de ${CONFIG.leaderboard.minPasswordLength} a ${CONFIG.leaderboard.maxPasswordLength}.`;
    case 'wrong-password':
      return 'Senha incorreta para este nick. Se o nick não for seu, escolha outro.';
    case 'rate-limited':
      return 'Muitas tentativas. Espere um minuto e tente de novo.';
    case 'offline':
      return 'Ranking online indisponível. Tente de novo em instantes.';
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
    showToast(created ? `Piloto ${session.name} registrado` : `Bem-vindo de volta, ${session.name}`);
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
  await loadBoard(overBoard, CONFIG.leaderboard.keep, CONFIG.leaderboard.top, entry.id);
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
      authError.textContent = 'Não foi possível salvar a pontuação. Entre de novo.';
      return;
    }
    showToast(submitFailureMessage(err));
    await loadBoard(overBoard, CONFIG.leaderboard.keep, CONFIG.leaderboard.top);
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
        await loadBoard(overBoard, CONFIG.leaderboard.keep, CONFIG.leaderboard.top);
        return;
      }
    }
  }
  if (result.score > 0) {
    if (runId) askLogin(score);
    else showToast(submitFailureMessage(null));
  }
  await loadBoard(overBoard, CONFIG.leaderboard.keep, CONFIG.leaderboard.top);
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

function boot(): void {
  let game: Game;
  let startRun: () => void = () => undefined;
  let cycleShip: (dir: number) => void = () => undefined;
  let cycleBiome: (dir: number) => void = () => undefined;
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
      onGamepad,
    });
  } catch (err) {
    menu.classList.add('hidden');
    el('fatal').classList.remove('hidden');
    el('fatal-msg').textContent =
      err instanceof Error ? `Não foi possível iniciar o renderizador 3D: ${err.message}` : 'Erro desconhecido.';
    console.error(err);
    return;
  }

  // --- escolha de nave (só visual) ---
  let shipIndex = Math.max(0, POD_VARIANTS.findIndex((v) => v.id === leaderboard.getShip()));
  const dots = POD_VARIANTS.map((v, i) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'ship-dot';
    dot.title = v.name;
    dot.setAttribute('aria-label', `Nave ${v.name}`);
    dot.addEventListener('click', () => cycleShip(i - shipIndex));
    shipDots.appendChild(dot);
    return dot;
  });
  const showShip = (): void => {
    const v = POD_VARIANTS[shipIndex];
    game.setShip(v);
    audio.setEngineVoice(v.voice);
    shipName.textContent = v.name;
    shipDesc.textContent = v.description;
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
    dot.title = BIOMES[id].label;
    dot.setAttribute('aria-label', `Cenário ${BIOMES[id].label}`);
    dot.addEventListener('click', () => cycleBiome(i - biomeIndex));
    biomeDots.appendChild(dot);
    return dot;
  });
  const showBiome = (): void => {
    const id = BIOME_IDS[biomeIndex];
    game.setStartBiome(id);
    biomeName.textContent = BIOMES[id].label;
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
  void leaderboard.verifySession().then(syncSessionUi);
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
  hudOverdrive.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    game.tryOverdrive();
  });

  window.addEventListener('keydown', (e) => {
    const target = e.target as HTMLElement | null;
    const typing = !!target && target.tagName === 'INPUT';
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
    // Enter no menu inicia a corrida mesmo sem foco no formulário
    if (e.code === 'Enter' && game.currentState === 'MENU' && !startForm.contains(target)) {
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
