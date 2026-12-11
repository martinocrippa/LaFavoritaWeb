import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildTrack, type TrackDef } from '../src/engine/track.ts';
import { outlineAt, trackOutline } from '../src/ui/minimap.ts';

const t02 = buildTrack(JSON.parse(readFileSync(new URL('../data/tracks/T02.json', import.meta.url), 'utf8')) as TrackDef);

test('minimap: T02 outline fits the unit square and closes on itself (INT-012)', () => {
  const o = trackOutline(t02);
  assert.equal(o.points.length, t02.segments.length);
  for (const p of o.points) assert.ok(p.x >= -1e-9 && p.x <= 1 + 1e-9 && p.y >= -1e-9 && p.y <= 1 + 1e-9);
  const first = o.points[0]!;
  const last = o.points.at(-1)!;
  const step = Math.hypot(o.points[1]!.x - first.x, o.points[1]!.y - first.y);
  assert.ok(Math.hypot(last.x - first.x, last.y - first.y) < step * 3, 'last point next to the first');
  const a = outlineAt(t02, o, 0);
  const b = outlineAt(t02, o, t02.length * 2);
  assert.ok(Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9, 'any lap maps onto the same point');
});
