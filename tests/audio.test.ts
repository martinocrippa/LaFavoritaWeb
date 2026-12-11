import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AUDIO, cuesFor, engineRpm, viewPans } from '../src/audio/audio.ts';
import { content } from '../src/core/content.ts';
import type { RaceEvent, RaceEventType } from '../src/core/state.ts';

const TYPES: RaceEventType[] = [
  'pickup', 'fire', 'hit', 'bump', 'flip', 'boom', 'respawn', 'obstacle', 'break', 'flee',
  'fuelOut', 'refuel', 'repair', 'overtake', 'overtaken', 'finish', 'explosion', 'cloud', 'jet', 'boost',
];

test('audio: every race event and every driver has a sound', () => {
  for (const t of TYPES) assert.ok(AUDIO.sounds[t], `no sound for ${t}`);
  for (const k of ['countdown', 'go', 'ui:move', 'ui:confirm', 'ui:back']) assert.ok(AUDIO.sounds[k], k);
  for (const c of content.characters) assert.ok(AUDIO.engines[AUDIO.engineOf[c.id] ?? ''], `no engine for ${c.id}`);
  for (const r of Object.values(AUDIO.sounds)) for (const l of r.layers) assert.ok(l.dur > 0 && l.gain > 0 && l.gain <= 1);
});

test('audio: the humans are heard first, AI-only events only when loud', () => {
  const ev = (type: RaceEventType, slot: number, other?: number, item?: string): RaceEvent => ({ type, slot, other, item });
  const cues = cuesFor([ev('bump', 5, 6), ev('boom', 5), ev('hit', 3, 0), ev('fire', 0, undefined, 'corn'), ev('overtaken', 4, 0)], [0]);
  assert.deepEqual(cues.map((c) => c.sound).sort(), ['boom', 'fire:corn', 'hit'].sort());
  assert.equal(cues.find((c) => c.sound === 'boom')!.gain, AUDIO.aiEventGain);
  assert.equal(cues.find((c) => c.sound === 'hit')!.gain, 1);
  // Never more than the limit, the highest priority kept.
  const many = cuesFor(TYPES.map((t) => ev(t, 0)), [0], AUDIO, 3);
  assert.equal(many.length, 3);
  assert.ok(many.every((c) => c.priority >= 3));
});

test('audio: split-screen players are panned to their side', () => {
  assert.deepEqual(viewPans(1), [0]);
  assert.deepEqual(viewPans(2), [0, 0]);
  const four = viewPans(4);
  assert.ok(four[0]! < 0 && four[1]! > 0 && four[2]! < 0 && four[3]! > 0);
});

test('audio: rev counter drops at each gear change', () => {
  assert.equal(engineRpm(0.5, true, false), 0.15);
  assert.ok(engineRpm(0.24, false, false) > engineRpm(0.26, false, false));
});

test('audio: flat out at the own top speed the engine revs high (author 11/12, D259)', () => {
  assert.ok(engineRpm(1, false, false) >= 0.95);
  assert.ok(engineRpm(0.99, false, false) >= 0.9);
  assert.ok(engineRpm(1.2, false, false) >= 0.95);
});
