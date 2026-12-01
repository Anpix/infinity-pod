/**
 * Suporte a controle (layout padrão Xbox) via Gamepad API.
 * `poll()` é chamado uma vez por frame e devolve ações já "debounced" (borda de subida),
 * com repetição automática ao segurar esquerda/direita.
 */
export interface PadActions {
  /** -1, 0 ou +1: troca de faixa neste frame. */
  lane: number;
  jump: boolean;
  dive: boolean;
  overdrive: boolean;
  pause: boolean;
  /** A / Start: confirmar (jogar, continuar, reiniciar). */
  confirm: boolean;
  /** B: voltar ao menu. */
  back: boolean;
}

/** Índices do mapeamento "standard" (Xbox). */
const BTN = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  START: 9,
  UP: 12,
  DOWN: 13,
  LEFT: 14,
  RIGHT: 15,
} as const;

const STICK_ON = 0.55;
const STICK_OFF = 0.3;
const REPEAT_DELAY = 0.26;
const REPEAT_RATE = 0.13;

const NONE: PadActions = {
  lane: 0,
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
  private heldDir = 0;
  private repeatTimer = 0;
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
    this.heldDir = 0;
    this.onChange(true, pad.id);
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

    // analógico esquerdo com histerese (um "flick" = uma ação)
    const ax = pad.axes[0] ?? 0;
    const ay = pad.axes[1] ?? 0;
    const prevX = this.stickX;
    const prevY = this.stickY;
    if (Math.abs(ax) > STICK_ON) this.stickX = Math.sign(ax);
    else if (Math.abs(ax) < STICK_OFF) this.stickX = 0;
    if (Math.abs(ay) > STICK_ON) this.stickY = Math.sign(ay);
    else if (Math.abs(ay) < STICK_OFF) this.stickY = 0;

    // esquerda/direita: D-pad ou analógico, com auto-repetição ao segurar
    const dir = down(BTN.LEFT) ? -1 : down(BTN.RIGHT) ? 1 : this.stickX;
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
    // gatilhos de ombro: sempre um toque = uma faixa
    if (hit(BTN.LB)) lane = -1;
    if (hit(BTN.RB)) lane = 1;

    const actions: PadActions = {
      lane,
      jump: hit(BTN.A) || hit(BTN.UP) || (this.stickY === -1 && prevY !== -1),
      dive: hit(BTN.DOWN) || (this.stickY === 1 && prevY !== 1),
      overdrive: hit(BTN.X) || hit(BTN.Y) || hit(BTN.RT) || hit(BTN.LT),
      pause: hit(BTN.START),
      confirm: hit(BTN.A) || hit(BTN.START),
      back: hit(BTN.B),
    };
    void prevX;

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
