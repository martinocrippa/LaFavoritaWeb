import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, assign, buttonName, defaultControls, keyName, keyboardConflicts, restoreControls, unboundActions } from '../src/input/bindings.ts';
import { newSave, parseSave } from '../src/core/progress.ts';

test('controls: a key taken from another action swaps, nothing is left unbound', () => {
  const kb = defaultControls().kb1;
  const out = assign(kb, 'left', 'ArrowUp');
  assert.deepEqual(out.keys.left, ['ArrowUp']);
  assert.deepEqual(out.keys.accelerate, ['ArrowLeft']);
  assert.deepEqual(unboundActions(out), []);
  assert.deepEqual(kb.keys.left, ['ArrowLeft'], 'the original is not changed');
  const pad = assign(defaultControls().pad, 'fireFront', 0);
  assert.deepEqual(pad.buttons.fireFront, [0]);
  assert.ok(pad.buttons.accelerate.includes(7) && pad.buttons.accelerate.includes(2));
  for (const a of ACTIONS) assert.ok(pad.buttons[a].length > 0);
});

test('controls: saved with the options, rebuilt safely', () => {
  const save = newSave();
  save.settings.controls.kb1 = assign(save.settings.controls.kb1, 'fireFront', 'KeyJ');
  const back = parseSave(JSON.stringify(save));
  assert.deepEqual(back.settings.controls.kb1.keys.fireFront, ['KeyJ']);
  // Garbage and clashes between the two keyboards fall back to the defaults.
  assert.deepEqual(restoreControls('nonsense'), defaultControls());
  const clash = defaultControls();
  clash.kb2.keys.left = ['ArrowLeft'];
  const fixed = restoreControls(JSON.parse(JSON.stringify(clash)));
  assert.deepEqual(keyboardConflicts(fixed.kb1, fixed.kb2), []);
});

test('controls: keys and buttons have readable names', () => {
  assert.equal(keyName('KeyK'), 'K');
  assert.equal(keyName('Digit7'), '7');
  assert.equal(keyName('ArrowUp'), 'SU');
  assert.equal(keyName('ShiftRight'), 'SHIFT DX');
  assert.equal(buttonName(0), 'A');
  assert.equal(buttonName(9), 'START');
  assert.equal(buttonName(20), 'TASTO 20');
});
