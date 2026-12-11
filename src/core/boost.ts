// Speed boosts (author 11/12): pads on the road put by the straights, and the drink from the weapon box.
// Both give the same push for a few seconds: a higher top speed and a stronger acceleration.
import type { Track } from '../engine/track.ts';
import { emit, PHYSICS, type RaceState, type Racer } from './state.ts';

export interface BoostPad {
  /** First segment of the pad; it covers boost.padSegments segments. */
  segment: number;
  /** Centre across the road (-1..1). */
  x: number;
}

const B = PHYSICS.boost;

/**
 * Pads of a track: the track's own list when it has one, else one at the start of every long straight,
 * spaced out, away from the start and finish lines, the weapon boxes, rivers and other road surfaces.
 */
export function placeBoostPads(track: Track, avoid: number[] = []): BoostPad[] {
  const own = track.def.boosts;
  if (own) return own.map(([segment, x]) => ({ segment, x }));
  const segs = track.segments;
  const n = segs.length;
  const near = new Set<number>();
  const keep = (at: number, before: number, after: number) => {
    for (let i = at - before; i <= at + after; i++) near.add(((i % n) + n) % n);
  };
  for (const s of track.def.startSegments) keep(s, B.keepAwaySegments, B.afterStartSegments);
  if (track.def.finish !== undefined) keep(track.def.finish, B.keepAwaySegments, B.keepAwaySegments);
  for (const s of avoid) keep(s, B.keepAwaySegments, B.afterStartSegments);
  for (const p of track.def.pickups) keep(p.segment, 4, 4);
  const plain = (i: number) => {
    const s = segs[i];
    return !!s && Math.abs(s.curve) < B.maxCurve && !s.water && !s.surface && !near.has(i);
  };
  const pads: BoostPad[] = [];
  let run = 0;
  let last = -Infinity;
  // A linear track ends with its run-out: no pads after the finish.
  const end = track.def.finish ?? n;
  for (let i = 0; i < end; i++) {
    run = plain(i) ? run + 1 : 0;
    // The pad lies at the start of a straight long enough to spend the push on it (else the vehicle
    // reaches the next curve too fast and leaves the road).
    if (run === B.straightSegments && i - last >= B.spacingSegments) {
      pads.push({ segment: i - B.straightSegments + 4, x: B.lanes[pads.length % B.lanes.length] as number });
      last = i;
    }
  }
  return pads;
}

/** Pads by the segments they cover, for the step and the renderer. */
export function padsBySegment(pads: BoostPad[], segments: number): Map<number, BoostPad> {
  const m = new Map<number, BoostPad>();
  for (const p of pads) for (let k = 0; k < B.padSegments; k++) m.set((p.segment + k) % segments, p);
  return m;
}

/** Starts or renews a boost of this many seconds. */
export function boost(state: RaceState, r: Racer, seconds: number, item?: string): void {
  const fresh = r.boostT < seconds * 0.8;
  r.boostT = Math.max(r.boostT, seconds);
  if (fresh) emit(state, { type: 'boost', slot: r.slot, item });
}

/** A racer on a pad (not flying, not stopped) gets its push. */
export function stepBoostPads(state: RaceState, r: Racer): void {
  if (r.jetT > 0 || r.stun || r.finished) return;
  const n = state.track.segments.length;
  const seg = Math.floor(r.distance / state.track.def.segmentLength);
  const pad = state.boostAt.get(((seg % n) + n) % n);
  if (pad && Math.abs(r.x - pad.x) < B.padHalfWidth) boost(state, r, B.seconds);
}
