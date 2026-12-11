// Race simulation core (pure, fixed step, seeded): grid, driving physics on the data-driven track,
// laps and positions, then weapons, contacts, obstacles, life, fuel and the parametric AI (M2).
// Driving model migrated from prototype/js/race.js (updateRacer), parameters from data/physics.json.

import { boost, padsBySegment, placeBoostPads, stepBoostPads } from './boost.ts';
import { Rng } from './rng.ts';
import { content, type Character, type Difficulty } from './content.ts';
import type { PlayerInput } from '../input/bindings.ts';
import { climbOf, lapLength, segmentAt, startSegmentOf, surfaceOf, wrapZ, type Track } from '../engine/track.ts';
import {
  COMBAT, PHYSICS, agilityOf, surfaceGrip, emit, loopDelta, maxSpeedOf,
  type Physics, type PropState, type RaceState, type Racer,
} from './state.ts';
import { collectPickups, obstacleContacts, racerContacts, stepBurst, stepProjectiles, stepProps, useWeapon } from './combat.ts';
import { aiInput, speedCapShare } from './ai.ts';

export * from './state.ts';
export { aiInput } from './ai.ts';

export interface RaceSetup {
  track: Track;
  characters: Character[];
  humans: number;
  seed: number;
  laps?: number;
  countdownSeconds?: number;
  difficulty?: Difficulty;
}

/** Seconds of driving a full tank gives: a share of the expected race time (spec §8.3). */
export function fuelAutonomy(track: Track, laps: number, pace = 1): number {
  const expected = (laps * lapLength(track)) / (PHYSICS.maxSpeed * pace * COMBAT.fuel.expectedSpeedShare);
  return expected * content.rules.fuel.autonomyShareOfRace;
}

/** Top speed factor of a race (D265): difficulty × the track's group × the track itself (`speedScale`). */
export function paceOf(track: Track, difficulty: Difficulty): number {
  const group = content.groups.findIndex((g) => g.includes(track.def.id));
  return (difficulty.speedScale ?? 1) * (content.pace.speedScale[group] ?? 1) * (track.def.speedScale ?? 1);
}

/** Grid in rows of two: AI in front, humans at the back as in the prototype. */
export function createRace(setup: RaceSetup, physics: Physics = PHYSICS): RaceState {
  const rng = new Rng(setup.seed);
  const L = setup.track.def.segmentLength;
  const n = setup.characters.length;
  const lanes = physics.startGrid.lanes;
  const difficulty = setup.difficulty ?? (content.rules.difficulties[1] as Difficulty);
  const laps = setup.laps ?? difficulty.laps ?? setup.track.def.laps;
  const pace = paceOf(setup.track, difficulty);
  const fuelMax = difficulty.fuel ? fuelAutonomy(setup.track, laps, pace) : Infinity;
  // Point-to-point race: the grid stands before a start line laps legs before the finish (D314).
  const linear = setup.track.def.finish !== undefined
    ? { startZ: startSegmentOf(setup.track, laps) * L, finishZ: setup.track.def.finish * L }
    : null;
  if (linear && linear.startZ < 40 * L) throw new Error(`${setup.track.def.id}: ${laps} legs start before the road`);
  const racers: Racer[] = setup.characters.map((character, i) => {
    const human = i < setup.humans;
    const gridIndex = human ? n - setup.humans + i : i - setup.humans;
    const row = Math.floor(gridIndex / lanes.length); // row 0 is the front of the grid
    return {
      slot: i,
      character,
      human,
      // Rows spaced and set back from the line, so the vehicles ahead show (author 11/12).
      distance: (linear?.startZ ?? 0) - (row * physics.startGrid.rowGapSegments + (physics.startGrid.lineGapSegments ?? 1)) * L,
      x: lanes[gridIndex % lanes.length] as number,
      speed: 0,
      lap: 0,
      finished: false,
      finishTime: 0,
      lapStart: 0,
      bestLap: Infinity,
      place: gridIndex + 1,
      lean: 0,
      pose: 0,
      dir: 0,
      life: content.rules.life.max,
      stun: null,
      stunT: 0,
      protect: 0,
      hitFlash: 0,
      bumpCd: 0,
      obstacleCd: 0,
      weapon: null,
      burst: null,
      fuel: fuelMax,
      fuelMax,
      fuelWait: [],
      slowT: 0,
      blindT: 0,
      jetT: 0,
      boostT: 0,
      pace,
      prevFront: false,
      prevBack: false,
      stats: { attacks: 0, explosions: 0, overtakes: 0, damageTaken: 0, flips: 0 },
      ai: { phase: rng.range(0, Math.PI * 2), lane: lanes[gridIndex % lanes.length] as number, mistakeT: 0, mistakeSteer: 0, thinkT: rng.range(0, 0.5) },
    };
  });
  const kinds = COMBAT.obstacles.byAsset as Record<string, PropState['kind']>;
  const props: PropState[] = setup.track.def.props.map((def) => ({ def, kind: kinds[def.asset] ?? null, broken: false, fleeT: 0, fleeDir: 0 }));
  const propsBySegment: PropState[][] = setup.track.segments.map(() => []);
  for (const p of props) propsBySegment[p.def.segment]?.push(p);
  const boostPads = placeBoostPads(setup.track, linear ? [Math.round(linear.startZ / L)] : []);
  return {
    track: setup.track,
    racers,
    time: 0,
    countdown: setup.countdownSeconds ?? 3,
    countdownTotal: setup.countdownSeconds ?? 3,
    rng,
    laps,
    linear,
    difficulty,
    projectiles: [],
    pickups: setup.track.def.pickups.map((p) => ({ ...p, respawnT: 0 })),
    props,
    propsBySegment,
    boostPads,
    boostAt: padsBySegment(boostPads, setup.track.segments.length),
    events: [],
    finishDeadline: null,
    over: false,
    nextId: 1,
    burstHits: new Map(),
  };
}

const tick = (v: number, dt: number) => (v > 0 ? Math.max(0, v - dt) : v);

export function stepRacer(state: RaceState, r: Racer, input: PlayerInput, dt: number, physics: Physics = PHYSICS): void {
  r.protect = tick(r.protect, dt);
  r.hitFlash = tick(r.hitFlash, dt);
  r.bumpCd = tick(r.bumpCd, dt);
  r.obstacleCd = tick(r.obstacleCd, dt);
  r.slowT = tick(r.slowT, dt);
  r.blindT = tick(r.blindT, dt);
  r.boostT = tick(r.boostT, dt);

  const before = r.distance;
  const seg = segmentAt(state.track, r.distance);
  const pct = r.speed / physics.maxSpeed;

  if (r.jetT > 0) {
    // AgroJet: automatic, invulnerable flight that ends before the finish line (spec §8.2).
    r.jetT = Math.max(0, r.jetT - dt);
    const toFinish = (state.linear ? state.linear.finishZ : (state.laps + 1) * state.track.length) - r.distance;
    if (r.lap >= state.laps && toFinish < COMBAT.weapons.agrojet.finishMarginSegments * state.track.def.segmentLength) r.jetT = 0;
    r.speed = maxSpeedOf(r, physics) * COMBAT.weapons.agrojet.speedShare;
    r.x += (0 - r.x) * Math.min(1, dt * 2);
    r.slide = 0;
    r.pose = 0;
    r.dir = 0;
    r.lean += (0 - r.lean) * Math.min(1, dt * 7);
  } else if (r.stun) {
    r.slide = 0;
    stepStun(state, r, dt);
  } else {
    // Uphill the vehicle slows a little and picks up speed more slowly (D269).
    const climb = climbOf(seg, state.track.def.segmentLength, physics.climb.full);
    // A boost (pad or drink, author 11/12) lifts the top speed and pushes harder.
    const boosted = r.boostT > 0 ? physics.boost.speedShare : 1;
    const max = maxSpeedOf(r, physics) * speedCapShare(state, r) * boosted * (1 - physics.climb.slowShare * climb);
    // Steering needs the vehicle to move, but even slow it turns enough to get back on the road (D255).
    // Off the road it steers more (author 11/12: getting back on was hard).
    const minShare = Math.abs(r.x) > 1 ? physics.offroadSteerShare : physics.steerMinShare;
    const steerShare = r.speed > 0 || input.accelerate ? Math.max(Math.min(pct, 1), minShare) : 0;
    // Road surface (D269, D314): less grip steers less; on a slippery surface the vehicle follows the
    // steering late (it slides), and brakes and slows down later. The push out of the curves stays the same:
    // made stronger too, the sharp curves of T08 could not be held even at full lock.
    const surf = surfaceGrip(physics, surfaceOf(state.track, seg));
    const grip = surf.grip ?? 1;
    // The push out of the curve stops growing at top speed: with a boost (×1.3) it was 1.7 times stronger
    // and threw the player off the road right after a pad (author 11/12).
    const push = Math.min(pct, 1);
    const lateral = input.steer * physics.steerRate * agilityOf(r, physics) * steerShare * grip
      - physics.steerRate * push * push * seg.curve * physics.centrifugal;
    r.slide = surf.slideSeconds ? (r.slide ?? 0) + (lateral - (r.slide ?? 0)) * Math.min(1, dt / surf.slideSeconds) : lateral;
    r.x += r.slide * dt;

    r.gas = input.accelerate ? 1 : input.brake ? -1 : 0;
    if (input.accelerate) r.speed += (physics.maxSpeed / physics.accelerateSeconds) * dt * (1 - physics.climb.accelShare * climb);
    else if (input.brake) r.speed -= (physics.maxSpeed / physics.brakeSeconds) * dt * (surf.brakeShare ?? 1);
    else r.speed -= (physics.maxSpeed / physics.coastSeconds) * dt * (surf.coastShare ?? 1);
    if (r.boostT > 0 && r.speed < max) r.speed = Math.min(max, r.speed + (physics.maxSpeed / physics.boost.accelerateSeconds) * dt);
    // Above the cap (cloud, AI pace) the vehicle slows down progressively instead of snapping.
    // After a boost the extra speed goes quickly, so the push does not carry into the next curve.
    const fade = r.speed > max && r.boostT === 0 && r.speed > maxSpeedOf(r, physics) ? physics.maxSpeed / physics.boost.fadeSeconds : (physics.maxSpeed / physics.coastSeconds) * 2;
    if (r.speed > max) r.speed = Math.max(max, r.speed - fade * dt);

    const offroad = Math.abs(r.x) > 1;
    if (offroad && r.speed > physics.maxSpeed * physics.offroadSpeedShare) r.speed -= (physics.maxSpeed / physics.offroadBrakeSeconds) * dt;
    r.speed = Math.max(0, r.speed);

    // Pose and lean for the renderer (prototype rules).
    // The pose follows the smoothed lean, with separate thresholds to enter and leave each pose: small
    // steering corrections no longer make the sprite jump between poses and mirror back and forth
    // (it flickered). Thresholds from Design's race_drive note: < 0.3 straight, < 0.7 turn1, then turn2.
    const turn = input.steer !== 0 ? input.steer : pct > 0.3 ? Math.sign(seg.curve) * (Math.abs(seg.curve) > 3 ? 0.6 : 0) : 0;
    const slow = r.speed < physics.maxSpeed * 0.004;
    r.lean += ((slow ? 0 : turn) - r.lean) * Math.min(1, dt * 5);
    const a = Math.abs(r.lean);
    if (r.pose === 0 && a > 0.3) r.pose = 1;
    else if (r.pose === 1 && a > 0.7) r.pose = 2;
    else if (r.pose === 2 && a < 0.6) r.pose = 1;
    else if (r.pose === 1 && a < 0.2) r.pose = 0;
    if (slow) r.pose = 0;
    if (r.pose === 0) r.dir = 0;
    else if (r.dir === 0 || (a > 0.3 && Math.sign(r.lean) !== r.dir)) r.dir = r.lean > 0 ? 1 : -1;

    // Weapon: one press fires the whole slot (front or back).
    if (input.fireFront && !r.prevFront) useWeapon(state, r, 1);
    else if (input.fireBack && !r.prevBack) useWeapon(state, r, -1);
    stepFuel(state, r, dt);
  }
  r.prevFront = input.fireFront;
  r.prevBack = input.fireBack;
  r.x = Math.max(-physics.lateralLimit, Math.min(physics.lateralLimit, r.x));
  stepBurst(state, r, dt);

  r.distance += r.speed * dt;
  stepBoostPads(state, r);
  if (state.linear) {
    // Point-to-point (D314): lap 1 from the start line, finished at the finish line; then the racer
    // rolls to a stop well before the road ends.
    const { startZ, finishZ } = state.linear;
    if (r.lap === 0 && r.distance >= startZ) {
      r.lap = 1;
      r.lapStart = state.time;
    }
    if (!r.finished && r.distance >= finishZ) {
      r.lap = state.laps + 1;
      r.finished = true;
      r.finishTime = state.time;
      r.weapon = null;
      r.burst = null;
      emit(state, { type: 'finish', slot: r.slot });
    }
    if (r.finished) r.speed = Math.max(0, r.speed - (physics.maxSpeed / physics.brakeSeconds) * dt * 0.6);
    collectPickups(state, r, before);
    obstacleContacts(state, r, before);
    return;
  }
  // `lap` counts start-line crossings (distance 0, L, 2L...). The grid is behind the line, so the
  // first crossing opens lap 1 and the race ends at crossing laps + 1.
  const len = state.track.length;
  // After the finish the racer drives on, but its laps stop counting (it showed lap 6 of 4).
  if (Math.floor(r.distance / len) > Math.floor(before / len) && !r.finished) {
    r.lap++;
    // A full lap ends at every crossing after the first (the first only leaves the grid).
    if (r.lap >= 2 && !r.finished) r.bestLap = Math.min(r.bestLap, state.time - r.lapStart);
    r.lapStart = state.time;
    if (r.lap > state.laps && !r.finished) {
      r.finished = true;
      r.finishTime = state.time;
      r.weapon = null;
      r.burst = null;
      emit(state, { type: 'finish', slot: r.slot });
    }
  }
  collectPickups(state, r, before);
  obstacleContacts(state, r, before);
}

function stepStun(state: RaceState, r: Racer, dt: number): void {
  r.stunT -= dt;
  if (r.stun === 'boom') {
    r.speed = 0;
    if (r.stunT <= 0) {
      // Respawn in place, on the road, full life and blinking protection (spec §7).
      r.stun = null;
      r.life = content.rules.life.max;
      r.protect = content.rules.life.respawnProtectionSeconds;
      r.x = Math.max(-0.6, Math.min(0.6, r.x));
      emit(state, { type: 'respawn', slot: r.slot });
      // Back in the race with a push (author 12/12: the comeback must be possible).
      boost(state, r, PHYSICS.boost.restartSeconds);
    }
    return;
  }
  r.speed = Math.max(0, r.speed - (PHYSICS.maxSpeed / 0.8) * dt);
  if (r.stun === 'flip') {
    if (r.stunT <= 0) {
      r.stun = null;
      boost(state, r, PHYSICS.boost.restartSeconds);
    }
    return;
  }
  // Out of fuel: wait for the racers that were just behind to pass, never longer than a cap.
  const passed = r.fuelWait.every((s) => {
    const o = state.racers[s];
    return !o || o.finished || o.distance > r.distance;
  });
  if ((r.stunT <= 0 && passed) || r.stunT < -content.rules.fuel.outOfFuelStopSeconds * 1.5) {
    r.stun = null;
    r.fuel = r.fuelMax;
    r.fuelWait = [];
    emit(state, { type: 'refuel', slot: r.slot });
  }
}

function stepFuel(state: RaceState, r: Racer, dt: number): void {
  if (!state.difficulty.fuel || r.finished || r.speed <= 0) return;
  r.fuel -= dt;
  if (r.fuel > 0) return;
  r.fuel = 0;
  r.stun = 'fuel';
  r.stunT = content.rules.fuel.outOfFuelStopSeconds;
  // The racers right behind, if close enough to pass during the stop (spec §8.3, "when possible").
  const L = state.track.def.segmentLength;
  r.fuelWait = state.racers
    .filter((o) => o !== r && !o.finished && o.distance < r.distance && r.distance - o.distance < 60 * L)
    .sort((a, b) => b.distance - a.distance)
    .slice(0, content.rules.fuel.positionsLost)
    .map((o) => o.slot);
  emit(state, { type: 'fuelOut', slot: r.slot });
}

/** Advances the whole race by one fixed step. `inputs[slot]` is used for human racers. */
export function stepRace(state: RaceState, inputs: (PlayerInput | undefined)[], dt: number): void {
  if (state.countdown > 0) {
    state.countdown = Math.max(0, state.countdown - dt);
    return;
  }
  state.time += dt;
  for (const r of state.racers) {
    // Finished racers keep driving on their own and no longer interfere (spec §5.2).
    const input = r.finished || !r.human ? aiInput(state, r) : (inputs[r.slot] ?? aiInput(state, r));
    stepRacer(state, r, input, dt);
  }
  stepProjectiles(state, dt);
  racerContacts(state);
  stepProps(state, dt);
  updatePlaces(state);

  const first = state.racers.find((r) => r.finished);
  if (first && state.finishDeadline === null) state.finishDeadline = state.time + content.rules.race.finishGraceSeconds;
  // The race ends when the last human finishes (author, D223): nobody waits for the AI, whose places
  // are taken from where they are. Without humans (demo, tests) it ends when everyone has finished.
  // The grace period of spec §5.2 stays as a limit, so a human left behind does not hold the race.
  const humans = state.racers.filter((r) => r.human);
  const done = humans.length > 0 ? humans.every((r) => r.finished) : state.racers.every((r) => r.finished);
  if (!state.over && (done || (state.finishDeadline !== null && state.time >= state.finishDeadline))) state.over = true;
}

function updatePlaces(state: RaceState): void {
  standings(state).forEach((r, i) => {
    const place = i + 1;
    if (r.place !== place && state.time > 0.5) {
      if (place < r.place) {
        r.stats.overtakes += r.place - place;
        emit(state, { type: 'overtake', slot: r.slot });
      } else emit(state, { type: 'overtaken', slot: r.slot });
    }
    r.place = place;
  });
}

/** Combat points of a race (spec §5: at most 3): one every combatHitsPerPoint weapon hits landed. */
export function combatPoints(r: Racer): number {
  const p = content.rules.points;
  return Math.min(p.combatMaxPerRace, Math.floor(r.stats.attacks / p.combatHitsPerPoint));
}

/** Race order: finished racers by time, then the others by distance (also after the grace period). */
export function standings(state: RaceState): Racer[] {
  return state.racers.slice().sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    return b.distance - a.distance;
  });
}

/** Lap counter text: "GIR 2/4" on a circuit, the share of the course done on a point-to-point race (D314). */
export function lapLabel(state: RaceState, r: Racer, lapWord: string): string {
  if (state.linear) {
    const { startZ, finishZ } = state.linear;
    const done = r.finished ? 1 : Math.max(0, Math.min(0.99, (r.distance - startZ) / (finishZ - startZ)));
    return `${Math.floor(done * 100)}%`;
  }
  return `${lapWord} ${Math.min(Math.max(r.lap, 1), state.laps)}/${state.laps}`;
}

/** Position of a racer along the lap, in [0, length). */
export function lapZ(state: RaceState, r: Racer): number {
  return wrapZ(state.track, r.distance);
}

/** Drains the events of the last steps (HUD, effects, audio read them once per frame). */
export function drainEvents(state: RaceState): RaceState['events'] {
  const out = state.events;
  state.events = [];
  return out;
}
