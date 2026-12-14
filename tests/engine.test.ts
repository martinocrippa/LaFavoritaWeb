import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { buildTrack, heightAt, segmentAt, validateTrack, type TrackDef } from '../src/engine/track.ts';
import { projectRoad, projectionPool } from '../src/engine/projection.ts';

const root = new URL('../', import.meta.url);
const t02def = JSON.parse(readFileSync(new URL('data/tracks/T02.json', root), 'utf8')) as TrackDef;
const t02 = buildTrack(t02def);

test('T02 builds and is valid', () => {
  assert.equal(t02.segments.length, 945);
  assert.equal(t02.length, 945 * 200);
  assert.deepEqual(validateTrack(t02), []);
});

test('T02 from data matches the prototype geometry exactly', () => {
  // Run the untouched prototype track code in a sandbox and compare segment by segment.
  const src = readFileSync(new URL('prototype/js/track.js', root), 'utf8');
  const sandbox: { window: Record<string, any> } = { window: {} };
  runInNewContext(src, sandbox);
  const proto = sandbox.window.Track;
  assert.equal(proto.segments.length, t02.segments.length);
  for (let i = 0; i < t02.segments.length; i++) {
    const a = t02.segments[i]!;
    const b = proto.segments[i];
    assert.ok(Math.abs(a.curve - b.curve) < 1e-9, `curve at ${i}`);
    assert.ok(Math.abs(a.y1 - b.p1.world.y) < 1e-6, `y1 at ${i}`);
    assert.ok(Math.abs(a.y2 - b.p2.world.y) < 1e-6, `y2 at ${i}`);
  }
  const protoProps = proto.segments.reduce((n: number, s: { sprites: unknown[] }) => n + s.sprites.length, 0);
  // Scenery added after the prototype (INT-062, D266) is marked and left out of the comparison.
  assert.equal(t02def.props.filter((p) => !('$added' in p)).length, protoProps);
  // The prototype only had weapon crates; repair and fuel pickups were added for the 1.0 rules.
  assert.equal(t02def.pickups.filter((p) => p.kind === 'weapon').length, proto.pickups.length);
});

test('track lookup wraps around the lap', () => {
  assert.equal(segmentAt(t02, 0).index, 0);
  assert.equal(segmentAt(t02, t02.length + 250).index, 1);
  assert.equal(segmentAt(t02, -1).index, t02.segments.length - 1);
  assert.ok(Math.abs(heightAt(t02, 0) - heightAt(t02, t02.length)) < 1e-9);
});

test('validateTrack flags a solid prop on the road', () => {
  const bad = structuredClone(t02def);
  bad.props.push({ segment: 10, asset: 'lf_prop_bale', offset: 0.2, height: 800 });
  assert.ok(validateTrack(buildTrack(bad)).some((e) => e.includes('solid prop')));
});

const flatDef: TrackDef = {
  ...t02def,
  id: 'flat',
  sections: [{ enter: 0, hold: 300, leave: 0, curve: 0, height: 0 }],
  props: [],
  pickups: [],
  startSegments: [],
};

test('projection: a straight flat road is centred and shrinks to the horizon', () => {
  const track = buildTrack(flatDef);
  const view = { width: 960, height: 540 };
  const p = projectRoad(track, { x: 0, z: 0, height: 1000, fov: 100 }, view, 200);
  assert.ok(p.visible.length > 50);
  for (const s of p.visible) {
    assert.equal(s.near.x, 480);
    assert.ok(s.far.y <= s.near.y);
    assert.ok(s.far.w <= s.near.w);
  }
  assert.ok(p.horizonY > 0 && p.horizonY < 540);
});

test('projection: moving right shifts the road left, symmetrically', () => {
  const track = buildTrack(flatDef);
  const view = { width: 960, height: 540 };
  const right = projectRoad(track, { x: 0.5, z: 0, height: 1000, fov: 100 }, view, 100);
  const left = projectRoad(track, { x: -0.5, z: 0, height: 1000, fov: 100 }, view, 100);
  const r = right.visible[5]!.near.x - 480;
  const l = left.visible[5]!.near.x - 480;
  assert.ok(r < 0 && l > 0);
  assert.ok(Math.abs(r + l) <= 1);
});

test('projection: hills hide the road behind them', () => {
  // Camera at the foot of T02's first climb sees fewer strips than scanned.
  const p = projectRoad(t02, { x: 0, z: 75 * 200, height: 1000, fov: 100 }, { width: 960, height: 540 }, 170);
  assert.equal(p.scanned.length, 170);
  assert.ok(p.visible.length < p.scanned.length);
});

test('projection: a reused pool gives the same road as fresh objects, frame after frame', () => {
  const pool = projectionPool();
  const view = { width: 960, height: 540 };
  for (const [z, x, dd] of [[75 * 200, 0, 170], [300 * 200, 0.4, 120], [940 * 200, -0.3, 170]] as const) {
    const cam = { x, z, height: 1000, fov: 100 };
    const fresh = projectRoad(t02, cam, view, dd);
    const reused = projectRoad(t02, cam, view, dd, pool);
    assert.deepEqual(reused, fresh);
    assert.equal(reused.scanned, pool.scanned);
  }
});
