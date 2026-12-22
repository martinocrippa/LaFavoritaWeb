import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildTrack, type TrackDef } from '../src/engine/track.ts';
import { content, type Difficulty } from '../src/core/content.ts';
import { combatPoints, createRace, damage, drainEvents, stepRace, standings, type RaceState, type Racer } from '../src/core/race.ts';
import { collectPickups, positionBand, rollWeapon, useWeapon } from '../src/core/combat.ts';
import { IDLE } from '../src/input/bindings.ts';

const t02def = JSON.parse(readFileSync(new URL('../data/tracks/T02.json', import.meta.url), 'utf8')) as TrackDef;
const t02 = buildTrack(t02def);
const L = t02def.segmentLength;
const diff = (id: string) => content.rules.difficulties.find((d) => d.id === id) as Difficulty;
const byId = (id: string) => content.characters.find((c) => c.id === id)!;

/** A race already started, racers placed by hand on a straight stretch. */
function scene(ids: string[], setup: (rs: Racer[]) => void = () => {}, difficulty = diff('normal')): RaceState {
  const s = createRace({ track: t02, characters: ids.map(byId), humans: ids.length, seed: 9, countdownSeconds: 0, difficulty });
  s.racers.forEach((r, i) => { r.distance = 20 * L + i * 3 * L; r.x = 0; r.speed = 0; });
  setup(s.racers);
  return s;
}
const idle = (s: RaceState) => s.racers.map(() => IDLE);
function run(s: RaceState, seconds: number, inputs = idle(s)) {
  for (let i = 0; i < Math.round(seconds * 60); i++) stepRace(s, inputs, 1 / 60);
}

test('combat: robustness softens damage (D145)', () => {
  const s = scene(['P01', 'P04']);
  const weak = s.racers.find((r) => r.character.stats.robustness === 1) ?? s.racers[0]!;
  const tough = [...s.racers].sort((a, b) => b.character.stats.robustness - a.character.stats.robustness)[0]!;
  const a = damage(s, weak, 20, null);
  const b = damage(s, tough, 20, null);
  assert.ok(a >= b, `robustness ${weak.character.stats.robustness} took ${a}, robustness ${tough.character.stats.robustness} took ${b}`);
});

test('combat: zero life explodes, stops ~2 s, respawns full with protection (spec §7)', () => {
  const s = scene(['P01']);
  const r = s.racers[0]!;
  damage(s, r, 500, null);
  assert.equal(r.stun, 'boom');
  assert.equal(r.life, 0);
  run(s, 1);
  assert.equal(r.stun, 'boom');
  assert.equal(r.speed, 0);
  run(s, 1.1);
  assert.equal(r.stun, null);
  assert.equal(r.life, content.rules.life.max);
  assert.ok(r.protect > 1.5);
  assert.equal(damage(s, r, 30, null), 0, 'protected');
  assert.ok(drainEvents(s).some((e) => e.type === 'respawn'));
});

test('combat: one weapon slot, the box stays when the slot is full (D142)', () => {
  const s = scene(['P01', 'P02']);
  const [a, b] = s.racers as [Racer, Racer];
  const box = s.pickups.find((p) => p.kind === 'weapon')!;
  const z = box.segment * L + L / 2;
  a.weapon = 'corn';
  a.x = box.offset;
  a.distance = z + 10;
  collectPickups(s, a, z - 10);
  assert.equal(a.weapon, 'corn');
  assert.equal(box.respawnT, 0, 'box not consumed');
  b.x = box.offset;
  b.distance = z + 10;
  collectPickups(s, b, z - 10);
  assert.ok(b.weapon, 'empty slot takes the box');
  assert.ok(box.respawnT > 0);
});

test('combat: rarities favour who is behind; AgroJet never for the leader (D144)', () => {
  assert.equal(positionBand(1, 8), 0);
  assert.equal(positionBand(8, 8), 2);
  const s = scene(['P01', 'P02', 'P03', 'P04', 'P05', 'P06', 'P07', 'P08']);
  const r = s.racers[0]!;
  const count = (place: number) => {
    r.place = place;
    const n: Record<string, number> = {};
    for (let i = 0; i < 4000; i++) { const w = rollWeapon(s, r); n[w] = (n[w] ?? 0) + 1; }
    return n;
  };
  const head = count(1);
  const tail = count(8);
  assert.equal(head.agrojet ?? 0, 0);
  assert.ok((tail.agrojet ?? 0) > 0);
  assert.ok((tail.cloud ?? 0) > (head.cloud ?? 0));
});

test('combat: a corn volley is one press and damages a target once (spec §8.1)', () => {
  const s = scene(['P01', 'P02'], ([a, b]) => { b!.distance = a!.distance + 4 * L; a!.speed = 2000; b!.speed = 6000; });
  const [a, b] = s.racers as [Racer, Racer];
  a.weapon = 'corn';
  useWeapon(s, a, 1);
  assert.equal(a.weapon, null);
  run(s, 1.5);
  const scale = content.robustnessDamageScale[String(b.character.stats.robustness)] ?? 1;
  assert.equal(b.life, content.rules.life.max - Math.round(15 * scale));
  assert.equal(a.stats.attacks, 1);
});

test('combat: the cloud slows every opponent, never the user', () => {
  const s = scene(['P01', 'P02', 'P03']);
  const [a, b, c] = s.racers as [Racer, Racer, Racer];
  a.weapon = 'cloud';
  useWeapon(s, a, 1);
  assert.equal(a.slowT, 0);
  assert.ok(b.slowT > 4 && c.slowT > 4);
});

test('combat: a bale rolls the target over for about 2 seconds', () => {
  const s = scene(['P01', 'P02'], ([a, b]) => { b!.distance = a!.distance + 3 * L; b!.speed = 2000; a!.speed = 6000; });
  const [a, b] = s.racers as [Racer, Racer];
  a.weapon = 'bale';
  useWeapon(s, a, 1);
  run(s, 0.6);
  assert.equal(b.stun, 'flip');
  run(s, 2);
  assert.equal(b.stun, null);
});

test('combat: the hay shield takes one bale, no roll, no damage, then breaks (INT-133, D360)', () => {
  const s = scene(['P01', 'P02'], ([a, b]) => { b!.distance = a!.distance + 3 * L; b!.speed = 2000; a!.speed = 6000; });
  const [a, b] = s.racers as [Racer, Racer];
  b.weapon = 'shield';
  useWeapon(s, b, 1);
  assert.equal(b.shield, true);
  assert.equal(b.weapon, null);
  drainEvents(s);
  a.weapon = 'bale';
  useWeapon(s, a, 1);
  run(s, 0.6);
  assert.equal(b.stun, null, 'no roll');
  assert.equal(b.life, content.rules.life.max, 'no damage');
  assert.equal(b.shield, false, 'broken');
  const events = drainEvents(s);
  assert.equal(events.filter((e) => e.type === 'parry' && e.slot === b.slot).length, 1, 'one parry');
  assert.ok(!events.some((e) => e.type === 'hit' && e.slot === b.slot));
  // Once broken, the next hit goes through.
  run(s, 1);
  assert.ok(damage(s, b, 20, a, 'corn') > 0);
});

test('combat: the hay shield ignores bumps and the cloud, and stops obstacles (D360, author 22/12)', () => {
  const s = scene(['P01', 'P02']);
  const [a, b] = s.racers as [Racer, Racer];
  b.shield = true;
  assert.ok(damage(s, b, 5, a, undefined, 'bump') > 0, 'a bump gets through');
  assert.equal(b.shield, true, 'and the shield stays');
  a.weapon = 'cloud';
  useWeapon(s, a, 1);
  assert.ok(b.slowT > 4, 'the cloud slows a shielded racer too');
  assert.equal(b.shield, true);
  assert.equal(damage(s, b, 30, null, undefined, 'obstacle'), 0, 'an obstacle is parried');
  assert.equal(b.shield, false);
  assert.equal(damage(s, b, 30, null, undefined, 'obstacle'), 0, 'nothing else while it breaks');
  run(s, 1);
  assert.ok(damage(s, b, 30, null, undefined, 'obstacle') > 0);
});

test('combat: a barrel thrown behind explodes on the racer that follows, and nothing stays on the road', () => {
  const s = scene(['P01', 'P02'], ([a, b]) => { b!.distance = a!.distance - 8 * L; b!.speed = 9000; });
  const [a, b] = s.racers as [Racer, Racer];
  a.weapon = 'barrel';
  useWeapon(s, a, -1);
  run(s, 2, [IDLE, { ...IDLE, accelerate: true }]);
  assert.ok(b.life < content.rules.life.max);
  assert.ok(drainEvents(s).some((e) => e.type === 'explosion'));
  // Author's rule 11/12: no weapon is left lying on the road.
  for (const w of ['bale', 'hen', 'barrel', 'apples', 'corn']) {
    a.weapon = w;
    a.burst = null;
    useWeapon(s, a, -1);
    run(s, 5, [IDLE, IDLE]);
    assert.equal(s.projectiles.length, 0, w);
  }
});

test('combat: solid props hurt and stop, fragile ones break (spec §8.4)', () => {
  const s = scene(['P01']);
  const r = s.racers[0]!;
  const solid = s.props.find((p) => p.kind === 'solid' && Math.abs(p.def.offset) < 2)!;
  r.distance = solid.def.segment * L - 30;
  r.x = solid.def.offset;
  r.speed = 4000;
  run(s, 0.2, [{ ...IDLE, accelerate: true }]);
  assert.ok(r.life < content.rules.life.max);
  const fragile = s.props.find((p) => p.kind === 'fragile' && Math.abs(p.def.offset) < 2)!;
  r.stun = null;
  r.protect = 0;
  r.obstacleCd = 0;
  r.distance = fragile.def.segment * L - 30;
  r.x = fragile.def.offset;
  r.speed = 4000;
  run(s, 0.2, [{ ...IDLE, accelerate: true }]);
  assert.ok(fragile.broken);
});

test('combat: out of fuel stops the racer and the tank comes back full (Hard, spec §8.3)', () => {
  const s = scene(['P01', 'P02', 'P03'], ([a, b, c]) => {
    a!.distance = 100 * L; b!.distance = 99 * L; c!.distance = 98 * L;
  }, diff('hard'));
  const [a] = s.racers as [Racer];
  assert.ok(Number.isFinite(a.fuelMax) && a.fuelMax > 10);
  a.fuel = 0.05;
  a.speed = 5000;
  run(s, 0.1, [{ ...IDLE, accelerate: true }, { ...IDLE, accelerate: true }, { ...IDLE, accelerate: true }]);
  assert.equal(a.stun, 'fuel');
  assert.deepEqual([...a.fuelWait].sort(), [1, 2]);
  run(s, 8, [IDLE, { ...IDLE, accelerate: true }, { ...IDLE, accelerate: true }]);
  assert.equal(a.stun, null);
  assert.equal(a.fuel > a.fuelMax - 1, true);
  assert.ok(standings(s).indexOf(a) >= 2, 'lost two positions');
});

test('combat: no fuel outside Hard and Crazy', () => {
  const s = scene(['P01']);
  assert.equal(s.racers[0]!.fuelMax, Infinity);
});

test('race: the others get 30 seconds after the winner, then the race is over (spec §5.2)', () => {
  const s = scene(['P01', 'P02']);
  const [a, b] = s.racers as [Racer, Racer];
  a.lap = s.laps;
  a.distance = (s.laps + 1) * t02.length - 5;
  a.speed = 3000;
  b.lap = 1;
  run(s, 0.1, [{ ...IDLE, accelerate: true }, IDLE]);
  assert.ok(a.finished);
  assert.ok(s.finishDeadline !== null);
  run(s, 29);
  assert.equal(s.over, false);
  run(s, 1.2);
  assert.equal(s.over, true);
  assert.equal(standings(s)[0], a);
});

test('race: a Crazy race with 12 AI racers, weapons and contacts ends, deterministically', () => {
  const go = () => {
    const s = createRace({ track: t02, characters: content.characters, humans: 0, seed: 11, difficulty: diff('crazy') });
    const seen = new Set<string>();
    for (let i = 0; i < 60 * 400 && !s.over; i++) {
      stepRace(s, [], 1 / 60);
      for (const e of drainEvents(s)) seen.add(e.type);
    }
    return { s, seen };
  };
  const { s, seen } = go();
  assert.ok(s.over, 'race over within 400 s');
  for (const t of ['pickup', 'fire', 'hit', 'finish']) assert.ok(seen.has(t), `event ${t} happened`);
  const again = go().s;
  assert.deepEqual(again.racers.map((r) => r.distance), s.racers.map((r) => r.distance));
  console.log(`  Crazy, 12 AI: ${[...seen].sort().join(', ')}`);
});

test('combat points: one every few weapon hits, at most the spec maximum', () => {
  const s = createRace({ track: t02, characters: content.characters.slice(0, 2), humans: 0, seed: 3, countdownSeconds: 0, difficulty: diff('normal') });
  const r = s.racers[0]!;
  const p = content.rules.points;
  r.stats.attacks = p.combatHitsPerPoint - 1;
  assert.equal(combatPoints(r), 0);
  r.stats.attacks = p.combatHitsPerPoint;
  assert.equal(combatPoints(r), 1);
  r.stats.attacks = 100;
  assert.equal(combatPoints(r), p.combatMaxPerRace);
});

test('combat: no obstacle stands on the road, in any track (author\'s rule 11/12)', async () => {
  const { readdirSync } = await import('node:fs');
  const o = JSON.parse(readFileSync(new URL('../data/combat.json', import.meta.url), 'utf8')).obstacles;
  const kinds: Record<string, string> = o.byAsset;
  assert.ok(kinds, 'obstacle kinds in combat.json');
  for (const f of readdirSync(new URL('../data/tracks/', import.meta.url))) {
    const t = JSON.parse(readFileSync(new URL(`../data/tracks/${f}`, import.meta.url), 'utf8')) as TrackDef;
    for (const p of t.props ?? []) {
      const kind = kinds[p.asset];
      if (!kind || kind === 'animal') continue;
      assert.ok(Math.abs(p.offset) - o.hitWidth >= 1, `${f}: ${p.asset} at segment ${p.segment} is on the road (offset ${p.offset})`);
    }
  }
});

test('combat: stopped against a cypress, the driver steers back onto the road (D255)', () => {
  const s = scene(['P01']);
  // Without speed pads: this is about steering back, a pad on the way would push the vehicle across.
  s.boostAt.clear();
  const r = s.racers[0]!;
  const solid = s.props.find((p) => p.kind === 'solid' && p.def.offset > 0)!;
  r.distance = solid.def.segment * L - 30;
  r.x = 2.2;
  r.speed = 2000;
  const back = { ...IDLE, accelerate: true, steer: -1 };
  run(s, 0.3, [back]);
  assert.ok(r.x < solid.def.offset - 0.3, 'bounced off the cypress');
  // Steering until the road is under the wheels (held to full lock for long, it crosses the road).
  for (let t = 0; t < 3 && Math.abs(r.x) > 1; t += 0.1) run(s, 0.1, [back]);
  assert.ok(Math.abs(r.x) <= 1, `back on the road (x ${r.x.toFixed(2)})`);
  assert.equal(r.stun, null);
});

test('combat: the AI eases off ahead of the human and pushes behind, within limits (D255)', async () => {
  const { aiSpeedShare } = await import('../src/core/ai.ts');
  const s = createRace({ track: t02, characters: ['P01', 'P02', 'P03'].map(byId), humans: 1, seed: 3, countdownSeconds: 0, difficulty: diff('normal') });
  const [human, ahead, behind] = s.racers as [Racer, Racer, Racer];
  const lap = s.track.length;
  human.distance = lap;
  ahead.distance = lap + lap * 0.1;
  behind.distance = lap - lap * 0.1;
  const pace = s.difficulty.ai.pace;
  assert.ok(aiSpeedShare(s, ahead, s.difficulty.ai) < pace * 0.9, 'slower when ahead');
  const push = aiSpeedShare(s, behind, s.difficulty.ai);
  assert.ok(push > 1 && push <= 1.02, `faster than the human when behind, capped (${push.toFixed(3)})`);
});

test('combat: calm start, nobody is hurt in the first seconds on a packed grid (D257)', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const s = createRace({ track: t02, characters: content.characters.slice(0, 12), humans: 1, seed, countdownSeconds: 0, difficulty: diff('crazy') });
    const full = { ...IDLE, accelerate: true };
    run(s, 4.9, [full]);
    assert.ok(s.racers.every((r) => r.life === content.rules.life.max && !r.stun), `seed ${seed}`);
    assert.ok(s.projectiles.length === 0);
  }
});

test('combat: weapon boxes sometimes repair, more when badly hurt, never at full life (D258)', async () => {
  const { rollsRepair } = await import('../src/core/combat.ts');
  const s = createRace({ track: t02, characters: content.characters.slice(0, 8), humans: 1, seed: 7, countdownSeconds: 0, difficulty: diff('normal') });
  const r = s.racers[0]!;
  r.place = 8;
  const share = (life: number) => {
    r.life = life;
    let n = 0;
    for (let i = 0; i < 2000; i++) if (rollsRepair(s, r)) n++;
    return n / 2000;
  };
  assert.equal(share(content.rules.life.max), 0);
  const half = share(content.rules.life.max / 2);
  const low = share(content.rules.life.max * 0.1);
  assert.ok(half > 0.05 && low > half, `half ${half}, low ${low}`);
});
