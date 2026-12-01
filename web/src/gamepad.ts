import { controls, type PadAction } from './controls';

/**
 * Suporte a controle via Gamepad API: Xbox, PS5 e PS4 (mapeamento "standard") e PS2 por adaptador USB.
 * Os botões de cada ação vêm de `controls` (remapeáveis); direcional e analógico trocam de faixa.
 * `poll()` é chamado uma vez por frame e devolve ações já "debounced" (borda de subida),
 * com repetição automática ao segurar esquerda/direita.
 */
export interface PadActions {
  /** -1, 0 ou +1: troca de faixa neste frame. */
  lane: number;
  /** -1, 0 ou +1: toque nos botões de faixa (ombros); no menu trocam de aba. */
  shoulder: number;
  /** -1 (cima), 0 ou +1 (baixo): direcional/analógico na vertical; só o menu usa. */
  vertical: number;
  jump: boolean;
  dive: boolean;
  overdrive: boolean;
  pause: boolean;
  /** A / Start: confirmar (jogar, continuar, reiniciar). */
  confirm: boolean;
  /** B: voltar ao menu. */
  back: boolean;
}

/** Direcional no mapeamento "standard". */
const DPAD = { UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 } as const;
/** Em adaptadores sem mapeamento padrão o direcional costuma vir como "chapéu" neste eixo. */
const HAT_AXIS = 9;

const STICK_ON = 0.55;
const STICK_OFF = 0.3;
const REPEAT_DELAY = 0.26;
const REPEAT_RATE = 0.13;

const NONE: PadActions = {
  lane: 0,
  shoulder: 0,
  vertical: 0,
  jump: false,
  dive: false,
  overdrive: false,
  pause: false,
  confirm: false,
  back: false,
};

export class GamepadInput {
  private index = -1;
  private prev: boolean[] = [];
  private stickX = 0;
  private stickY = 0;
  private padY = 0;
  private heldDir = 0;
  private repeatTimer = 0;
  private capture: ((button: number) => void) | null = null;
  private readonly onChange: (connected: boolean, name: string) => void;

  constructor(onChange: (connected: boolean, name: string) => void) {
    this.onChange = onChange;
    window.addEventListener('gamepadconnected', (e) => {
      if (this.index === -1) this.attach(e.gamepad);
    });
    window.addEventListener('gamepaddisconnected', (e) => {
      if (e.gamepad.index === this.index) {
        this.index = -1;
        this.prev = [];
        this.onChange(false, '');
      }
    });
  }

  get connected(): boolean {
    return this.index !== -1;
  }

  private attach(pad: Gamepad): void {
    this.index = pad.index;
    // ignora botões que já estavam apertados no momento da conexão
    this.prev = pad.buttons.map((b) => b.pressed);
    this.stickX = 0;
    this.stickY = 0;
    this.padY = 0;
    this.heldDir = 0;
    controls.setDetected(pad.id, pad.mapping);
    this.onChange(true, pad.id);
  }

  /** O próximo botão apertado vai para `fn` em vez de virar ação (tela de remapear). */
  captureNext(fn: (button: number) => void): void {
    this.capture = fn;
  }

  cancelCapture(): void {
    this.capture = null;
  }

  /** Direcional digital: botões 12–15 no mapeamento padrão, "chapéu" de 8 direções nos adaptadores. */
  private dpad(pad: Gamepad, down: (i: number) => boolean): { x: number; y: number } {
    if (pad.mapping === 'standard') {
      return {
        x: down(DPAD.LEFT) ? -1 : down(DPAD.RIGHT) ? 1 : 0,
        y: down(DPAD.UP) ? -1 : down(DPAD.DOWN) ? 1 : 0,
      };
    }
    const hat = pad.axes[HAT_AXIS];
    // o chapéu vai de -1 (cima) a 1 (cima-esquerda) em passos de 2/7; solto, fica acima de 1
    if (hat === undefined || hat > 1.05 || hat < -1.05) return { x: 0, y: 0 };
    const step = (hat + 1) * 3.5;
    // um eixo analógico comum parado nesse índice não cai num dos 8 passos: não é chapéu
    if (Math.abs(step - Math.round(step)) > 0.08) return { x: 0, y: 0 };
    const dir = Math.round(step) % 8;
    return {
      x: dir >= 1 && dir <= 3 ? 1 : dir >= 5 && dir <= 7 ? -1 : 0,
      y: dir === 7 || dir <= 1 ? -1 : dir >= 3 && dir <= 5 ? 1 : 0,
    };
  }

  private current(): Gamepad | null {
    let pads: (Gamepad | null)[];
    try {
      pads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
    } catch {
      return null;
    }
    if (this.index !== -1) {
      const pad = pads[this.index];
      if (pad && pad.connected) return pad;
    }
    // alguns navegadores só expõem o controle depois do primeiro botão, sem disparar o evento
    for (const pad of pads) {
      if (pad && pad.connected) {
        if (pad.index !== this.index) this.attach(pad);
        return pad;
      }
    }
    return null;
  }

  poll(dt: number): PadActions {
    const pad = this.current();
    if (!pad) return NONE;

    const down = (i: number): boolean => {
      const b = pad.buttons[i];
      return !!b && (b.pressed || b.value > 0.5);
    };
    const hit = (i: number): boolean => down(i) && !this.prev[i];
    const any = (action: PadAction): boolean => controls.padButtons(action).some(hit);

    // remapeando: o próximo botão vai para a tela de configurações e não vira ação
    if (this.capture) {
      for (let i = 0; i < pad.buttons.length; i++) {
        if (hit(i)) {
          const fn = this.capture;
          this.capture = null;
          fn(i);
          break;
        }
      }
      for (let i = 0; i < pad.buttons.length; i++) this.prev[i] = down(i);
      return NONE;
    }

    // analógico esquerdo com histerese (um "flick" = uma ação)
    const ax = pad.axes[0] ?? 0;
    const ay = pad.axes[1] ?? 0;
    const prevY = this.stickY;
    const prevPadY = this.padY;
    if (Math.abs(ax) > STICK_ON) this.stickX = Math.sign(ax);
    else if (Math.abs(ax) < STICK_OFF) this.stickX = 0;
    if (Math.abs(ay) > STICK_ON) this.stickY = Math.sign(ay);
    else if (Math.abs(ay) < STICK_OFF) this.stickY = 0;

    // esquerda/direita: D-pad ou analógico, com auto-repetição ao segurar
    const pov = this.dpad(pad, down);
    this.padY = pov.y;
    const dir = pov.x !== 0 ? pov.x : this.stickX;
    let lane = 0;
    if (dir !== 0 && dir !== this.heldDir) {
      lane = dir;
      this.repeatTimer = REPEAT_DELAY;
    } else if (dir !== 0) {
      this.repeatTimer -= dt;
      if (this.repeatTimer <= 0) {
        lane = dir;
        this.repeatTimer = REPEAT_RATE;
      }
    }
    this.heldDir = dir;
    // botões de faixa (ombros): sempre um toque = uma faixa
    const shoulder = any('left') ? -1 : any('right') ? 1 : 0;
    if (shoulder !== 0) lane = shoulder;

    const padDown = this.padY === 1 && prevPadY !== 1;
    const padUp = this.padY === -1 && prevPadY !== -1;
    const stickDown = this.stickY === 1 && prevY !== 1;
    const stickUp = this.stickY === -1 && prevY !== -1;
    const jump = any('jump');
    const pause = any('pause');

    const actions: PadActions = {
      lane,
      shoulder,
      vertical: padUp || stickUp ? -1 : padDown || stickDown ? 1 : 0,
      // pulo só no botão: o analógico para cima disparava pulo sem querer ao trocar de faixa
      jump,
      dive: any('dive') || padDown,
      overdrive: any('overdrive'),
      pause,
      confirm: jump || pause,
      back: any('back'),
    };

    for (let i = 0; i < pad.buttons.length; i++) this.prev[i] = down(i);
    return actions;
  }

  /** Vibração (ignorada se o controle/navegador não suportar). */
  rumble(strong: number, weak: number, ms: number): void {
    if (this.index === -1) return;
    try {
      const pad = navigator.getGamepads()[this.index];
      const actuator = pad?.vibrationActuator;
      if (!actuator) return;
      void actuator
        .playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak })
        .catch(() => undefined);
    } catch {
      /* sem suporte a vibração */
    }
  }
}
