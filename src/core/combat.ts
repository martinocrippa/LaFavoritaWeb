// Weapons, pickups, contacts and obstacles (master spec §7–§8, D142–D146). Pure, deterministic.
// Values come from data/items.json (catalogue, damages, rarities) and data/combat.json (behaviour).

import { content } from './content.ts';
import { boost } from './boost.ts';
import {
  COMBAT, PHYSICS, damage, emit, flip, itemById, loopDelta, maxSpeedOf, shielded, tangible,
  type Projectile, type RaceState, type Racer,
} from './state.ts';

type WeaponTuning = {
  shots?: number; intervalSeconds?: number; speedShare?: number; lifeSeconds?: number;
  spread?: number; hitWidth?: number; slowShare?: number; homing?: number; radiusSegments?: number; radiusWidth?: number;
};
const W = COMBAT.weapons as Record<string, WeaponTuning>;

// ---------------------------------------------------------------------------------------------
// Pickups

/** Position band for rarities: 0 head, 1 middle, 2 tail (D144: who is behind finds better items). */
export function positionBand(place: number, racers: number): 0 | 1 | 2 {
  if (racers <= 1) return 0;
  const share = (place - 1) / (racers - 1);
  return share < 1 / 3 ? 0 : share < 2 / 3 ? 1 : 2;
}

export function rollWeapon(state: RaceState, r: Racer): string {
  const weapons = content.items.filter((i) => i.slot === 'weapon');
  const band = positionBand(r.place, state.racers.length);
  const i = state.rng.weighted(weapons.map((w) => w.weights?.[band] ?? 0));
  return (weapons[i] ?? weapons[0]!).id;
}

/**
 * A weapon box may hold a repair instead (author's playtest 11/12, D258): the more life is missing,
 * the likelier, and more so at the back of the field.
 */
export function rollsRepair(state: RaceState, r: Racer): boolean {
  const band = positionBand(r.place, state.racers.length);
  const missing = 1 - r.life / content.rules.life.max;
  const repair = (COMBAT.pickups.surpriseRepair[band] ?? 0) * Math.max(0, missing);
  if (repair <= 0) return false;
  const weapons = content.items.filter((i) => i.slot === 'weapon').reduce((t, w) => t + (w.weights?.[band] ?? 0), 0);
  return state.rng.next() < repair / (repair + weapons);
}

/** Pickups the racer drove over between `before` and its current distance. */
export function collectPickups(state: RaceState, r: Racer, before: number): void {
  if (!tangible(r) || r.stun) return;
  const L = state.track.def.segmentLength;
  const width = COMBAT.pickups.hitWidth;
  for (const p of state.pickups) {
    if (p.respawnT > 0 || Math.abs(r.x - p.offset) > width) continue;
    if (p.kind === 'fuel' && !state.difficulty.fuel) continue;
    const pz = p.segment * L + L / 2;
    if (!(loopDelta(state, before, pz) < 0 && loopDelta(state, r.distance, pz) >= 0)) continue;
    if (p.kind === 'weapon' && !r.weapon && !r.burst && rollsRepair(state, r)) {
      r.life = Math.min(content.rules.life.max, r.life + content.rules.life.repairAmount);
      emit(state, { type: 'repair', slot: r.slot });
      p.respawnT = COMBAT.pickups.respawnSeconds;
      emit(state, { type: 'pickup', slot: r.slot, item: 'repair' });
      continue;
    }
    if (p.kind === 'weapon') {
      if (r.weapon || r.burst) continue; // slot taken: the box stays for someone else (D142)
      r.weapon = rollWeapon(state, r);
    } else if (p.kind === 'repair') {
      r.life = Math.min(content.rules.life.max, r.life + content.rules.life.repairAmount);
      emit(state, { type: 'repair', slot: r.slot });
    } else {
      r.fuel = r.fuelMax;
      emit(state, { type: 'refuel', slot: r.slot });
    }
    p.respawnT = COMBAT.pickups.respawnSeconds;
    emit(state, { type: 'pickup', slot: r.slot, item: p.kind === 'weapon' ? (r.weapon ?? undefined) : p.kind });
  }
}

// ---------------------------------------------------------------------------------------------
// Using the weapon

/** Fires the weapon in the slot: `front` or `back`; items used on oneself ignore the direction. */
export function useWeapon(state: RaceState, r: Racer, dir: 1 | -1): void {
  const id = r.weapon;
  if (!id || r.stun || r.finished || r.burst) return;
  const item = itemById(id);
  if (!item) return;
  r.weapon = null;
  emit(state, { type: 'fire', slot: r.slot, item: id, x: r.x, z: r.distance });
  if (item.directions?.includes('self')) {
    if (id === 'cloud') {
      for (const o of state.racers) if (o !== r && !o.finished) o.slowT = item.slowSeconds ?? 5;
      emit(state, { type: 'cloud', slot: r.slot });
    } else if (id === 'agrojet') {
      r.jetT = item.flightSeconds ?? 4;
      r.stun = null;
      emit(state, { type: 'jet', slot: r.slot });
    } else if (id === 'drink') {
      // The drink (author 11/12, choice B): the same push as a pad, longer.
      boost(state, r, PHYSICS.boost.drinkSeconds, id);
    } else if (id === 'shield') {
      // The hay shield (INT-133, D360): on until it takes a hit.
      r.shield = true;
      emit(state, { type: 'shield', slot: r.slot });
    }
    return;
  }
  r.burst = { item: id, dir, left: W[id]?.shots ?? 1, t: 0, id: state.nextId++ };
}

/** Spawns the shots of a burst over time (corn and apples are volleys consumed with one press). */
export function stepBurst(state: RaceState, r: Racer, dt: number): void {
  const b = r.burst;
  if (!b) return;
  b.t -= dt;
  const tune = W[b.item] ?? {};
  while (b.left > 0 && b.t <= 0) {
    b.left--;
    b.t += tune.intervalSeconds ?? 0;
    spawnShot(state, r, b.item, b.dir, b.id, tune);
  }
  if (b.left <= 0) r.burst = null;
}

function spawnShot(state: RaceState, r: Racer, item: string, dir: 1 | -1, burst: number, tune: WeaponTuning): void {
  const L = state.track.def.segmentLength;
  const spread = tune.spread ?? 0;
  const p: Projectile = {
    id: state.nextId++,
    item,
    owner: r.slot,
    burst,
    z: r.distance + dir * L * 0.8,
    x: r.x + (spread ? state.rng.range(-spread, spread) : 0),
    // Thrown back too, never left lying on the road (author's rule 11/12: the only things to crash
    // into are the other vehicles and the props beside the road).
    v: r.speed + dir * (tune.speedShare ?? 0.8) * PHYSICS.maxSpeed,
    life: tune.lifeSeconds ?? 1.5,
  };
  state.projectiles.push(p);
}

// ---------------------------------------------------------------------------------------------
// Projectiles

export function stepProjectiles(state: RaceState, dt: number): void {
  const hitBy = state.burstHits; // burst id → racers already hit (one damage per volley)
  const L = state.track.def.segmentLength;
  const reach = L * COMBAT.racerBox.projectileReachSegments;
  for (const p of state.projectiles) {
    p.z += p.v * dt;
    p.life -= dt;
    const tune = W[p.item] ?? {};
    if (p.item === 'hen' && tune.homing) {
      // The hen flaps towards the nearest racer ahead of it.
      let best: Racer | null = null;
      let bestD = L * 8;
      for (const o of state.racers) {
        if (o.slot === p.owner || !tangible(o)) continue;
        const d = loopDelta(state, o.distance, p.z);
        if (d > 0 && d < bestD) { best = o; bestD = d; }
      }
      if (best) p.x += Math.max(-1, Math.min(1, best.x - p.x)) * tune.homing * dt;
    }
    for (const o of state.racers) {
      if (p.life <= 0) break;
      if (!tangible(o)) continue;
      if (o.slot === p.owner) continue;
      if (Math.abs(loopDelta(state, o.distance, p.z)) > reach || Math.abs(o.x - p.x) > (tune.hitWidth ?? 0.35)) continue;
      const seen = hitBy.get(p.burst) ?? new Set<number>();
      if (seen.has(o.slot)) continue;
      seen.add(o.slot);
      hitBy.set(p.burst, seen);
      p.life = 0;
      hitRacer(state, p, o);
    }
    if (p.life <= 0 && p.item === 'barrel' && !hitBy.get(p.burst)?.size) explode(state, p);
  }
  const alive = state.projectiles.filter((p) => p.life > 0);
  if (alive.length !== state.projectiles.length) {
    const bursts = new Set(alive.map((p) => p.burst));
    for (const r of state.racers) if (r.burst) bursts.add(r.burst.id);
    for (const id of [...hitBy.keys()]) if (!bursts.has(id)) hitBy.delete(id);
  }
  state.projectiles = alive;
}

function hitRacer(state: RaceState, p: Projectile, o: Racer): void {
  const owner = state.racers[p.owner] ?? null;
  const item = itemById(p.item);
  const tune = W[p.item] ?? {};
  if (p.item === 'barrel') {
    explode(state, p);
    return;
  }
  // A shielded racer is not slowed or blinded either: the shield takes the whole hit (D360).
  const guarded = shielded(o, p.item);
  damage(state, o, item?.damage ?? 0, owner, p.item);
  if (guarded) return;
  o.speed *= tune.slowShare ?? 1;
  if (item?.canFlip) flip(state, o, owner, p.item);
  if (item?.blindSeconds) o.blindT = item.blindSeconds;
}

/** Barrel: area explosion, slapstick (spec §8.2). */
function explode(state: RaceState, p: Projectile): void {
  const L = state.track.def.segmentLength;
  const tune = W.barrel ?? {};
  const owner = state.racers[p.owner] ?? null;
  const dmg = itemById('barrel')?.damage ?? 40;
  emit(state, { type: 'explosion', slot: p.owner, item: 'barrel', z: p.z, x: p.x });
  for (const o of state.racers) {
    if (!tangible(o) || o === owner) continue;
    if (Math.abs(loopDelta(state, o.distance, p.z)) > (tune.radiusSegments ?? 3) * L) continue;
    if (Math.abs(o.x - p.x) > (tune.radiusWidth ?? 0.9)) continue;
    const guarded = shielded(o, 'barrel');
    damage(state, o, dmg, owner, 'barrel');
    if (!guarded) o.speed *= tune.slowShare ?? 0.2;
  }
}

// ---------------------------------------------------------------------------------------------
// Contacts between racers (common collision box, D145)

export function racerContacts(state: RaceState): void {
  const L = state.track.def.segmentLength;
  const box = COMBAT.racerBox;
  const bump = COMBAT.bump;
  const rs = state.racers;
  for (let i = 0; i < rs.length; i++) {
    const a = rs[i]!;
    if (!tangible(a) || a.protect > 0) continue;
    for (let j = i + 1; j < rs.length; j++) {
      const b = rs[j]!;
      if (!tangible(b) || b.protect > 0 || (a.bumpCd > 0 && b.bumpCd > 0)) continue;
      const dz = loopDelta(state, a.distance, b.distance);
      if (Math.abs(dz) > L * box.lengthSegments || Math.abs(a.x - b.x) > box.width) continue;
      const ra = a.character.stats.robustness;
      const rb = b.character.stats.robustness;
      // The lighter vehicle moves more.
      const side = a.x < b.x ? -1 : 1;
      a.x += side * bump.push * (2 * rb) / (ra + rb);
      b.x -= side * bump.push * (2 * ra) / (ra + rb);
      // Side by side they only push each other apart (overtaking with contact works); a rear-end
      // slows the one behind to a share of the front one's speed and costs both a little life.
      // In the calm start (D257) contacts only push: the whole field is packed on the grid.
      const calm = state.time < COMBAT.startCalm.seconds;
      a.bumpCd = b.bumpCd = bump.cooldownSeconds;
      // The event says which kind of contact, for the effects (D258): `side`, or `rear` on the one
      // that brakes, with the one in front as `other`.
      if (calm) {
        emit(state, { type: 'bump', slot: a.slot, other: b.slot, item: 'side', x: (a.x + b.x) / 2, z: (a.distance + b.distance) / 2 });
        continue;
      }
      if (Math.abs(dz) >= L * bump.sideSegments) {
        const [front, rear] = dz > 0 ? [a, b] : [b, a];
        rear.speed = Math.min(rear.speed, front.speed * bump.slowShare);
        damage(state, a, bump.damage, b, undefined, 'bump');
        damage(state, b, bump.damage, a, undefined, 'bump');
        emit(state, { type: 'bump', slot: rear.slot, other: front.slot, item: 'rear', x: rear.x, z: rear.distance });
      } else emit(state, { type: 'bump', slot: a.slot, other: b.slot, item: 'side', x: (a.x + b.x) / 2, z: (a.distance + b.distance) / 2 });
      // A strong side hit at speed can roll the much lighter vehicle over.
      const [strong, weak] = ra >= rb ? [a, b] : [b, a];
      if (Math.abs(ra - rb) >= bump.flipRobustnessGap && Math.abs(dz) < L * 0.5 && strong.speed > maxSpeedOf(strong) * bump.flipSpeedShare) flip(state, weak, strong, 'bump');
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Environment obstacles: soft, solid, fragile; animals run away (spec §8.4)

export function obstacleContacts(state: RaceState, r: Racer, before: number): void {
  if (!tangible(r) || r.stun || r.protect > 0) return;
  const L = state.track.def.segmentLength;
  const n = state.track.segments.length;
  const o = COMBAT.obstacles;
  const first = Math.floor(before / L);
  const last = Math.floor(r.distance / L);
  for (let s = first; s <= last + 2; s++) {
    const list = state.propsBySegment[((s % n) + n) % n];
    if (!list) continue;
    for (const p of list) {
      if (!p.kind || p.broken) continue;
      if (p.kind === 'animal') {
        if (p.fleeT === 0 && Math.abs(r.x - p.def.offset) < 1.2) {
          p.fleeT = 1e-6;
          p.fleeDir = p.def.offset >= r.x ? 1 : -1;
          emit(state, { type: 'flee', slot: r.slot, item: p.def.asset, x: p.def.offset, z: p.def.segment * L });
        }
        continue;
      }
      if (s > last || r.obstacleCd > 0 || Math.abs(r.x - p.def.offset) > o.hitWidth) continue;
      const pct = r.speed / PHYSICS.maxSpeed;
      r.obstacleCd = o.cooldownSeconds;
      if (p.kind === 'soft') {
        r.speed *= o.soft.speedShare;
      } else if (p.kind === 'fragile') {
        p.broken = true;
        r.speed *= o.fragile.speedShare;
        damage(state, r, o.fragile.damage, null, undefined, 'obstacle');
        emit(state, { type: 'break', slot: r.slot, item: p.def.asset, x: p.def.offset, z: p.def.segment * L });
      } else {
        damage(state, r, o.solid.damage, null, undefined, 'obstacle');
        if (pct > o.solid.flipAboveSpeedShare) flip(state, r, null, 'obstacle');
        r.speed *= o.solid.speedShare;
        // Stopped dead without rolling over: it sets off again with a push (author 12/12, comeback).
        if (!r.stun) boost(state, r, PHYSICS.boost.restartSeconds);
      }
      // Bounced back towards the road, clear of the prop: never stuck against it (D255).
      if (p.kind !== 'fragile') {
        r.x = p.def.offset - Math.sign(p.def.offset || 1) * (o.hitWidth + o.bounceWidth);
        r.slide = 0;
      }
      emit(state, { type: 'obstacle', slot: r.slot, item: p.def.asset, x: p.def.offset, z: p.def.segment * L });
      return;
    }
  }
}

export function stepProps(state: RaceState, dt: number): void {
  for (const p of state.props) if (p.fleeT > 0 && p.fleeT < COMBAT.obstacles.animal.fleeSeconds) p.fleeT += dt;
  for (const p of state.pickups) if (p.respawnT > 0) p.respawnT -= dt;
}
