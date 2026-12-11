import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rng } from '../src/core/rng.ts';
import { FixedStep } from '../src/core/fixed-step.ts';
import { content, validateContent } from '../src/core/content.ts';

test('rng: same seed gives the same sequence', () => {
  const a = new Rng(42);
  const b = new Rng(42);
  for (let i = 0; i < 1000; i++) assert.equal(a.next(), b.next());
  const c = new Rng(43);
  assert.notEqual(new Rng(42).next(), c.next());
});

test('rng: values stay in range', () => {
  const r = new Rng(7);
  for (let i = 0; i < 10000; i++) {
    const v = r.next();
    assert.ok(v >= 0 && v < 1);
    const n = r.int(12);
    assert.ok(Number.isInteger(n) && n >= 0 && n < 12);
  }
});

test('rng: weighted never picks a zero weight and follows proportions', () => {
  const r = new Rng(1);
  const counts = [0, 0, 0];
  for (let i = 0; i < 30000; i++) counts[r.weighted([1, 0, 3])]!++;
  assert.equal(counts[1], 0);
  const ratio = counts[2]! / counts[0]!;
  assert.ok(ratio > 2.7 && ratio < 3.3, `ratio ${ratio}`);
});

test('rng: shuffle keeps every element', () => {
  const items = ['T01', 'T02', 'T03', 'T04', 'T05'];
  const out = new Rng(9).shuffle(items);
  assert.deepEqual([...out].sort(), items);
});

test('fixed step: simulated time does not depend on the frame rate', () => {
  const run = (frames: number[]) => {
    const fs = new FixedStep();
    let steps = 0;
    for (const dt of frames) fs.advance(dt, () => steps++);
    return { steps, time: fs.time };
  };
  const at60 = run(Array(600).fill(1 / 60));
  const at30 = run(Array(300).fill(1 / 30));
  const jittery = run(Array.from({ length: 400 }, (_, i) => (i % 2 ? 0.01 : 0.04)));
  assert.equal(at60.steps, 600);
  assert.equal(at30.steps, 600);
  assert.ok(Math.abs(jittery.time - 10) < 1 / 60 + 1e-9, `jittery time ${jittery.time}`);
});

test('fixed step: a very long frame is capped instead of spiralling', () => {
  const fs = new FixedStep({ maxSteps: 4 });
  let steps = 0;
  fs.advance(2, () => steps++);
  assert.equal(steps, 4);
  // The backlog is dropped: next normal frame runs one step.
  steps = 0;
  fs.advance(1 / 60, () => steps++);
  assert.ok(steps <= 2);
});

test('content: data respects the frozen 1.0 scope', () => {
  assert.deepEqual(validateContent(content), []);
});

test('content: the validator catches a broken scope', () => {
  const broken = structuredClone(content);
  broken.characters.pop();
  broken.rules.difficulties[2]!.fuel = false;
  const errors = validateContent(broken);
  assert.ok(errors.some((e) => e.includes('expected 12')));
  assert.ok(errors.some((e) => e.includes('fuel')));
});
