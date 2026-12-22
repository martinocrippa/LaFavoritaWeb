// Shared effects library in the world (spec §11.10): explosions, impacts, sparks, debris, smoke and
// dust, anchored to a track position and drawn by every view. Fed by the simulation events; purely
// visual, so it may use Math.random and the real frame time.

import renderJson from '../../data/render.json' with { type: 'json' };
import { maxSpeedOf, type RaceEvent, type RaceState, type Racer } from '../core/race.ts';
import { segmentAt } from '../engine/track.ts';

export interface Fx {
  asset: string;
  z: number;
  x: number;
  /** Height above the road, world units. */
  lift: number;
  rise: number;
  height: number;
  grow: number;
  spin: number;
  rotation: number;
  t: number;
  life: number;
  /** Slot of the racer the effect moves with (hits, explosions, bumps): racers cover many segments
   *  in the effect's lifetime, and an effect left on the spot showed far behind the one it belonged to. */
  follow?: number;
  /** Offsets from the followed racer. */
  dz: number;
  dx: number;
  /** Sideways speed (road half-widths per second, slowed by the air), pull down on `rise`, and a
   *  sway from side to side (half-widths): the hen's feathers swirl and float down (D269). */
  vx?: number;
  gravity?: number;
  sway?: number;
  phase?: number;
  /** Coming down, the feather rocks from side to side by this angle (radians) instead of spinning. */
  rock?: number;
  /** Comic pop (STOC!): grows in with a bounce, drawn whole over the player's own vehicle. */
  pop?: boolean;
}

/** Design's effect drawings by kind (INT-063, D269): one of the variants at random, so they do not repeat. */
const n = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix}_${i + 1}`);
const KIND = {
  side: n('lf_fx_hit_side', 3),
  rear: n('lf_fx_hit_rear', 3),
  crash: n('lf_fx_crash', 3),
  wood: n('lf_fx_break_wood', 2),
  straw: n('lf_fx_break_straw', 2),
  stone: n('lf_fx_break_stone', 2),
  feathers: n('lf_fx_animal_feathers', 2),
  wool: n('lf_fx_animal_wool', 2),
  rollover: n('lf_fx_rollover', 2),
  skid: n('lf_fx_skid_smoke', 3),
  smokeDark: n('lf_fx_engine_smoke_dark', 2),
  smokeLight: n('lf_fx_engine_smoke_light', 2),
};
const pick = (list: string[]) => list[Math.floor(Math.random() * list.length)] as string;
/** What a broken or hit thing is made of, for its debris. */
function material(asset: string | undefined): string[] {
  if (!asset) return KIND.wood;
  if (/bale|straw|maize/.test(asset)) return KIND.straw;
  if (/rock|boulder|stone|wall|terrace|trough|maesta|santella/.test(asset)) return KIND.stone;
  return KIND.wood;
}

const H = renderJson.fxWorldHeight;
/** Hen hit (D269): feathers in the whirl, their upward push, pull down, top fall speed, sideways spread,
 *  air drag, sway and its frequency, size (world units), life (s), puff size (share of an impact), rocking
 *  angle while they flutter down (radians). */
const HEN_BURST = { feathers: 18, rise: 1600, gravity: 2600, fallSpeed: 170, spread: 0.9, drag: 2.2, sway: 0.16, swayHz: 1.1, size: 130, life: 3.2, puff: 0.7, rock: 0.9 };
/** Design's STOC! for the hits of an opponent (INT-119); shown only when the drawings are there. */
export const STOC_ASSETS = n('lf_fx_stoc', 2);
const STOC = renderJson.stoc;
export const FX_ASSETS = [...Object.values(KIND).flat(), ...STOC_ASSETS, 'lf_fx_explosion', 'lf_fx_impact', 'lf_fx_sparks', 'lf_fx_debris_wood', 'lf_fx_smoke_dark', 'lf_fx_smoke_light', 'lf_fx_dust', 'lf_fx_feather_white', 'lf_fx_feather_chestnut', 'lf_fx_feather_light', 'lf_fx_offroad_grass', 'lf_fx_offroad_mud', 'lf_fx_snow', 'lf_fx_splash'];
/** Off-road spray by verge terrain (INT-025). */
const SPRAY: Record<string, string> = { dust: 'lf_fx_dust', sand: 'lf_fx_dust', gravel: 'lf_fx_dust', grass: 'lf_fx_offroad_grass', mud: 'lf_fx_offroad_mud', snow: 'lf_fx_snow', water: 'lf_fx_splash' };
const SPRAY_EVERY = 0.12;
/** Only racers this close to a human player spray (nobody sees the others). */
const SPRAY_NEAR_SEGMENTS = 40;
const MAX_FX = 96;
const SKID = renderJson.skid;


/** A piece of tyre mark on the road, from (z0, x0) to (z1, x1) (track distance, lateral position). */
export interface SkidMark {
  z0: number;
  x0: number;
  z1: number;
  x1: number;
  t: number;
}

/**
 * How much a racer is near drifting (0 = not at all, 1 = fully): fast, steering hard on a real curve,
 * on the road (author 11/12, D259). Purely visual.
 */
export function skidOf(race: RaceState, r: Racer): number {
  if (r.stun || r.jetT > 0 || Math.abs(r.x) > 1 || r.pose === 0) return 0;
  const pct = r.speed / maxSpeedOf(r);
  const curve = Math.abs(segmentAt(race.track, r.distance).curve);
  if (pct < SKID.minSpeedShare || curve < SKID.minCurve) return 0;
  // A light turn skids a little, full lock more (author 12/12: "qualche sgommatina in curva").
  return Math.min(1, (pct - SKID.minSpeedShare) / (1 - SKID.minSpeedShare) + 0.4) * Math.min(1, curve / (SKID.minCurve * 2)) * (r.pose === 2 ? 1 : 0.6);
}

export class FxWorld {
  readonly list: Fx[] = [];
  readonly marks: SkidMark[] = [];
  /** Last mark point of each racer while it skids (null = not skidding). */
  private lastMark = new Map<number, { z: number; x: number } | null>();
  /** Seconds of wheel spin left after a boost starts, per racer slot (author 12/12). */
  private burn = new Map<number, number>();
  /** Race time of the last STOC! over each player. */
  private stocAt = new Map<number, number>();
  private skidSmokeT = 0;
  private skidMarkT = 0;
  private smokeT = 0;
  private sprayT = 0;

  private add(f: Partial<Fx> & { asset: string; z: number; x: number; height: number; life: number }): void {
    if (this.list.length >= MAX_FX) this.list.shift();
    this.list.push({ lift: 0, rise: 0, grow: 0, spin: 0, rotation: 0, t: 0, dz: 0, dx: 0, ...f });
  }

  /** STOC! over a human player hit by an opponent: on the side contact either may be the one hit, on a
   *  rear-end the one in front; at most one every STOC.cooldown seconds per player. */
  private stoc(race: RaceState, e: RaceEvent, r: Racer | undefined): void {
    const o = e.other !== undefined ? race.racers[e.other] : undefined;
    const hit = e.item === 'rear' ? [o] : [r, o];
    for (const v of hit) {
      if (!v?.human || (this.stocAt.get(v.slot) ?? -Infinity) > race.time - STOC.cooldown) continue;
      this.stocAt.set(v.slot, race.time);
      this.add({ asset: pick(STOC_ASSETS), z: v.distance - 1, x: v.x, lift: STOC.lift, height: STOC.height, life: STOC.life, pop: true, follow: v.slot, dz: -1, dx: 0 });
    }
  }

  /** Turns the simulation events of this frame into effects. */
  feed(race: RaceState, events: RaceEvent[]): void {
    for (const e of events) {
      const r = race.racers[e.slot];
      const z = e.z ?? r?.distance ?? 0;
      const x = e.x ?? r?.x ?? 0;
      // Effects on a racer move with it.
      const on = r ? { follow: r.slot, dz: z - r.distance, dx: x - r.x } : {};
      switch (e.type) {
        case 'boom':
          this.add({ asset: 'lf_fx_explosion', z, x, height: H.explosion, life: 0.7, grow: 0.6, ...on });
          this.add({ asset: pick(KIND.smokeDark), z, x, lift: 300, rise: 900, height: H.smoke, life: 1.6, grow: 0.8, ...on });
          break;
        case 'boost':
          // A puff of sparks and light smoke from behind the vehicle when the push starts (author 11/12).
          this.add({ asset: 'lf_fx_sparks', z, x, lift: 150, height: H.sparks, life: 0.5, grow: 0.6, ...on, dz: -120 });
          this.add({ asset: 'lf_fx_smoke_light', z, x, lift: 200, rise: 400, height: H.smoke, life: 0.9, grow: 0.8, ...on, dz: -160 });
          // The wheels spin as the push starts: black marks and tyre smoke for a moment (author 12/12).
          if (e.slot !== undefined) this.burn.set(e.slot, SKID.burnSeconds);
          break;
        case 'explosion':
          // The barrel's blast stays where the barrel burst (it is not on a racer).
          // Big and long enough to be seen ahead even when nobody is caught in it (author 11/12).
          this.add({ asset: 'lf_fx_explosion', z, x, height: H.explosion * 1.7, life: 1.1, grow: 0.8 });
          this.add({ asset: pick(KIND.smokeDark), z, x, lift: 400, rise: 1100, height: H.smoke * 1.6, life: 2.2, grow: 1 });
          this.add({ asset: 'lf_fx_debris_wood', z, x, lift: 200, rise: 700, height: H.debris, life: 1.0, grow: 0.3, spin: 6 });
          break;
        case 'hit':
          if (e.item === 'hen') {
            // The hen bursts (author 11/12, D269): a puff, then a whirl of feathers that fly up and out,
            // spin, and float down swaying.
            const B = HEN_BURST;
            this.add({ asset: 'lf_fx_explosion', z, x, lift: 300, height: H.impact * B.puff, life: 0.45, grow: 0.7, ...on });
            this.add({ asset: pick(KIND.feathers), z, x, lift: 400, rise: 200, height: H.debris, life: 0.9, grow: 0.8, ...on });
            for (let i = 0; i < B.feathers; i++) {
              const a = (i / B.feathers) * Math.PI * 2 + Math.random() * 0.4;
              this.add({
                asset: pick(['lf_fx_feather_white', 'lf_fx_feather_chestnut', 'lf_fx_feather_light']),
                z, x, lift: 350 + Math.random() * 400, rise: B.rise * (0.6 + Math.random() * 0.8), gravity: B.gravity,
                height: B.size * (0.7 + Math.random() * 0.6), life: B.life * (0.8 + Math.random() * 0.4),
                spin: (Math.random() - 0.5) * 12, vx: Math.cos(a) * B.spread, sway: B.sway * (0.5 + Math.random()), phase: Math.random() * 6,
                rock: B.rock * (0.6 + Math.random() * 0.6),
                ...on,
              });
            }
          } else if (e.other !== undefined && e.item && e.item !== 'bump' && e.item !== 'obstacle') {
            this.add({ asset: 'lf_fx_impact', z, x, lift: 500, height: H.impact, life: 0.5, grow: 0.6, ...on });
            this.add({ asset: 'lf_fx_sparks', z, x, lift: 700, rise: 400, height: H.sparks, life: 0.4, grow: 0.5, spin: 3, ...on });
          }
          break;
        case 'bump':
          this.stoc(race, e, r);
          // Contacts must be seen (author's playtest 11/12, D258): a comic impact star with sparks
          // where the two vehicles touch; on a rear-end also the skid of the one that brakes.
          if (e.item !== 'rear') {
            // Side contact: a star on the flank of each vehicle, towards the other, a little nearer
            // than the vehicle so it is drawn over it (in the middle the player's own vehicle hid it).
            const o = e.other !== undefined ? race.racers[e.other] : undefined;
            for (const [v, w] of [[r, o], [o, r]] as const) {
              if (!v || !w) continue;
              const dx = (w.x >= v.x ? 1 : -1) * 0.15 * v.character.scale;
              this.add({ asset: pick(KIND.side), z: v.distance - 1, x: v.x + dx, lift: 300, height: H.impact * 0.5, life: 0.5, grow: 0.4, follow: v.slot, dz: -1, dx });
            }
            break;
          }
          {
            // Rear-end: the star on the back of the one hit, drawn over it.
            const front = e.other !== undefined ? race.racers[e.other] : undefined;
            const at = front ?? r;
            if (at) {
              this.add({ asset: pick(KIND.rear), z: at.distance - 1, x: at.x, lift: 250, height: H.impact * 0.55, life: 0.45, grow: 0.4, follow: at.slot, dz: -1, dx: 0 });
            }
          }
          if (e.item === 'rear' && r) {
            for (const side of [-1, 1]) {
              this.add({ asset: pick(KIND.skid), z: r.distance - 1, x: r.x + side * 0.22, lift: 80, rise: 250, height: H.smoke * 0.5, life: 0.6, grow: 0.7, follow: r.slot, dz: -1, dx: side * 0.22 });
            }
          }
          break;
        case 'break':
          this.add({ asset: pick(material(e.item)), z, x, lift: 200, rise: 600, height: H.debris, life: 0.6, spin: 2 });
          break;
        case 'obstacle': {
          // Against something solid a crash; against straw or maize its bits fly.
          const soft = /bale|straw|maize/.test(e.item ?? '');
          this.add({ asset: soft ? pick(KIND.straw) : pick(KIND.crash), z, x, lift: 200, height: soft ? H.debris : H.impact * 0.7, life: 0.55, grow: 0.5 });
          break;
        }
        case 'flee':
          // Animals run off leaving feathers or wool behind; the deer of T11 a cloud of dust (D318).
          if (/deer/.test(e.item ?? '')) this.add({ asset: 'lf_fx_dust', z, x, lift: 100, rise: 120, height: H.dust, life: 0.8, grow: 0.7 });
          else this.add({ asset: pick(/sheep/.test(e.item ?? '') ? KIND.wool : KIND.feathers), z, x, lift: 250, rise: 300, height: H.debris * 0.8, life: 0.9, grow: 0.4 });
          break;
        case 'flip':
          this.add({ asset: pick(KIND.rollover), z, x, height: H.dust * 1.3, life: 0.8, grow: 0.6, ...on });
          break;
        case 'fuelOut':
          this.add({ asset: pick(KIND.smokeLight), z, x, lift: 400, rise: 500, height: H.smoke, life: 1.2, grow: 0.5, ...on });
          break;
        default:
      }
    }
  }

  step(race: RaceState, dt: number): void {
    // Exploded vehicles keep smoking until they come back.
    this.smokeT -= dt;
    if (this.smokeT <= 0) {
      this.smokeT = 0.25;
      for (const r of race.racers) {
        if (r.stun === 'boom') this.add({ asset: pick(KIND.smokeDark), z: r.distance, x: r.x, lift: 500, rise: 1200, height: H.smoke * 0.8, life: 1.2, grow: 0.9 });
      }
    }
    // Off the road: spray from both rear wheels, by the verge terrain.
    this.sprayT -= dt;
    if (this.sprayT <= 0) {
      this.sprayT = SPRAY_EVERY;
      const asset = SPRAY[race.track.def.verge ?? 'dust'] ?? 'lf_fx_dust';
      const near = SPRAY_NEAR_SEGMENTS * race.track.def.segmentLength;
      const humans = race.racers.filter((r) => r.human);
      for (const r of race.racers) {
        if (Math.abs(r.x) <= 1 || r.speed <= 0 || r.stun || r.jetT > 0) continue;
        if (!humans.some((h) => Math.abs(h.distance - r.distance) < near)) continue;
        for (const side of [-1, 1]) {
          this.add({ asset, z: r.distance - 1, x: r.x + side * 0.24 * r.character.scale, lift: 180, rise: 500, height: H.dust * 0.7, life: 0.5, grow: 0.6, spin: side * 1.5 });
        }
      }
    }
    this.stepSkids(race, dt);
    for (const f of this.list) {
      const r = f.follow === undefined ? undefined : race.racers[f.follow];
      if (r) {
        f.z = r.distance + f.dz;
        f.x = r.x + f.dx;
      }
      f.t += dt;
      f.lift += f.rise * dt;
      if (f.rock && f.rise <= 0) {
        // Falling: it flutters like a leaf, tilting with its sway.
        const target = Math.sin(f.t * HEN_BURST.swayHz * Math.PI * 2 + (f.phase ?? 0)) * f.rock;
        f.rotation += (target - f.rotation) * Math.min(1, dt * 5);
      } else f.rotation += f.spin * dt;
      if (f.gravity) f.rise = Math.max(-HEN_BURST.fallSpeed, f.rise - f.gravity * dt);
      if (f.gravity && f.lift < 0) f.lift = 0;
      if (f.vx || f.sway) {
        const side = (f.vx ?? 0) * dt + Math.cos(f.t * HEN_BURST.swayHz * Math.PI * 2 + (f.phase ?? 0)) * (f.sway ?? 0) * dt * HEN_BURST.swayHz * Math.PI * 2;
        if (f.follow !== undefined) f.dx += side;
        else f.x += side;
        if (f.vx) f.vx *= Math.max(0, 1 - HEN_BURST.drag * dt);
      }
    }
    for (let i = this.list.length - 1; i >= 0; i--) if ((this.list[i] as Fx).t >= (this.list[i] as Fx).life) this.list.splice(i, 1);
  }

  /** Near-drift: tyre smoke from the rear wheels and two black lines on the road (D259). */
  private stepSkids(race: RaceState, dt: number): void {
    for (const m of this.marks) m.t += dt;
    for (const [slot, t] of this.burn) if (t - dt <= 0) this.burn.delete(slot); else this.burn.set(slot, t - dt);
    while (this.marks.length && (this.marks[0] as SkidMark).t > SKID.markSeconds) this.marks.shift();
    this.skidSmokeT -= dt;
    this.skidMarkT -= dt;
    const smoke = this.skidSmokeT <= 0;
    const mark = this.skidMarkT <= 0;
    if (smoke) this.skidSmokeT = SKID.smokeEvery;
    if (mark) this.skidMarkT = SKID.markEvery;
    if (!smoke && !mark) return;
    const near = SPRAY_NEAR_SEGMENTS * race.track.def.segmentLength;
    const humans = race.racers.filter((r) => r.human);
    for (const r of race.racers) {
      const burning = (this.burn.get(r.slot) ?? 0) > 0 && !r.stun && r.jetT <= 0;
      const k = humans.some((h) => Math.abs(h.distance - r.distance) < near) ? Math.max(skidOf(race, r), burning ? SKID.burnShare : 0) : 0;
      if (k <= 0) {
        this.lastMark.set(r.slot, null);
        continue;
      }
      // Wheel offset grows with the vehicle's drawing (the combine harvester is wider).
      const wheel = SKID.wheel * r.character.scale;
      if (smoke) {
        for (const side of [-1, 1]) {
          if (Math.random() > 0.3 + 0.5 * k) continue;
          this.add({ asset: pick(KIND.skid), z: r.distance - 1, x: r.x + side * wheel * 1.3, lift: 60, rise: 350, height: H.smoke * (0.14 + 0.1 * k), life: 0.45, grow: 0.9, spin: side * 0.8 });
        }
      }
      if (mark) {
        const last = this.lastMark.get(r.slot);
        if (last && r.distance > last.z) {
          for (const side of [-1, 1]) {
            if (this.marks.length >= SKID.maxMarks) this.marks.shift();
            this.marks.push({ z0: last.z, x0: last.x + side * wheel, z1: r.distance, x1: r.x + side * wheel, t: 0 });
          }
        }
        this.lastMark.set(r.slot, { z: r.distance, x: r.x });
      }
    }
  }
}
