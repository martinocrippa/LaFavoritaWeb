import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gamepadNav } from '../src/input/menu-nav.ts';
import { normalizePad, vendorProduct, type RawPad } from '../src/input/pad.ts';

const raw = (id: string, mapping: string, down: number[], axes: number[] = [0, 0]): RawPad => ({
  id,
  index: 0,
  mapping,
  buttons: Array.from({ length: 12 }, (_, i) => ({ pressed: down.includes(i), value: down.includes(i) ? 1 : 0 })),
  axes,
});
const NES = 'USB Gamepad (Vendor: 0079 Product: 0011)';

test('pad: vendor and product from Chromium and Firefox ids', () => {
  assert.equal(vendorProduct(NES), '0079:0011');
  assert.equal(vendorProduct('0079-0011-USB Gamepad'), '0079:0011');
  assert.equal(vendorProduct('Xbox Controller'), '');
});

test('pad: on the NES USB pad of the Pi, A confirms and B goes back (play-test 21/12: A went back)', () => {
  assert.deepEqual(gamepadNav(normalizePad(raw(NES, '', [1]))), { up: false, down: false, left: false, right: false, confirm: true, back: false });
  assert.equal(gamepadNav(normalizePad(raw(NES, '', [2]))).back, true);
  assert.equal(gamepadNav(normalizePad(raw(NES, '', [9]))).confirm, true, 'START confirms');
  // An unknown non-standard pad gets the same layout.
  assert.equal(gamepadNav(normalizePad(raw('Generic pad', '', [1]))).confirm, true);
});

test('pad: the cross on the axes becomes the d-pad buttons', () => {
  const p = normalizePad(raw(NES, '', [], [-1, 1]));
  assert.equal(p.buttons[14], true);
  assert.equal(p.buttons[13], true);
  assert.equal(p.buttons[12], false);
});

test('pad: a standard pad passes through unchanged', () => {
  const p = normalizePad(raw('Xbox', 'standard', [0]));
  assert.equal(p.buttons[0], true);
  assert.equal(gamepadNav(p).confirm, true);
  assert.equal(gamepadNav(normalizePad(raw('Xbox', 'standard', [1]))).back, true);
});
