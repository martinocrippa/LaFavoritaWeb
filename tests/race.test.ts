import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildTrack, validateTrack, type TrackDef } from '../src/engine/track.ts';
import { content } from '../src/core/content.ts';
import { COMBAT, createRace, lapLabel, stepRace, standings, maxSpeedOf } from '../src/core/race.ts';
import { PHYSICS } from '../src/core/state.ts';
import { FixedStep } from '../src/core/fixed-step.ts';
import { IDLE } from '../src/input/bindings.ts';

const t02 = buildTrack(JSON.parse(readFileSync(new URL('../data/tracks/T02.json', import.meta.url), 'utf8')) as TrackDef);
const full = { ...IDLE, accelerate: true };

function run(seed: number, racers: number, frames: number[]) {
  const state = createRace({ track: t02, characters: content.characters.slice(0, racers), humans: 1, seed });
  const fs = new FixedStep();
  for (const dt of frames) fs.advance(dt, (step) => stepRace(state, [full], step));
  return state;
}

test('race: grid puts every racer behind the line, humans at the back', () => {
  const s = createRace({ track: t02, characters: content.characters.slice(0, 8), humans: 1, seed: 1 });
  assert.ok(s.racers.every((r) => r.distance < 0 && r.lap === 0));
  const human = s.racers.find((r) => r.human)!;
  assert.ok(s.racers.every((r) => r.distance >= human.distance));
});

test('race: nobody moves during the countdown', () => {
  const s = run(1, 8, Array(120).fill(1 / 60));
  assert.ok(s.racers.every((r) => r.speed === 0));
});

test('race: same seed and inputs give the same race at any frame rate', () => {
  const a = run(7, 12, Array(60 * 40).fill(1 / 60));
  const b = run(7, 12, Array(30 * 40).fill(1 / 30));
  assert.deepEqual(a.racers.map((r) => r.distance), b.racers.map((r) => r.distance));
});

test('race: speed is capped by the vehicle speed stat', () => {
  const s = run(3, 8, Array(60 * 30).fill(1 / 60));
  // A boost (pad or drink, author 11/12) lifts the cap by its share, never more.
  for (const r of s.racers) assert.ok(r.speed <= maxSpeedOf(r) * PHYSICS.boost.speedShare + 1e-6);
  const fast = createRace({ track: t02, characters: [content.characters[2]!, content.characters[3]!], humans: 0, seed: 1 }).racers;
  assert.ok(maxSpeedOf(fast[0]!) > maxSpeedOf(fast[1]!), 'Peppino (5) faster than Armando (1)');
});

test('race: AI racers complete three laps of T02 and the standings are ordered', () => {
  const s = createRace({ track: t02, characters: content.characters.slice(0, 8), humans: 0, seed: 5 });
  for (let i = 0; i < 60 * 300 && !s.racers.every((r) => r.finished); i++) stepRace(s, [], 1 / 60);
  assert.ok(s.racers.every((r) => r.finished), 'all AI finished within 5 minutes');
  assert.ok(s.racers.every((r) => r.lap === s.laps + 1));
  const order = standings(s);
  for (let i = 1; i < order.length; i++) assert.ok(order[i]!.finishTime >= order[i - 1]!.finishTime);
  // Spec §5.2: a race lasts about 3–4 minutes; with the migrated prototype values it is shorter (to tune in M2).
  console.log(`  T02, 3 laps, AI winner ${order[0]!.character.name} in ${order[0]!.finishTime.toFixed(1)} s`);
});

test('race: it ends when the last human finishes, without waiting for the AI (D223)', () => {
  const s = createRace({ track: t02, characters: content.characters.slice(0, 8), humans: 1, seed: 2 });
  const human = s.racers.find((r) => r.human)!;
  for (let i = 0; i < 60 * 400 && !human.finished; i++) stepRace(s, [full], 1 / 60);
  assert.ok(human.finished, 'the human finished');
  if (!s.over) stepRace(s, [full], 1 / 60);
  assert.ok(s.over, 'the race is over as soon as the human is in');
  const order = standings(s);
  assert.equal(order.length, 8, 'every racer has a place, finished or not');
});

test('race: T01 Campovecchio is valid, keeps obstacles off the road (D252) and the AI finish three laps', () => {
  const def = JSON.parse(readFileSync(new URL('../data/tracks/T01.json', import.meta.url), 'utf8')) as TrackDef;
  const t01 = buildTrack(def);
  assert.deepEqual(validateTrack(t01), []);
  const kinds = COMBAT.obstacles.byAsset as Record<string, string>;
  for (const p of def.props) {
    if (kinds[p.asset] && kinds[p.asset] !== 'animal') assert.ok(Math.abs(p.offset) >= 1.3, `${p.asset} at ${p.segment} on the road`);
  }
  const s = createRace({ track: t01, characters: content.characters.slice(0, 8), humans: 0, seed: 3 });
  for (let i = 0; i < 60 * 300 && !s.racers.every((r) => r.finished); i++) stepRace(s, [], 1 / 60);
  assert.ok(s.racers.every((r) => r.finished), 'all AI finished within 5 minutes');
  console.log(`  T01, 3 laps, AI winner ${standings(s)[0]!.character.name} in ${standings(s)[0]!.finishTime.toFixed(1)} s`);
});

test('race: on every built track the race lasts what each difficulty asks (D265: about 1:30 for newbie, 2:30–3:30 for crazy)', () => {
  const out: string[] = [];
  for (const id of content.groups.flat()) {
    let def: TrackDef;
    try { def = JSON.parse(readFileSync(new URL(`../data/tracks/${id}.json`, import.meta.url), 'utf8')) as TrackDef; } catch { continue; }
    const track = buildTrack(def);
    for (const difficulty of content.rules.difficulties) {
      const s = createRace({ track, characters: content.characters.slice(0, difficulty.racers), humans: 0, seed: 7, difficulty });
      for (let i = 0; i < 60 * 400 && !s.racers.every((r) => r.finished); i++) stepRace(s, [], 1 / 60);
      const t = standings(s)[0]!.finishTime;
      const [lo, hi] = difficulty.raceSeconds;
      out.push(`${id} ${difficulty.id} ${s.laps} giri ${t.toFixed(0)} s`);
      assert.ok(t >= lo && t <= hi, `${id} ${difficulty.id}: AI winner in ${t.toFixed(1)} s, asks ${lo}–${hi} s`);
    }
  }
  console.log('  ' + out.join(' | '));
});

test('race: on snow the vehicle brakes later and slides into the steering (D269, D314)', () => {
  const def = JSON.parse(readFileSync(new URL('../data/tracks/T02.json', import.meta.url), 'utf8')) as TrackDef;
  const run = (surface: string) => {
    const track = buildTrack({ ...def, surface, props: [], pickups: [] });
    const s = createRace({ track, characters: content.characters.slice(0, 1), humans: 1, seed: 1 });
    const me = s.racers[0]!;
    for (let i = 0; i < 60 * 8; i++) stepRace(s, [full], 1 / 60);
    me.x = 0;
    me.slide = 0;
    const x0 = me.x;
    stepRace(s, [{ ...full, steer: 1 }], 1 / 60);
    const firstStep = me.x - x0;
    const d0 = me.distance;
    for (let i = 0; i < 60 * 5 && me.speed > 0; i++) stepRace(s, [{ ...IDLE, brake: true }], 1 / 60);
    return { firstStep, stop: me.distance - d0 };
  };
  const dirt = run('dirt');
  const snow = run('snow');
  assert.ok(snow.stop > dirt.stop * 1.4, `snow stops in ${snow.stop.toFixed(0)}, dirt in ${dirt.stop.toFixed(0)}`);
  assert.ok(snow.firstStep < dirt.firstStep * 0.5, 'on snow the steering takes a while to bite');
});

test('race: a point-to-point track starts further back on harder difficulties and ends at its finish line (D314)', () => {
  const def = JSON.parse(readFileSync(new URL('../data/tracks/T06.json', import.meta.url), 'utf8')) as TrackDef;
  const track = buildTrack(def);
  assert.deepEqual(validateTrack(track), []);
  const L = def.segmentLength;
  const [newbie, , , crazy] = content.rules.difficulties;
  const a = createRace({ track, characters: content.characters.slice(0, 8), humans: 0, seed: 1, difficulty: newbie });
  const b = createRace({ track, characters: content.characters.slice(0, 8), humans: 0, seed: 1, difficulty: crazy });
  assert.equal(a.linear!.finishZ, def.finish! * L);
  assert.equal(a.linear!.finishZ - a.linear!.startZ, newbie!.laps * def.legSegments! * L);
  assert.equal(b.linear!.finishZ - b.linear!.startZ, crazy!.laps * def.legSegments! * L);
  assert.ok(a.racers.every((r) => r.distance < a.linear!.startZ && r.distance > a.linear!.startZ - 40 * L), 'the grid stands before the start line');
  assert.equal(lapLabel(a, a.racers[0]!, 'GIR'), '0%');
  for (let i = 0; i < 60 * 300 && !a.racers.every((r) => r.finished); i++) stepRace(a, [], 1 / 60);
  assert.ok(a.racers.every((r) => r.finished), 'all finished');
  for (let i = 0; i < 60 * 10; i++) stepRace(a, [], 1 / 60);
  assert.ok(a.racers.every((r) => r.distance < (def.finish! + 200) * L && r.speed === 0), 'after the finish they stop before the road ends');
  assert.equal(lapLabel(a, a.racers[0]!, 'GIR'), '100%');
});

test('race: a speed pad pushes the racer over its top speed for a while, then it fades (author 11/12)', () => {
  const s = createRace({ track: t02, characters: [content.characters[0]!], humans: 1, seed: 1, countdownSeconds: 0 });
  assert.ok(s.boostPads.length > 0, 'T02 has pads on its straights');
  const r = s.racers[0]!;
  const pad = s.boostPads[0]!;
  r.distance = pad.segment * t02.def.segmentLength - 400;
  r.x = pad.x;
  r.speed = maxSpeedOf(r);
  const go = { ...IDLE, accelerate: true };
  let top = 0;
  for (let i = 0; i < 60; i++) {
    stepRace(s, [go], 1 / 60);
    top = Math.max(top, r.speed);
  }
  assert.ok(top > maxSpeedOf(r) * 1.1, `faster than its top speed (${Math.round(top)})`);
  for (let i = 0; i < 60 * 3; i++) stepRace(s, [go], 1 / 60);
  assert.ok(r.speed <= maxSpeedOf(r) + 1e-6, 'back to its top speed after the boost');
});
