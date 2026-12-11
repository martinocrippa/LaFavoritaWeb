import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GAMEPAD,
  DEFAULT_KEYBOARD_P1,
  DEFAULT_KEYBOARD_P2,
  keyboardConflicts,
  readPlayer,
  remap,
  restoreBindings,
  unboundActions,
} from '../src/input/bindings.ts';

const keys = (...k: string[]) => ({ keys: new Set(k) });

test('defaults follow master spec §6.2', () => {
  assert.deepEqual(readPlayer(DEFAULT_KEYBOARD_P1, keys('ArrowLeft', 'ArrowUp', 'Space')), { steer: -1, accelerate: true, brake: false, fireFront: true, fireBack: false, pause: false });
  assert.equal(readPlayer(DEFAULT_KEYBOARD_P1, keys('ShiftRight')).fireBack, true);
  assert.equal(readPlayer(DEFAULT_KEYBOARD_P2, keys('KeyD')).steer, 1);
  assert.equal(readPlayer(DEFAULT_KEYBOARD_P2, keys('KeyQ')).fireFront, true);
  assert.equal(readPlayer(DEFAULT_KEYBOARD_P2, keys('Tab')).pause, true);
  assert.deepEqual(keyboardConflicts(DEFAULT_KEYBOARD_P1, DEFAULT_KEYBOARD_P2), []);
});

test('two keyboard players are independent', () => {
  const held = keys('ArrowRight', 'KeyA');
  assert.equal(readPlayer(DEFAULT_KEYBOARD_P1, held).steer, 1);
  assert.equal(readPlayer(DEFAULT_KEYBOARD_P2, held).steer, -1);
});

test('gamepad: buttons, triggers and analog stick with dead zone', () => {
  const buttons = Array(17).fill(false);
  buttons[7] = true; // R2
  buttons[5] = true; // R1
  const s = readPlayer(DEFAULT_GAMEPAD, { buttons, axes: [0.1] });
  assert.equal(s.accelerate, true);
  assert.equal(s.fireFront, true);
  assert.equal(s.steer, 0);
  assert.ok(readPlayer(DEFAULT_GAMEPAD, { buttons, axes: [0.6] }).steer > 0.4);
  assert.equal(readPlayer(DEFAULT_GAMEPAD, { buttons, axes: [-1] }).steer, -1);
});

test('newbie: automatic throttle, brake still works', () => {
  assert.equal(readPlayer(DEFAULT_KEYBOARD_P1, keys(), true).accelerate, true);
  const braking = readPlayer(DEFAULT_KEYBOARD_P1, keys('ArrowDown'), true);
  assert.equal(braking.accelerate, false);
  assert.equal(braking.brake, true);
});

test('remap moves a key and never leaves it on two actions', () => {
  const b = remap(DEFAULT_KEYBOARD_P1, 'fireFront', 'ArrowUp');
  assert.deepEqual(b.keys.fireFront, ['ArrowUp']);
  assert.deepEqual(b.keys.accelerate, []);
  assert.deepEqual(unboundActions(b), ['accelerate']);
  assert.deepEqual(DEFAULT_KEYBOARD_P1.keys.accelerate, ['ArrowUp'], 'defaults untouched');
});

test('saved bindings are rebuilt field by field', () => {
  const restored = restoreBindings({ kind: 'keyboard', keys: { left: ['KeyJ'], right: 'oops', pause: [42], extra: ['x'] } }, DEFAULT_KEYBOARD_P1);
  assert.deepEqual(restored.keys.left, ['KeyJ']);
  assert.deepEqual(restored.keys.right, DEFAULT_KEYBOARD_P1.keys.right);
  assert.deepEqual(restored.keys.pause, DEFAULT_KEYBOARD_P1.keys.pause);
  assert.ok(!('extra' in restored.keys));
  assert.deepEqual(restoreBindings('garbage', DEFAULT_GAMEPAD), DEFAULT_GAMEPAD);
});
