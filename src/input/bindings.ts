// Action-based controls (master spec §6.2). Pure module: defaults, remapping and the per-frame
// player state. Browser listeners live in input.ts; a RetroPie core could feed the same snapshot.

export const ACTIONS = ['left', 'right', 'accelerate', 'brake', 'fireFront', 'fireBack', 'pause'] as const;
export type Action = (typeof ACTIONS)[number];

/** Keyboard: KeyboardEvent.code values. Gamepad: standard-mapping button indexes. */
export interface KeyboardBindings {
  kind: 'keyboard';
  keys: Record<Action, string[]>;
}
export interface GamepadBindings {
  kind: 'gamepad';
  buttons: Record<Action, number[]>;
  /** Stick axis used for steering, and its dead zone. */
  steerAxis: number;
  deadZone: number;
}
export type Bindings = KeyboardBindings | GamepadBindings;

// Standard Gamepad mapping: 0 A, 1 B, 2 X, 3 Y, 4 L1, 5 R1, 6 L2, 7 R2, 9 Start, 14 left, 15 right.
export const DEFAULT_GAMEPAD: GamepadBindings = {
  kind: 'gamepad',
  buttons: {
    left: [14],
    right: [15],
    accelerate: [0, 7],
    brake: [1, 6],
    fireFront: [2, 5],
    fireBack: [3, 4],
    pause: [9],
  },
  steerAxis: 0,
  deadZone: 0.2,
};

// Defaults of master spec §6.2 (author's decision 10/12): player 1 on the arrows, player 2 on WASD.
// Player 1 fires with the keys next to the arrows or the space bar.
export const DEFAULT_KEYBOARD_P1: KeyboardBindings = {
  kind: 'keyboard',
  keys: {
    left: ['ArrowLeft'],
    right: ['ArrowRight'],
    accelerate: ['ArrowUp'],
    brake: ['ArrowDown'],
    fireFront: ['Space', 'ControlRight', 'KeyK'],
    fireBack: ['ShiftRight', 'KeyL'],
    pause: ['Escape', 'Enter'],
  },
};

export const DEFAULT_KEYBOARD_P2: KeyboardBindings = {
  kind: 'keyboard',
  keys: {
    left: ['KeyA'],
    right: ['KeyD'],
    accelerate: ['KeyW'],
    brake: ['KeyS'],
    fireFront: ['KeyQ', 'KeyX'],
    fireBack: ['KeyE', 'KeyY'],
    pause: ['Tab'],
  },
};

/** What a player is doing this frame. Steering is analog in [-1, 1]. */
export interface PlayerInput {
  steer: number;
  accelerate: boolean;
  brake: boolean;
  fireFront: boolean;
  fireBack: boolean;
  pause: boolean;
}

export const IDLE: PlayerInput = { steer: 0, accelerate: false, brake: false, fireFront: false, fireBack: false, pause: false };

/** Raw device state the snapshot is computed from (easy to fake in tests and on other platforms). */
export interface DeviceState {
  keys?: ReadonlySet<string>;
  buttons?: readonly boolean[];
  axes?: readonly number[];
}

export function readPlayer(b: Bindings, d: DeviceState, autoAccelerate = false): PlayerInput {
  const on = (a: Action): boolean => {
    if (b.kind === 'keyboard') return b.keys[a].some((k) => d.keys?.has(k));
    return b.buttons[a].some((i) => !!d.buttons?.[i]);
  };
  let steer = (on('right') ? 1 : 0) - (on('left') ? 1 : 0);
  if (b.kind === 'gamepad' && steer === 0) {
    const ax = d.axes?.[b.steerAxis] ?? 0;
    if (Math.abs(ax) > b.deadZone) steer = Math.sign(ax) * Math.min(1, (Math.abs(ax) - b.deadZone) / (1 - b.deadZone));
  }
  const brake = on('brake');
  return {
    steer,
    // In Newbie the throttle is automatic (spec §3.2); braking still works.
    accelerate: autoAccelerate ? !brake : on('accelerate'),
    brake,
    fireFront: on('fireFront'),
    fireBack: on('fireBack'),
    pause: on('pause'),
  };
}

/** Deep copy of plain bindings data. Not structuredClone: the Pi's Chromium 92 has not got it (Chrome 98+). */
function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Assigns `code` to `action`, removing it from any other action of the same bindings. */
export function remap<B extends Bindings>(b: B, action: Action, code: string | number): B {
  const out = clone(b);
  if (out.kind === 'keyboard') {
    const key = String(code);
    for (const a of ACTIONS) out.keys[a] = out.keys[a].filter((k) => k !== key);
    out.keys[action] = [key];
  } else {
    const btn = Number(code);
    for (const a of ACTIONS) out.buttons[a] = out.buttons[a].filter((x) => x !== btn);
    out.buttons[action] = [btn];
  }
  return out;
}

/** Actions left without any key or button (the options screen must not allow saving them). */
export function unboundActions(b: Bindings): Action[] {
  return ACTIONS.filter((a) => (b.kind === 'keyboard' ? b.keys[a].length : b.buttons[a].length) === 0);
}

/** Keys used by both keyboard players: they would fight over the same key. */
export function keyboardConflicts(p1: KeyboardBindings, p2: KeyboardBindings): string[] {
  const a = new Set(ACTIONS.flatMap((x) => p1.keys[x]));
  return [...new Set(ACTIONS.flatMap((x) => p2.keys[x]).filter((k) => a.has(k)))];
}

/** Rebuilds saved bindings field by field, falling back to defaults on anything invalid. */
export function restoreBindings<B extends Bindings>(saved: unknown, fallback: B): B {
  const out = clone(fallback);
  if (!saved || typeof saved !== 'object') return out;
  const s = saved as Record<string, unknown>;
  if (s.kind !== fallback.kind) return out;
  const source = (fallback.kind === 'keyboard' ? s.keys : s.buttons) as Record<string, unknown> | undefined;
  if (!source || typeof source !== 'object') return out;
  for (const a of ACTIONS) {
    const v = source[a];
    if (!Array.isArray(v)) continue;
    if (out.kind === 'keyboard') {
      const keys = v.filter((k): k is string => typeof k === 'string' && k.length > 0 && k.length < 32);
      if (keys.length) out.keys[a] = keys;
    } else {
      const btns = v.filter((k): k is number => Number.isInteger(k) && k >= 0 && k < 32);
      if (btns.length) out.buttons[a] = btns;
    }
  }
  return out;
}

/**
 * Remap from the options screen: `code` goes to `action` and, if another action of the same
 * bindings had it, that action takes the keys `action` had before (a swap), so no action is ever
 * left without a key.
 */
export function assign<B extends Bindings>(b: B, action: Action, code: string | number): B {
  const out = clone(b);
  if (out.kind === 'keyboard') {
    const key = String(code);
    const old = out.keys[action];
    for (const a of ACTIONS) if (a !== action && out.keys[a].includes(key)) out.keys[a] = [...out.keys[a].filter((k) => k !== key), ...old.filter((k) => !out.keys[a].includes(k))];
    out.keys[action] = [key];
  } else {
    const btn = Number(code);
    const old = out.buttons[action];
    for (const a of ACTIONS) if (a !== action && out.buttons[a].includes(btn)) out.buttons[a] = [...out.buttons[a].filter((x) => x !== btn), ...old.filter((x) => !out.buttons[a].includes(x))];
    out.buttons[action] = [btn];
  }
  return out;
}

/** The remappable controls of the save: the two keyboard layouts and one layout for every gamepad. */
export interface Controls {
  kb1: KeyboardBindings;
  kb2: KeyboardBindings;
  pad: GamepadBindings;
}

export function defaultControls(): Controls {
  return { kb1: clone(DEFAULT_KEYBOARD_P1), kb2: clone(DEFAULT_KEYBOARD_P2), pad: clone(DEFAULT_GAMEPAD) };
}

export function restoreControls(saved: unknown): Controls {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  const c = { kb1: restoreBindings(s.kb1, DEFAULT_KEYBOARD_P1), kb2: restoreBindings(s.kb2, DEFAULT_KEYBOARD_P2), pad: restoreBindings(s.pad, DEFAULT_GAMEPAD) };
  // Two players on one key would fight over it: a saved clash falls back to the defaults.
  if (keyboardConflicts(c.kb1, c.kb2).length) {
    c.kb1 = clone(DEFAULT_KEYBOARD_P1);
    c.kb2 = clone(DEFAULT_KEYBOARD_P2);
  }
  return c;
}

const KEY_NAMES: Record<string, string> = {
  ArrowUp: 'SU', ArrowDown: 'GIÙ', ArrowLeft: 'SINISTRA', ArrowRight: 'DESTRA', Space: 'SPAZIO', Enter: 'INVIO', NumpadEnter: 'INVIO',
  Escape: 'ESC', Tab: 'TAB', Backspace: 'INDIETRO', ShiftLeft: 'SHIFT SX', ShiftRight: 'SHIFT DX', ControlLeft: 'CTRL SX', ControlRight: 'CTRL DX',
  AltLeft: 'ALT', AltRight: 'ALT GR', CapsLock: 'MAIUSC', Minus: '-', Equal: '=', Comma: ',', Period: '.', Slash: '/', Semicolon: ';',
  Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Backquote: '`', IntlBackslash: '<',
};

/** A key as players read it: K, 7, SPAZIO, SHIFT DX… */
export function keyName(code: string): string {
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  const m = /^(Key|Digit|Numpad)(.+)$/.exec(code);
  if (m) return (m[1] === 'Numpad' ? 'TN ' : '') + m[2]!.toUpperCase();
  return code.toUpperCase();
}

const BUTTON_NAMES = ['A', 'B', 'X', 'Y', 'L1', 'R1', 'L2', 'R2', 'SELECT', 'START', 'L3', 'R3', 'SU', 'GIÙ', 'SINISTRA', 'DESTRA', 'HOME'];

/** A gamepad button of the standard mapping as printed on most pads. */
export function buttonName(i: number): string {
  return BUTTON_NAMES[i] ?? `TASTO ${i}`;
}
