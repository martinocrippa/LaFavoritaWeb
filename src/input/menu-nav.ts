// Menu navigation (pure): up/down/left/right, confirm (A) and back (B) for every input source at
// once, with edge detection and auto-repeat on held directions. Keyboards navigate with their race
// keys (P1 arrows, P2 WASD) so a remap also applies here; gamepads use the d-pad or the left stick,
// A to confirm, B to go back. Each press says which source made it: in the garage the device that
// confirms a driver becomes that player's controller (pad assignment, M3).

import { DEFAULT_GAMEPAD, DEFAULT_KEYBOARD_P1, DEFAULT_KEYBOARD_P2, type DeviceState, type GamepadBindings, type KeyboardBindings } from './bindings.ts';
import type { Device } from './input.ts';

export const NAVS = ['up', 'down', 'left', 'right', 'confirm', 'back'] as const;
export type Nav = (typeof NAVS)[number];
export type NavState = Record<Nav, boolean>;
/** kb1 / kb2: the two keyboard layouts; pad0–pad3: gamepads by index; touch: the on-screen buttons. */
export type SourceId = string;

export interface NavPress {
  source: SourceId;
  nav: Nav;
}

const NONE: NavState = { up: false, down: false, left: false, right: false, confirm: false, back: false };

/** Keys a keyboard layout navigates with: its race keys, plus Enter/Escape on player 1. */
export function keyboardNav(b: KeyboardBindings, keys: ReadonlySet<string>, primary: boolean): NavState {
  const on = (list: string[]) => list.some((k) => keys.has(k));
  return {
    up: on(b.keys.accelerate),
    down: on(b.keys.brake),
    left: on(b.keys.left),
    right: on(b.keys.right),
    confirm: on(b.keys.fireFront) || (primary && on(['Enter', 'NumpadEnter'])),
    back: on(b.keys.fireBack) || (primary && on(['Escape', 'Backspace'])),
  };
}

// Standard mapping: 0 A, 1 B, 9 Start, 12–15 d-pad up/down/left/right; axes 0/1 left stick.
export function gamepadNav(d: DeviceState): NavState {
  const b = (i: number) => !!d.buttons?.[i];
  const ax = d.axes?.[0] ?? 0;
  const ay = d.axes?.[1] ?? 0;
  return {
    up: b(12) || ay < -0.5,
    down: b(13) || ay > 0.5,
    left: b(14) || ax < -0.5,
    right: b(15) || ax > 0.5,
    confirm: b(0) || b(9),
    back: b(1),
  };
}

/** The race device a menu source stands for. */
export function deviceOf(source: SourceId, p1: KeyboardBindings = DEFAULT_KEYBOARD_P1, p2: KeyboardBindings = DEFAULT_KEYBOARD_P2, pad: GamepadBindings = DEFAULT_GAMEPAD): Device {
  if (source === 'kb1') return { kind: 'keyboard', bindings: p1 };
  if (source === 'kb2') return { kind: 'keyboard', bindings: p2 };
  if (source === 'touch') return { kind: 'touch' };
  return { kind: 'gamepad', index: Number(source.slice(3)) || 0, bindings: pad };
}

const DIRECTIONS: ReadonlySet<Nav> = new Set(['up', 'down', 'left', 'right']);
export const REPEAT_DELAY = 0.4;
export const REPEAT_EVERY = 0.12;

/**
 * Turns held states into presses. A key already held when the tracker starts (or after reset)
 * is ignored until released: the button that confirmed the previous screen does not also act on
 * the next one.
 */
export class NavTracker {
  private readonly held = new Map<string, number>();
  private readonly blocked = new Set<string>();
  private fresh = true;

  reset(): void {
    this.fresh = true;
    this.held.clear();
  }

  update(states: ReadonlyMap<SourceId, NavState>, dt: number): NavPress[] {
    const out: NavPress[] = [];
    const seen = new Set<string>();
    for (const [source, st] of states) {
      for (const nav of NAVS) {
        if (!st[nav]) continue;
        const key = `${source}:${nav}`;
        seen.add(key);
        if (this.fresh) this.blocked.add(key);
        if (this.blocked.has(key)) continue;
        const before = this.held.get(key);
        if (before === undefined) {
          this.held.set(key, 0);
          out.push({ source, nav });
          continue;
        }
        const t = before + dt;
        this.held.set(key, t);
        // Held directions repeat: first after REPEAT_DELAY, then every REPEAT_EVERY.
        if (DIRECTIONS.has(nav) && t >= REPEAT_DELAY) {
          const n = Math.floor((t - REPEAT_DELAY) / REPEAT_EVERY);
          const m = before < REPEAT_DELAY ? -1 : Math.floor((before - REPEAT_DELAY) / REPEAT_EVERY);
          if (n > m) out.push({ source, nav });
        }
      }
    }
    this.fresh = false;
    for (const key of [...this.held.keys()]) if (!seen.has(key)) this.held.delete(key);
    for (const key of [...this.blocked]) if (!seen.has(key)) this.blocked.delete(key);
    return out;
  }
}

export function idleNav(): NavState {
  return { ...NONE };
}
