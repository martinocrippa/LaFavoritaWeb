import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_KEYBOARD_P1, DEFAULT_KEYBOARD_P2, remap } from '../src/input/bindings.ts';
import { NavTracker, REPEAT_DELAY, REPEAT_EVERY, deviceOf, gamepadNav, idleNav, keyboardNav, type NavState } from '../src/input/menu-nav.ts';

const keys = (...k: string[]) => new Set(k);
const state = (over: Partial<NavState>) => ({ ...idleNav(), ...over });

test('menu nav: keyboards use their race keys; Enter and Escape only on player 1', () => {
  assert.equal(keyboardNav(DEFAULT_KEYBOARD_P1, keys('ArrowUp'), true).up, true);
  assert.equal(keyboardNav(DEFAULT_KEYBOARD_P1, keys('Enter'), true).confirm, true);
  assert.equal(keyboardNav(DEFAULT_KEYBOARD_P1, keys('Space'), true).confirm, true);
  assert.equal(keyboardNav(DEFAULT_KEYBOARD_P2, keys('KeyW'), false).up, true);
  assert.equal(keyboardNav(DEFAULT_KEYBOARD_P2, keys('Enter'), false).confirm, false);
  // A remapped key navigates too.
  const p1 = remap(DEFAULT_KEYBOARD_P1, 'accelerate', 'KeyI');
  assert.equal(keyboardNav(p1, keys('KeyI'), true).up, true);
});

test('menu nav: gamepads use the d-pad or the stick, A or Start to confirm, B to go back', () => {
  const pad = (b: number[], axes = [0, 0]) => gamepadNav({ buttons: Array.from({ length: 17 }, (_, i) => b.includes(i)), axes });
  assert.equal(pad([12]).up, true);
  assert.equal(pad([], [0, 0.9]).down, true);
  assert.equal(pad([], [-0.9, 0]).left, true);
  assert.equal(pad([], [0.3, 0]).right, false);
  assert.equal(pad([0]).confirm, true);
  assert.equal(pad([9]).confirm, true);
  assert.equal(pad([1]).back, true);
});

test('menu nav: one press per push, held directions repeat, confirm does not', () => {
  const t = new NavTracker();
  t.update(new Map(), 0); // nothing held at the start
  const dt = 1 / 60;
  let downs = 0;
  let confirms = 0;
  const frames = Math.round((REPEAT_DELAY + 3.5 * REPEAT_EVERY) / dt);
  for (let i = 0; i < frames; i++) {
    for (const p of t.update(new Map([['kb1', state({ down: true, confirm: true })]]), dt)) {
      if (p.nav === 'down') downs++;
      if (p.nav === 'confirm') confirms++;
    }
  }
  // The first press, then repeats at REPEAT_DELAY + 0, 1, 2, 3 × REPEAT_EVERY.
  assert.equal(downs, 1 + 4);
  assert.equal(confirms, 1);
  // Released and pressed again: a new press.
  t.update(new Map([['kb1', idleNav()]]), dt);
  assert.deepEqual(t.update(new Map([['kb1', state({ confirm: true })]]), dt), [{ source: 'kb1', nav: 'confirm' }]);
});

test('menu nav: a button held from the previous screen is ignored until released', () => {
  const t = new NavTracker();
  const held = new Map([['pad1', state({ confirm: true })]]);
  assert.deepEqual(t.update(held, 0.016), []);
  assert.deepEqual(t.update(held, 0.016), []);
  t.update(new Map([['pad1', idleNav()]]), 0.016);
  assert.deepEqual(t.update(held, 0.016), [{ source: 'pad1', nav: 'confirm' }]);
  t.reset();
  assert.deepEqual(t.update(held, 0.016), []);
});

test('menu nav: each source maps to its race device', () => {
  assert.deepEqual(deviceOf('kb1'), { kind: 'keyboard', bindings: DEFAULT_KEYBOARD_P1 });
  assert.deepEqual(deviceOf('kb2'), { kind: 'keyboard', bindings: DEFAULT_KEYBOARD_P2 });
  const pad = deviceOf('pad2');
  assert.equal(pad.kind, 'gamepad');
  assert.equal(pad.kind === 'gamepad' && pad.index, 2);
});
