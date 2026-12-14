// Comic entrances and exits (src/ui/pop.ts): brawl faces, hit bubble, STOC!.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { popIn, popOut } from '../src/ui/pop.ts';

test('popIn grows from 0, overshoots, then settles on 1', () => {
  assert.equal(popIn(0, 0.2), 0);
  const peak = Math.max(...Array.from({ length: 20 }, (_, i) => popIn((i / 20) * 0.2, 0.2)));
  assert.ok(peak > 1.05, `bounce over 1 (${peak})`);
  assert.equal(popIn(0.2, 0.2), 1);
  assert.equal(popIn(5, 0.2), 1);
  assert.equal(popIn(0, 0), 1);
});

test('popOut keeps whole until the last seconds, then shrinks and fades to nothing', () => {
  assert.deepEqual(popOut(1, 0.3), { scale: 1, alpha: 1 });
  const mid = popOut(0.15, 0.3);
  assert.ok(mid.alpha > 0.4 && mid.alpha < 0.6);
  assert.ok(mid.scale < 1 && mid.scale > 0.6);
  assert.equal(popOut(0, 0.3).alpha, 0);
});
