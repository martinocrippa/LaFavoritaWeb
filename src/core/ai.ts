// Single parametric AI (D150, spec §17.1): pace, aggression, mistakes and weapon use, with the
// rubber banding of the difficulty (§3.3). Deterministic: every random draw goes through state.rng.

import { IDLE, type PlayerInput } from '../input/bindings.ts';
import type { AiParams } from './content.ts';
import { lapLength, segmentAt, surfaceOf } from '../engine/track.ts';
import { COMBAT, PHYSICS, agilityOf, itemById, loopDelta, maxSpeedOf, surfaceGrip, tangible, type RaceState, type Racer } from './state.ts';

const A = COMBAT.ai;

/** Speed cap of an AI racer: pace of the difficulty, corrected by the gap to the leading human. */
export function aiSpeedShare(state: RaceState, r: Racer, p: AiParams): number {
  let lead = -Infinity;
  for (const o of state.racers) if (o.human && !o.finished) lead = Math.max(lead, o.distance);
  if (!Number.isFinite(lead)) return p.pace;
  const gap = (lead - r.distance) / (lapLength(state.track) * A.rubberBandGapShareOfLap);
  // D255: the band acts on small gaps too, both ways (slower ahead of the human, faster behind),
  // but never much above the physics max.
  // Ahead of the human it eases off at least by catchUpShare (author 12/12: a comeback must be possible).
  const band = gap < 0 ? Math.max(p.rubberBand, A.catchUpShare) : p.rubberBand;
  return Math.min(A.rubberBandMaxShare, p.pace * (1 + Math.max(-1, Math.min(1, gap)) * band));
}

export function aiInput(state: RaceState, r: Racer, p: AiParams = state.difficulty.ai): PlayerInput {
  const L = state.track.def.segmentLength;
  const seg = segmentAt(state.track, r.distance);
  const m = r.ai;

  // 1. Racing line: a slow weave, inside of the curve.
  let target = Math.sin(state.time * 0.25 + m.phase) * 0.45 - seg.curve * 0.04;

  // 2. What the AI needs draws it to the next pickup: fuel when low, repair when hurt, a weapon when
  //    the slot is empty.
  const wants = (kind: string) =>
    kind === 'fuel' ? state.difficulty.fuel && r.fuel < r.fuelMax * 0.5
    : kind === 'repair' ? r.life < 60
    : !r.weapon;
  {
    for (const pk of state.pickups) {
      if (pk.respawnT > 0 || !wants(pk.kind)) continue;
      const d = loopDelta(state, pk.segment * L, r.distance);
      if (d > L && d < A.pickupLookAheadSegments * L) { target = pk.offset; break; }
    }
  }

  // 3. Aggression: lean on the racer just ahead.
  let ahead: Racer | null = null;
  let behind: Racer | null = null;
  for (const o of state.racers) {
    if (o === r || !tangible(o)) continue;
    const d = loopDelta(state, o.distance, r.distance);
    if (d > 0 && d < A.attackRangeSegments * L && (!ahead || d < loopDelta(state, ahead.distance, r.distance))) ahead = o;
    if (d < 0 && d > -A.defendRangeSegments * L && (!behind || d > loopDelta(state, behind.distance, r.distance))) behind = o;
  }
  if (ahead && loopDelta(state, ahead.distance, r.distance) < 4 * L) target += (ahead.x - target) * p.aggression * 0.5;

  // 4. Avoid solid and fragile props on the line.
  const n = state.track.segments.length;
  const first = Math.floor(r.distance / L);
  for (let s = first + 1; s <= first + A.lookAheadSegments; s++) {
    for (const ps of state.propsBySegment[((s % n) + n) % n] ?? []) {
      if (!ps.kind || ps.kind === 'animal' || ps.broken) continue;
      if (Math.abs(ps.def.offset - target) < A.avoidWidth) target = ps.def.offset + (target >= ps.def.offset ? 1 : -1) * A.avoidWidth * 1.2;
    }
  }
  // Calm start (author's playtest 11/12, D257): each AI keeps its grid lane, then eases into its line.
  const calm = startCalm(state);
  if (calm > 0) target = m.lane + (target - m.lane) * (1 - calm);
  target = Math.max(-0.85, Math.min(0.85, target));

  // 5. Mistakes: a short wrong steer now and then.
  if (m.mistakeT > 0) m.mistakeT -= 1 / 60;
  else if (calm === 0 && state.rng.next() < p.mistakeRate / 60 / 4) {
    m.mistakeT = A.mistakeSeconds;
    m.mistakeSteer = state.rng.next() < 0.5 ? -1 : 1;
  }
  // On a slippery surface (D269) the AI damps its own slide and leans into the curve ahead of the push.
  const surf = surfaceGrip(PHYSICS, surfaceOf(state.track, seg));
  let aim = (target - r.x) * 3;
  if (surf.slideSeconds) {
    const grip = surf.grip ?? 1;
    const pct = r.speed / PHYSICS.maxSpeed;
    aim += (pct * pct * seg.curve * PHYSICS.centrifugal) / (grip * agilityOf(r)) - (r.slide ?? 0) * A.slideDamping;
  }
  const steer = m.mistakeT > 0 ? m.mistakeSteer : Math.max(-1, Math.min(1, aim));
  const hard = Math.abs(seg.curve) >= A.hardCurve && r.speed > maxSpeedOf(r) * A.hardCurveSpeedShare;

  // 6. Weapons: a decision twice a second, as likely as the difficulty's weapon rate.
  let fireFront = false;
  let fireBack = false;
  m.thinkT -= 1 / 60;
  if (r.weapon && m.thinkT <= 0 && calm === 0) {
    m.thinkT = 0.5;
    if (state.rng.next() < p.weaponRate) {
      const item = itemById(r.weapon);
      // The hay shield is worth having anywhere, the leader most of all (D360).
      if (item?.directions?.includes('self')) fireFront = r.place > 1 || r.weapon === 'cloud' || (r.weapon === 'shield' && !r.shield);
      else if (ahead && Math.abs(ahead.x - r.x) < 0.6) fireFront = true;
      else if (behind) fireBack = true;
    }
  }
  return { ...IDLE, steer, accelerate: !hard, brake: false, fireFront, fireBack };
}

/**
 * How calm the start still is: 1 right after the go, down to 0 over the ease that follows the calm
 * seconds (D257). During it nobody weaves, fires or makes mistakes, and contacts only push.
 */
export function startCalm(state: RaceState): number {
  const c = COMBAT.startCalm;
  if (state.time < c.seconds) return 1;
  return Math.max(0, 1 - (state.time - c.seconds) / c.easeSeconds);
}

/** Speed share of the physics max a racer may reach now (cloud, AI pace). */
export function speedCapShare(state: RaceState, r: Racer): number {
  let share = r.human ? 1 : aiSpeedShare(state, r, state.difficulty.ai);
  if (r.slowT > 0) share *= COMBAT.weapons.cloud.maxSpeedShare;
  return share;
}
