import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLIPS, trackValue, tracksFor, type AnimTrack } from '../src/render/anim-tracks.ts';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

test('anim: sine swings around rest (scales around 1)', () => {
  const ty: AnimTrack = { target: 'head-rig', prop: 'ty', wave: 'sine', amp: 2, period: 4 };
  near(trackValue(ty, 0), 0);
  near(trackValue(ty, 1), 2);
  near(trackValue(ty, 3), -2);
  const sy: AnimTrack = { target: 'torso', prop: 'sy', wave: 'sine', amp: 0.1, period: 4 };
  near(trackValue(sy, 1), 1.1);
});

test('anim: pulse plays its keys once every period, rest otherwise', () => {
  const rot: AnimTrack = { target: 'thermos', prop: 'rot', wave: 'pulse', every: 6, duration: 1, keys: [0, -10, -10, 0] };
  near(trackValue(rot, 0), 0);
  near(trackValue(rot, 1 / 3), -10);
  near(trackValue(rot, 0.5), -10);
  near(trackValue(rot, 2), 0);
  near(trackValue(rot, 6 + 1 / 3), -10);
  // Blink: hidden (opacity 0 in the drawing) except during the pulse.
  const blink: AnimTrack = { target: 'blink', prop: 'opacity', wave: 'pulse', every: 4, duration: 0.1, keys: [1, 1] };
  near(trackValue(blink, 0.05, 0, 0), 1);
  near(trackValue(blink, 1, 0, 0), 0);
  // The offset moves the pulse in time.
  near(trackValue(blink, 1.05, 3, 0), 1);
});

test('anim: Design clips for the garage are read, tracks filtered by the groups a drawing has', () => {
  assert.ok(CLIPS.garage_idle && CLIPS.garage_vehicle_idle);
  const t = tracksFor('garage_idle', new Set(['torso', 'head-rig', 'thermos']));
  assert.ok(t.length >= 3);
  assert.ok(t.every((x) => ['torso', 'head-rig', 'thermos', '@root'].includes(x.target)));
});
