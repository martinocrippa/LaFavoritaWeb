// Browser side of the controls: keyboard listener and Gamepad API polling. Each player slot is bound to
// one device; the game reads a PlayerInput per slot each frame (no browser events reach the simulation).

import {
  DEFAULT_GAMEPAD,
  DEFAULT_KEYBOARD_P1,
  DEFAULT_KEYBOARD_P2,
  IDLE,
  readPlayer,
  type GamepadBindings,
  type KeyboardBindings,
  type PlayerInput,
} from './bindings.ts';
import { gamepadNav, keyboardNav, type NavState, type SourceId } from './menu-nav.ts';
import type { TouchPad } from './touch.ts';
import { readPads, type Pad } from './pad.ts';

export type Device = { kind: 'keyboard'; bindings: KeyboardBindings } | { kind: 'gamepad'; index: number; bindings: GamepadBindings } | { kind: 'touch' };

export class InputManager {
  private readonly down = new Set<string>();
  /** Keys pressed since the last menu read: a tap shorter than a frame still counts. */
  private readonly tapped = new Set<string>();
  /** On-screen buttons (phones and tablets), once the page has them. */
  touch: TouchPad | null = null;
  readonly devices: Device[] = [];
  private readonly target: Window;

  constructor(target: Window = window) {
    this.target = target;
    target.addEventListener('keydown', this.onKey);
    target.addEventListener('keyup', this.onKey);
    target.addEventListener('blur', () => this.down.clear());
  }

  private readonly onKey = (e: KeyboardEvent) => {
    if (e.type === 'keydown') {
      this.down.add(e.code);
      this.tapped.add(e.code);
    } else this.down.delete(e.code);
    // Keep the page from scrolling with arrows and space while playing (and Backspace from going back).
    if (e.code.startsWith('Arrow') || e.code === 'Space' || e.code === 'Tab' || e.code === 'Backspace') e.preventDefault();
  };

  /** Default layout: keyboard P1 and P2, then one gamepad per further player. */
  static defaultDevices(players: number): Device[] {
    const out: Device[] = [];
    if (players >= 1) out.push({ kind: 'keyboard', bindings: DEFAULT_KEYBOARD_P1 });
    if (players >= 2) out.push({ kind: 'keyboard', bindings: DEFAULT_KEYBOARD_P2 });
    for (let i = 2; i < players; i++) out.push({ kind: 'gamepad', index: i - 2, bindings: DEFAULT_GAMEPAD });
    return out;
  }

  /** Index of the first gamepad with any button pressed (used by the "who plays" screen). */
  pressedGamepad(): number | null {
    for (const gp of this.pads()) if (gp.buttons.some(Boolean)) return gp.index;
    return null;
  }

  read(slot: number, autoAccelerate = false): PlayerInput {
    const dev = this.devices[slot];
    if (!dev) return IDLE;
    if (dev.kind === 'touch') {
      const t = this.touch?.player() ?? IDLE;
      return autoAccelerate ? { ...t, accelerate: !t.brake } : t;
    }
    if (dev.kind === 'keyboard') return readPlayer(dev.bindings, { keys: this.down }, autoAccelerate);
    const gp = this.pads().find((p) => p.index === dev.index);
    if (!gp) return IDLE;
    return readPlayer(dev.bindings, gp, autoAccelerate);
  }

  /** Connected gamepads. */
  padCount(): number {
    return this.pads().length;
  }

  /** Menu state of every source: both keyboard layouts and each connected gamepad. */
  navStates(p1: KeyboardBindings = DEFAULT_KEYBOARD_P1, p2: KeyboardBindings = DEFAULT_KEYBOARD_P2): Map<SourceId, NavState> {
    const out = new Map<SourceId, NavState>();
    const keys = new Set([...this.down, ...this.tapped]);
    this.tapped.clear();
    out.set('kb1', keyboardNav(p1, keys, true));
    out.set('kb2', keyboardNav(p2, keys, false));
    if (this.touch?.active) out.set('touch', this.touch.nav());
    for (const gp of this.pads()) out.set(`pad${gp.index}`, gamepadNav(gp));
    return out;
  }

  /** Connected pads, already in the standard layout (pad.ts). Any button pressed also opens the audio. */
  private pads(): Pad[] {
    const pads = readPads();
    if (this.onPadPress && pads.some((p) => p.buttons.some(Boolean))) this.onPadPress();
    return pads;
  }

  /** Called when a gamepad button is down (the audio opens on it: gamepads give no user activation). */
  onPadPress: (() => void) | null = null;

  dispose(): void {
    this.target.removeEventListener('keydown', this.onKey);
    this.target.removeEventListener('keyup', this.onKey);
  }
}
