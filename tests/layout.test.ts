import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitScreen, splitLayout, worldSize } from '../src/render/layout.ts';

test('split layouts cover the screen without overlaps (1–4 players)', () => {
  for (let n = 1; n <= 4; n++) {
    const { views, minimapCell } = splitLayout(n);
    assert.equal(views.length, n);
    const cells = minimapCell ? [...views, minimapCell] : views;
    const area = cells.reduce((s, r) => s + r.width * r.height, 0);
    assert.equal(area, 960 * 540, `${n} players cover the screen`);
  }
  assert.deepEqual(splitLayout(2).views.map((v) => v.width), [960, 960], '2 players: horizontal split');
  assert.ok(splitLayout(3).minimapCell, '3 players: free cell for the minimap');
  assert.throws(() => splitLayout(5));
});

test('world is drawn at 1/1.5 of the logical resolution (3 px block on 1920×1080, INT-011)', () => {
  assert.deepEqual(worldSize(splitLayout(1).views[0]!), { width: 640, height: 360 });
  assert.deepEqual(worldSize(splitLayout(2).views[0]!), { width: 640, height: 180 });
  assert.deepEqual(worldSize(splitLayout(4).views[0]!), { width: 320, height: 180 });
});

test('screen fit keeps 16:9 and centres it', () => {
  const f = fitScreen(1920, 1200);
  assert.equal(f.scale, 2);
  assert.equal(f.x, 0);
  assert.equal(f.y, 60);
});

test('a window wider than 16:9 shows up to 160 logical pixels on each side (21:9), a taller one none', () => {
  assert.equal(fitScreen(1920, 1080).extra, 0);
  assert.equal(fitScreen(1920, 1200).extra, 0);
  const wide = fitScreen(1600, 700);
  assert.equal(wide.scale, 700 / 540);
  assert.equal(wide.extra, 137);
  assert.equal(fitScreen(3440, 1080).extra, 160);
  // The 16:9 frame stays centred.
  assert.equal(fitScreen(3440, 1080).x, Math.round((3440 - 960 * 2) / 2));
});
