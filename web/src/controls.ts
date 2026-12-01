import { CONFIG } from './config';
import { t } from './i18n';

/**
 * Controles remapeáveis: teclado e gamepad (Xbox, PS5, PS4 e PS2 por adaptador USB).
 * O jogo pergunta "que ação é esta tecla/botão?"; a tela de configurações troca as respostas.
 * Tudo fica salvo em `localStorage` (`CONFIG.storage.controls`).
 */

/** Ações que têm tecla. */
export type KeyAction = 'left' | 'right' | 'jump' | 'dive' | 'overdrive' | 'pause';
/** Ações que têm botão no controle (`back` = voltar ao menu na pausa e no game over). */
export type PadAction = KeyAction | 'back';

export const KEY_ACTIONS: readonly KeyAction[] = ['left', 'right', 'jump', 'dive', 'overdrive', 'pause'];
export const PAD_ACTIONS: readonly PadAction[] = [...KEY_ACTIONS, 'back'];

export const ACTION_LABELS: Record<PadAction, string> = {
  left: 'Faixa à esquerda',
  right: 'Faixa à direita',
  jump: 'Pular',
  dive: 'Descer rápido',
  overdrive: 'Overdrive',
  pause: 'Pausar',
  back: 'Voltar ao menu',
};

export type PadLayout = 'xbox' | 'ps5' | 'ps4' | 'ps2';
export type PadLayoutChoice = 'auto' | PadLayout;
export const PAD_LAYOUTS: readonly PadLayout[] = ['xbox', 'ps5', 'ps4', 'ps2'];
export const PAD_LAYOUT_LABELS: Record<PadLayoutChoice, string> = {
  auto: 'Automático',
  xbox: 'Xbox',
  ps5: 'PlayStation 5',
  ps4: 'PlayStation 4',
  ps2: 'PlayStation 2 (adaptador USB)',
};

type KeyBindings = Record<KeyAction, string[]>;
type PadBindings = Record<PadAction, number[]>;

const KEY_DEFAULTS: KeyBindings = {
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  jump: ['Space', 'KeyW', 'ArrowUp'],
  dive: ['ArrowDown', 'KeyS'],
  overdrive: ['ShiftLeft', 'ShiftRight', 'KeyE', 'KeyF'],
  pause: ['KeyP'],
};

/** Teclas com função fixa (menu, som, cancelar): não podem ser atribuídas a uma ação. */
const RESERVED_KEYS: readonly string[] = ['Escape', 'Enter', 'NumpadEnter', 'KeyM', 'Tab'];

/**
 * Mapeamento "standard" da Gamepad API: Xbox, DualShock 4 e DualSense usam os mesmos índices
 * (0 = A/✕, 1 = B/○, 2 = X/□, 3 = Y/△, 4/5 = ombros, 6/7 = gatilhos, 9 = Start/Options).
 */
const STANDARD_PAD: PadBindings = {
  left: [4],
  right: [5],
  jump: [0],
  dive: [1],
  overdrive: [2, 3, 7, 6],
  pause: [9],
  back: [1],
};

/**
 * Adaptador USB de PS2 mais comum (não tem mapeamento "standard"):
 * 0 = △, 1 = ○, 2 = ✕, 3 = □, 4 = L2, 5 = R2, 6 = L1, 7 = R1, 8 = Select, 9 = Start.
 * Se o seu adaptador usar outra ordem, é só remapear na tela de configurações.
 */
const PS2_PAD: PadBindings = {
  left: [6],
  right: [7],
  jump: [2],
  dive: [1],
  overdrive: [3, 0, 5, 4],
  pause: [9],
  back: [1],
};

const PAD_DEFAULTS: Record<PadLayout, PadBindings> = {
  xbox: STANDARD_PAD,
  ps5: STANDARD_PAD,
  ps4: STANDARD_PAD,
  ps2: PS2_PAD,
};

const DPAD = ['↑', '↓', '←', '→'];
const BUTTON_NAMES: Record<PadLayout, readonly string[]> = {
  xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'LS', 'RS', ...DPAD, 'Xbox'],
  ps5: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', ...DPAD, 'PS', 'Touchpad'],
  ps4: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Share', 'Options', 'L3', 'R3', ...DPAD, 'PS', 'Touchpad'],
  ps2: ['△', '○', '✕', '□', 'L2', 'R2', 'L1', 'R1', 'Select', 'Start', 'L3', 'R3'],
};

const KEY_NAMES: Record<string, string> = {
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Space: 'Espaço',
  ShiftLeft: 'Shift',
  ShiftRight: 'Shift',
  ControlLeft: 'Ctrl',
  ControlRight: 'Ctrl',
  AltLeft: 'Alt',
  AltRight: 'Alt',
  Backspace: 'Backspace',
  CapsLock: 'Caps',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  Minus: '-',
  Equal: '=',
};

/** Nome curto de uma tecla (`KeyboardEvent.code`) para mostrar na tela. */
export function keyLabel(code: string): string {
  if (KEY_NAMES[code]) return t(KEY_NAMES[code]);
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return code;
}

/** Nome do botão `index` no controle `layout` (A, ✕, L1...). */
export function padButtonLabel(layout: PadLayout, index: number): string {
  return BUTTON_NAMES[layout][index] ?? `B${index}`;
}

/** Adivinha o tipo de controle pelo nome que o navegador informa. */
export function detectPadLayout(id: string, mapping: string): PadLayout {
  const s = id.toLowerCase();
  if (s.includes('dualsense') || s.includes('0ce6') || s.includes('0df2')) return 'ps5';
  if (s.includes('dualshock') || s.includes('05c4') || s.includes('09cc') || s.includes('0ba0')) return 'ps4';
  if (s.includes('054c') || s.includes('playstation') || s.includes('wireless controller')) return 'ps4';
  // adaptadores USB de PS2 e genéricos aparecem sem o mapeamento padrão
  if (mapping !== 'standard' && /ps2|psx|twin usb|0810|0e8f|0079|dragonrise|greenasia|usb gamepad|usb joystick/.test(s)) {
    return 'ps2';
  }
  return 'xbox';
}

interface Saved {
  keys?: Partial<Record<KeyAction, string[]>>;
  pad?: Partial<Record<PadLayout, Partial<Record<PadAction, number[]>>>>;
  layout?: PadLayoutChoice;
}

/**
 * Duas ações só brigam pelo mesmo botão se valem na mesma hora. "Voltar ao menu" só existe na
 * pausa e no game over, onde também valem pular (confirmar) e pausar (continuar).
 */
function clash(a: PadAction, b: PadAction): boolean {
  if (a === 'back' || b === 'back') {
    const other = a === 'back' ? b : a;
    return other === 'jump' || other === 'pause';
  }
  return true;
}

class Controls {
  private keys: KeyBindings = structuredClone(KEY_DEFAULTS);
  private padSaved: Partial<Record<PadLayout, Partial<Record<PadAction, number[]>>>> = {};
  private choice: PadLayoutChoice = 'auto';
  private detected: PadLayout = 'xbox';
  private readonly listeners: (() => void)[] = [];

  constructor() {
    this.load();
  }

  /** Avisa quando qualquer controle muda (para a tela redesenhar as dicas). */
  onChange(fn: () => void): void {
    this.listeners.push(fn);
  }

  private changed(save = true): void {
    if (save) this.save();
    for (const fn of this.listeners) fn();
  }

  // ---------------- teclado ----------------

  keyAction(code: string): KeyAction | null {
    for (const action of KEY_ACTIONS) if (this.keys[action].includes(code)) return action;
    return null;
  }

  /** Nomes das teclas da ação, sem repetir (Shift esquerdo e direito viram um só). */
  keyLabels(action: KeyAction): string[] {
    return [...new Set(this.keys[action].map(keyLabel))];
  }

  /** Troca as teclas da ação por `code`. Devolve `false` se a tecla for reservada. */
  bindKey(action: KeyAction, code: string): boolean {
    if (RESERVED_KEYS.includes(code)) return false;
    for (const other of KEY_ACTIONS) this.keys[other] = this.keys[other].filter((c) => c !== code);
    this.keys[action] = [code];
    this.changed();
    return true;
  }

  // ---------------- gamepad ----------------

  get layoutChoice(): PadLayoutChoice {
    return this.choice;
  }

  /** Tipo de controle em uso: o escolhido nas configurações ou o detectado. */
  get layout(): PadLayout {
    return this.choice === 'auto' ? this.detected : this.choice;
  }

  setLayoutChoice(choice: PadLayoutChoice): void {
    this.choice = choice;
    this.changed();
  }

  /** Chamado quando um controle conecta. */
  setDetected(id: string, mapping: string): void {
    this.detected = detectPadLayout(id, mapping);
    this.changed(false);
  }

  padButtons(action: PadAction): readonly number[] {
    return this.padSaved[this.layout]?.[action] ?? PAD_DEFAULTS[this.layout][action];
  }

  padLabels(action: PadAction): string[] {
    return this.padButtons(action).map((i) => padButtonLabel(this.layout, i));
  }

  /** Troca os botões da ação por `button` (no tipo de controle em uso). */
  bindPad(action: PadAction, button: number): void {
    const layout = this.layout;
    const saved = (this.padSaved[layout] ??= {});
    for (const other of PAD_ACTIONS) {
      if (other === action || !clash(action, other)) continue;
      const current = this.padButtons(other);
      if (current.includes(button)) saved[other] = current.filter((b) => b !== button);
    }
    saved[action] = [button];
    this.changed();
  }

  /** Volta teclado e controle (do tipo em uso) para o padrão. */
  reset(): void {
    this.keys = structuredClone(KEY_DEFAULTS);
    delete this.padSaved[this.layout];
    this.changed();
  }

  // ---------------- persistência ----------------

  private load(): void {
    let saved: Saved;
    try {
      saved = JSON.parse(localStorage.getItem(CONFIG.storage.controls) ?? '{}') as Saved;
    } catch {
      return;
    }
    if (!saved || typeof saved !== 'object') return;
    for (const action of KEY_ACTIONS) {
      const list = saved.keys?.[action];
      if (Array.isArray(list) && list.every((c) => typeof c === 'string')) this.keys[action] = list;
    }
    for (const layout of PAD_LAYOUTS) {
      for (const action of PAD_ACTIONS) {
        const list = saved.pad?.[layout]?.[action];
        if (Array.isArray(list) && list.every((b) => Number.isInteger(b) && b >= 0)) {
          (this.padSaved[layout] ??= {})[action] = list;
        }
      }
    }
    if (saved.layout === 'auto' || PAD_LAYOUTS.includes(saved.layout as PadLayout)) {
      this.choice = saved.layout as PadLayoutChoice;
    }
  }

  private save(): void {
    const saved: Saved = { keys: this.keys, pad: this.padSaved, layout: this.choice };
    try {
      localStorage.setItem(CONFIG.storage.controls, JSON.stringify(saved));
    } catch {
      /* armazenamento indisponível: vale só nesta sessão */
    }
  }
}

export const controls = new Controls();
