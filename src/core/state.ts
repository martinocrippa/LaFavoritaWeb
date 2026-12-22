// Race state shared by the simulation modules (race, combat, ai). Pure data and small helpers:
// no rendering, no DOM, every random draw through state.rng (deterministic races).

import type { BoostPad } from './boost.ts';
import physicsJson from '../../data/physics.json' with { type: 'json' };
import combatJson from '../../data/combat.json' with { type: 'json' };
import { content, type Character, type Difficulty, type Item } from './content.ts';
import type { Rng } from './rng.ts';
import type { PickupDef, PropDef, Track } from '../engine/track.ts';

export type Physics = typeof physicsJson;
export const PHYSICS: Physics = physicsJson;
export type Combat = typeof combatJson;
export const COMBAT: Combat = combatJson;

export type ObstacleKind = 'soft' | 'solid' | 'fragile' | 'animal';
export type StunKind = 'flip' | 'boom' | 'fuel';

/** Counters for the end-of-race awards and the combat points (spec §5.3). */
export interface RacerStats {
  attacks: number;
  explosions: number;
  overtakes: number;
  damageTaken: number;
  flips: number;
}

export interface AiMemory {
  phase: number;
  /** Lateral position on the grid: kept through the calm start (D257). */
  lane: number;
  mistakeT: number;
  mistakeSteer: number;
  thinkT: number;
}

export interface Burst {
  item: string;
  dir: 1 | -1;
  left: number;
  t: number;
  id: number;
}

export interface Racer {
  slot: number;
  character: Character;
  human: boolean;
  /** Distance travelled since the start line (not wrapped). */
  distance: number;
  /** Lateral speed kept on a slippery surface (half-widths per second, D269). */
  slide?: number;
  /** Lateral position in road half-widths. */
  x: number;
  speed: number;
  /** Start-line crossings: 0 on the grid, 1 during lap 1, laps + 1 when finished. */
  lap: number;
  finished: boolean;
  finishTime: number;
  /** Race time of the last start-line crossing, and the best full lap so far (Infinity: none yet). */
  lapStart: number;
  bestLap: number;
  /** Current race position, 1 = leading. */
  place: number;
  /** Visual state for the renderer: steering lean (-1..1) and pose (0 straight, 1 light, 2 hard). */
  lean: number;
  pose: 0 | 1 | 2;
  dir: -1 | 0 | 1;

  life: number;
  /** Stopped after a flip, an explosion or an empty tank; `stunT` counts down. */
  stun: StunKind | null;
  stunT: number;
  /** Seconds of respawn protection (blinking, no damage). */
  protect: number;
  /** Seconds since the last hit, counting down, for the HUD portrait and the flash. */
  hitFlash: number;
  bumpCd: number;
  obstacleCd: number;
  /** The single weapon slot (item id) or null (D142). */
  weapon: string | null;
  burst: Burst | null;
  /** Seconds of driving left in the tank (Hard/Crazy only). */
  fuel: number;
  fuelMax: number;
  /** Racers that must overtake before an out-of-fuel stop ends (spec §8.3). */
  fuelWait: number[];
  slowT: number;
  blindT: number;
  jetT: number;
  /** Hay shield on (INT-133, D360): it takes the next hit that is not a bump. */
  shield: boolean;
  /** Seconds of the shield breaking after it took a hit: nothing else gets through meanwhile. */
  shieldT: number;
  /** Seconds of speed boost left: a pad on the road or the drink (author 11/12). */
  boostT: number;
  /** Top speed factor of this race: difficulty × track group × track (D265). */
  pace: number;
  prevFront: boolean;
  prevBack: boolean;
  /** Pedal this frame for the engine's revs: 1 gas, 0 coasting, -1 brake (D269). */
  gas?: number;
  stats: RacerStats;
  ai: AiMemory;
}

export interface Projectile {
  id: number;
  item: string;
  owner: number;
  burst: number;
  z: number;
  x: number;
  v: number;
  life: number;
}

export interface PickupState extends PickupDef {
  respawnT: number;
}

export interface PropState {
  def: PropDef;
  kind: ObstacleKind | null;
  broken: boolean;
  /** Animals: seconds since they started running away (0 = idle). */
  fleeT: number;
  fleeDir: number;
}

export type RaceEventType =
  | 'pickup' | 'fire' | 'hit' | 'bump' | 'flip' | 'boom' | 'respawn' | 'obstacle' | 'break' | 'flee'
  | 'fuelOut' | 'refuel' | 'repair' | 'overtake' | 'overtaken' | 'finish' | 'explosion' | 'cloud' | 'jet' | 'boost'
  | 'shield' | 'parry';

export interface RaceEvent {
  type: RaceEventType;
  slot: number;
  other?: number;
  item?: string;
  z?: number;
  x?: number;
}

export interface RaceState {
  track: Track;
  racers: Racer[];
  time: number;
  countdown: number;
  /** Length of the countdown at the start, seconds (start light and titles). */
  countdownTotal: number;
  rng: Rng;
  laps: number;
  /** Point-to-point race (D314): world z of the start and of the finish line; null on a circuit. */
  linear: { startZ: number; finishZ: number } | null;
  difficulty: Difficulty;
  projectiles: Projectile[];
  pickups: PickupState[];
  props: PropState[];
  /** Props per segment index, for collision scans. */
  propsBySegment: PropState[][];
  /** Speed pads on the road (author 11/12), and the pad covering each segment. */
  boostPads: BoostPad[];
  boostAt: Map<number, BoostPad>;
  /** Events of the steps since the last drain: read by HUD, effects and audio, then cleared. */
  events: RaceEvent[];
  /** Set when the first racer finishes: the others have finishGraceSeconds (spec §5.2). */
  finishDeadline: number | null;
  over: boolean;
  nextId: number;
  /** Burst id → racers already hit by that volley (one damage per volley). */
  burstHits: Map<number, Set<number>>;
}

export function emit(state: RaceState, e: RaceEvent): void {
  state.events.push(e);
}

/** Signed distance from b to a along the loop, in (-length/2, length/2]. */
export function loopDelta(state: RaceState, a: number, b: number): number {
  const l = state.track.length;
  let d = (a - b) % l;
  if (d > l / 2) d -= l;
  else if (d <= -l / 2) d += l;
  return d;
}

function statScale(table: number[], stat: number): number {
  return table[Math.min(5, Math.max(1, stat)) - 1] ?? 1;
}

export function maxSpeedOf(r: Racer, physics: Physics = PHYSICS): number {
  return physics.maxSpeed * statScale(physics.statScale.speed, r.character.stats.speed) * (r.pace ?? 1);
}

export interface SurfaceGrip {
  grip?: number;
  slideSeconds?: number;
  brakeShare?: number;
  coastShare?: number;
}
/** Grip of a road surface from data/physics.json (unknown surfaces behave like dirt). */
export function surfaceGrip(physics: Physics, name: string): SurfaceGrip {
  return (physics.surfaces as Record<string, SurfaceGrip | undefined>)[name] ?? {};
}

export function agilityOf(r: Racer, physics: Physics = PHYSICS): number {
  return statScale(physics.statScale.agility, r.character.stats.agility);
}

export function itemById(id: string): Item | undefined {
  return content.items.find((i) => i.id === id);
}

/** A racer that takes part in contacts: finished racers watch without interfering (spec §5.2). */
export function tangible(r: Racer): boolean {
  return !r.finished && r.stun !== 'boom' && r.jetT <= 0;
}

/**
 * Damage through robustness (D145); explosion at zero life (spec §7). Returns the damage applied.
 * `cause` says what did it, for the player's HUD (D349): the weapon by default, else 'bump' or
 * 'obstacle'; it rides on the hit event and, at zero life, on the explosion.
 */
export function damage(state: RaceState, r: Racer, amount: number, by: Racer | null, item?: string, cause: string | undefined = item): number {
  if (amount <= 0 || r.protect > 0 || r.finished || r.stun === 'boom' || r.jetT > 0) return 0;
  if (parried(state, r, by, cause)) return 0;
  const scale = content.robustnessDamageScale[String(r.character.stats.robustness)] ?? 1;
  const dealt = Math.min(r.life, Math.round(amount * scale));
  r.life -= dealt;
  r.hitFlash = COMBAT.hitFlashSeconds;
  r.stats.damageTaken += dealt;
  if (by && by !== r && item) by.stats.attacks++; // weapon hits only, not bumps
  emit(state, { type: 'hit', slot: r.slot, other: by?.slot, item: cause, x: r.x, z: r.distance });
  if (r.life <= 0) {
    r.life = 0;
    r.stun = 'boom';
    r.stunT = content.rules.life.explosionStopSeconds;
    r.speed = 0;
    r.burst = null;
    if (by && by !== r) by.stats.explosions++;
    emit(state, { type: 'boom', slot: r.slot, other: by?.slot, item: cause, x: r.x, z: r.distance });
  }
  return dealt;
}

/** True while the hay shield covers `r` against a hit of `cause`: on or breaking (INT-133, D360). */
export function shielded(r: Racer, cause: string | undefined): boolean {
  return cause !== 'bump' && (r.shield || r.shieldT > 0);
}

/**
 * The hay shield takes the hit (INT-133, D360, author 22/12): any hit but a bump between vehicles,
 * which are frequent and light. The first one breaks it; while it breaks nothing else gets through.
 */
function parried(state: RaceState, r: Racer, by: Racer | null, cause: string | undefined): boolean {
  if (!shielded(r, cause)) return false;
  if (r.shield) {
    r.shield = false;
    r.shieldT = COMBAT.shield.breakSeconds;
    emit(state, { type: 'parry', slot: r.slot, other: by?.slot, item: cause, x: r.x, z: r.distance });
  }
  return true;
}

/** Rollover: about two seconds without control (spec §7). */
export function flip(state: RaceState, r: Racer, by: Racer | null, cause?: string): void {
  if (r.stun || r.protect > 0 || r.finished || r.jetT > 0) return;
  if (parried(state, r, by, cause)) return;
  r.stun = 'flip';
  r.stunT = content.rules.life.flipStopSeconds;
  r.stats.flips++;
  emit(state, { type: 'flip', slot: r.slot, other: by?.slot, item: cause, x: r.x, z: r.distance });
}
