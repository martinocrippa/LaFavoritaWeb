// One split-screen view of the race, drawn with PixiJS.
// The world (sky, three background layers, road, props, pickups, shots, racers, effects) is drawn into
// a render texture at 1/1.5 of the logical resolution and shown enlarged ×1.5 without smoothing: the
// 3 px block on a 1920×1080 output (INT-011). The view's HUD sits above at full resolution.

import { Container, Graphics, PerspectiveMesh, Rectangle, RenderTexture, Sprite, Texture, TilingSprite, type Renderer } from 'pixi.js';
import { RoadMesh } from './road-mesh';
import lightJson from '../../art/props/lf_prop_start_light.json' with { type: 'json' };
import renderJson from '../../data/render.json' with { type: 'json' };
// Design's light animation data (INT-017/INT-021): driver height per subject on its vehicle.
import animJson from '../../art/anim/lf_anim.json' with { type: 'json' };
import { projectRoad, projectionPool, cameraDepth, placeSprite, type ProjectedSegment } from '../engine/projection.ts';
import { heightAt, wrapZ, type Track } from '../engine/track.ts';
import { COMBAT, PHYSICS, type Projectile, type RaceState, type Racer } from '../core/race.ts';
import { content } from '../core/content.ts';
import { WORLD_PIXEL, worldSize, type Rect } from './layout.ts';
import { FX_ASSETS, STOC_ASSETS, type Fx, type FxWorld } from './fx.ts';
import { popIn } from '../ui/pop.ts';
import type { TextureStore } from './textures.ts';
import { FONT_UI } from '../ui/fonts.ts';
import { Rig } from './rig.ts';
import { CLIPS, trackValue, tracksFor, type AnimTrack } from './anim-tracks.ts';

type RenderData = typeof renderJson;
const R: RenderData = renderJson;
/** Driver height on the vehicle, 512-canvas units (negative = higher), from art/anim/lf_anim.json. */
function driverOffset(subject: string): number {
  const table = (animJson as { clips?: { race_drive?: { driverOffset?: Record<string, unknown> } } }).clips?.race_drive?.driverOffset ?? {};
  const v = table[subject];
  return typeof v === 'number' ? v : R.seat.defaultY;
}
const size2 = (k: keyof RenderData['raster']) => R.raster[k] as [number, number];

export interface RacerTextures {
  /** Five views from straight to hard turn (D269, INT-064): rear, turn0b, turn1, turn1b, turn2. A missing
   *  view repeats the one before it. */
  vehicle: Texture[];
  /** Right-turn drawings (`_<view>_right`) when Design provides them, same order (index 0 unused);
   *  otherwise the left ones are mirrored, which moves asymmetric details to the other side (INT-030). */
  right: (Texture | null)[];
  driver: Texture | null;
  /** The driver's flutter while driving (INT-114(2)): frames of Design's race_drive tracks on the groups
   *  ears, drive-cloth, drive-hair and drive-hat; the first is the still drawing. */
  driverFrames: Texture[];
  seat: { x: number; y: number; size: number; lean: number[]; shift: number[] } | null;
}

/** Tracks of Design's race_drive clip on the driver's own groups (ears, clothes, hair, hat; D319). */
const DRIVE_TRACKS: AnimTrack[] = (CLIPS.race_drive?.tracks ?? []).filter((t) => !t.target.startsWith('@') && t.wave !== 'steer');
/** The flutter as frames: this many over a cycle of this many seconds, shown at full speed. */
const DRIVER_FLUTTER = { frames: 6, cycle: 0.32 };

/** Turn views after the straight one, from light to hard (INT-064). */
const TURN_VIEWS = ['turn0b', 'turn1', 'turn1b', 'turn2'];
/** Vehicle parts that do not move when the vehicle turns: the combine's header (author 11/12). */
const STILL_GROUPS = ['header'];

let shadowTex: Texture | null = null;
/** The ground shadow under the vehicles: a soft dark ellipse, made once (R.groundShadow). */
function groundShadow(): Texture {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, R.groundShadow.color);
  grad.addColorStop(0.55, R.groundShadow.color);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  shadowTex = Texture.from(c);
  return shadowTex;
}

/** Running animals and broken props use another drawing (art/props, art/characters/hen). */
const FLEE_ASSET: Record<string, string> = {
  lf_prop_sheep_idle: 'lf_prop_sheep_run',
  lf_prop_deer_idle: 'lf_prop_deer_run',
  lf_chr_hen_idle: 'lf_chr_hen_fly',
  lf_chr_hen_red_idle: 'lf_chr_hen_red_fly',
  lf_chr_hen_black_idle: 'lf_chr_hen_black_fly',
  lf_chr_hen_buff_idle: 'lf_chr_hen_buff_fly',
};
/** The cloud's rain as frames: this many over its cycle (weapon_cloud: every 0.7 s). */
const CLOUD_RAIN = { frames: 6, cycle: 0.7 };
/** The lightning track of the weapon_cloud clip (D319): when it is lit, the frame with the flash. */
const CLOUD_FLASH: AnimTrack = CLIPS.weapon_cloud?.tracks.find((t) => t.target === 'lightning') ?? { target: 'lightning', prop: 'opacity', wave: 'pulse', every: 3.4, duration: 0.4, keys: [0, 1, 0.15, 1, 0] };
const PICKUP_ASSET: Record<string, string> = { weapon: 'lf_prop_corncrate', repair: 'lf_wpn_repair_icon', fuel: 'lf_wpn_fuel_icon' };
const SHOT_ASSET: Record<string, string> = { corn: 'lf_wpn_corn_kernel', apples: 'lf_wpn_apple', bale: 'lf_wpn_bale_icon', hen: 'lf_chr_hen_fly', barrel: 'lf_wpn_barrel' };
/** The hen weapon flies one of Design's four hens, by shot (author 11/12, D269). */
/** Puffs from the exhaust tips in the race (D313, INT-103). */
const EXHAUST_PUFFS = ['lf_fx_exhaust_1', 'lf_fx_exhaust_2', 'lf_fx_exhaust_3'];
/** Flame from the exhaust while boosted (D323): two phases, hung by the bottom edge on the tip. */
const BOOST_FLAMES = ['lf_fx_boost_flame', 'lf_fx_boost_flame_2'];
/** Painted words of the speed pads (D323), one set per road surface; dirt when a surface has none. */
const PAD_SURFACE: Record<string, string> = { dirt: 'dirt', asphalt: 'asphalt', snow: 'snow', water: 'water' };
/** Variants a pad set may have: the file without suffix, then _2… (author 11/12: more words per surface). */
const PAD_VARIANTS = 5;
/**
 * Pad drawings of a track, in the order they take turns along it: the track's own words first (the
 * Tuscan one on T02, author 11/12: `lf_trk_boost_t02`, `_2`…), then its surface's; only those drawn.
 */
const padAssets = (track: Track, has: (id: string) => boolean) => {
  const set = (base: string) => Array.from({ length: PAD_VARIANTS }, (_, i) => (i ? `${base}_${i + 1}` : base));
  const kind = PAD_SURFACE[track.def.surface] ?? 'dirt';
  return [...set(`lf_trk_boost_${track.def.id.toLowerCase()}`), ...set(`lf_trk_boost_${kind}`)].filter(has);
};
const HEN_SHOTS = ['lf_chr_hen_fly', 'lf_chr_hen_red_fly', 'lf_chr_hen_black_fly', 'lf_chr_hen_buff_fly'];
const SHOT_LIFT: Record<string, number> = { corn: 500, apples: 500, hen: 600 };

interface GroundMarks {
  shape: 'tuft' | 'stone';
  colors: string[];
  perSide: number;
  from: number;
  to: number;
  size: number;
  minHalfWidth: number;
  /** Design's drawings for this terrain (D311); a name twice is drawn twice as often. */
  assets?: string[];
  /** With drawings: how many per side and segment, and their height as share of the road half-width. */
  assetPerSide?: number;
  assetSize?: number;
}
/** Ground marks of a track: the verge terrain's defaults (data/render.json), colours from the track palette if given. */
function groundMarksOf(track: Track): GroundMarks | null {
  const all = R.groundMarks as unknown as Record<string, unknown>;
  const base = all[track.def.verge ?? 'dust'] as Omit<GroundMarks, 'minHalfWidth'> | undefined;
  if (!base || typeof base !== 'object') return null;
  const colors = track.def.palette.marks ?? base.colors;
  return { ...base, colors, minHalfWidth: all.minHalfWidth as number };
}
/** Ground mark sprites have their own pool, under everything else: they never take a prop's place. */
const MAX_MARKS = 140;
const SPRAY_ASSETS = new Set(['lf_fx_dust', 'lf_fx_offroad_grass', 'lf_fx_offroad_mud', 'lf_fx_snow', 'lf_fx_splash']);
/** Stable pseudo-random 0..1 from a segment index and a slot. */
function hash(i: number, k: number): number {
  const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return v - Math.floor(v);
}

/** Loads (rasterises) everything a track and its racers need at world scale. */
export async function loadRaceTextures(store: TextureStore, track: Track, racers: Racer[]) {
  const [sw, sh] = size2('sky');
  const [bw, bh] = size2('background');
  const bgs = track.def.backgrounds;
  const opt = { crisp: true, filter: 'linear' as const };
  const one = (id: string, [w, h]: [number, number]) => store.rasterize(id, w, h, opt);
  const tex = {
    sky: bgs.sky && store.has(bgs.sky) ? await one(bgs.sky, [sw, sh]) : null,
    far: bgs.far ? await one(bgs.far, [bw, bh]) : null,
    mid: bgs.mid ? await one(bgs.mid, [bw, bh]) : null,
    near: bgs.near && store.has(bgs.near) ? await one(bgs.near, [bw, bh]) : null,
    /** Animated sky, one per view (INT-060, D267): stars, moon, sun and clouds move a little. */
    skyRigs: [] as Rig[],
    sprites: new Map<string, Texture>(),
    /** Ground point of each drawing, share of its height from the top (manifest anchor.y, INT-039). */
    anchors: new Map<Texture, number>(),
    /** Exhaust tips of each vehicle view, [x, y] shares of its texture (D313). */
    exhaust: new Map<Texture, [number, number][]>(),
    /** Speed pad drawings by id (D323). */
    pads: [] as [string, Texture][],
    /** Other tread phases of each vehicle view (rolling wheels), by its first phase. */
    rolls: new Map<Texture, Texture[]>(),
    /** Frames of a prop with a spinning part (the mill wheel, D314), the first being the still drawing. */
    spins: new Map<Texture, { frames: Texture[]; fps: number }>(),
    /** Cloud weapon frames (author 11/12: a little rain, with lightning): the rain falling, then the flash. */
    cloud: [] as Texture[],
    /** Water kit under every vehicle on a water track (D314, author: kit A), same canvas as the rear view. */
    waterKit: null as Texture | null,
    /** Hay shield around the vehicle (INT-133, D360): Design's whole ring, opening, falling. */
    shield: [] as Texture[],
    /** Start light, one texture per step of its sequence (INT-031). */
    lights: [] as Texture[],
    racers: new Map<string, RacerTextures>(),
  };
  const propSize = (id: string): [number, number] => {
    const e = store.entry(id);
    return !e ? size2('prop') : e.height > e.width * 2 ? size2('tallProp') : e.width > e.height * 1.2 ? size2('wideProp') : size2('prop');
  };
  if (bgs.sky && store.has(bgs.sky)) {
    const svg = (await store.svgText(bgs.sky)) ?? '';
    const groups = new Set([...svg.matchAll(/id="([^"]+)"/g)].map((m) => m[1] as string));
    const tracks = [...tracksFor('race_sky', groups), ...(R.skyTracks as AnimTrack[]).filter((t) => groups.has(t.target))];
    if (tracks.length) {
      const views = Math.max(1, racers.filter((r) => r.human).length);
      for (let i = 0; i < views; i++) tex.skyRigs.push(await Rig.build(store, bgs.sky, sw, tracks, 1));
    }
  }
  const ids = new Set(track.def.props.map((p) => p.asset));
  for (const id of [...ids]) if (FLEE_ASSET[id]) ids.add(FLEE_ASSET[id]);
  const jobs: Promise<void>[] = [];
  const anchorOf = (id: string) => store.entry(id)?.anchor?.y ?? 1;
  const labelOf = (id: string, own?: string) => {
    const text = own ?? content.texts.signs?.[id];
    const box = (R.labels as Record<string, { box: number[]; color: string } | undefined>)[id];
    return text && box ? { text, box: box.box, color: box.color, font: FONT_UI } : undefined;
  };
  const spins = (R.spin ?? {}) as Record<string, { frames: number; step: number; fps: number } | string>;
  // What is not seen before the start (effects, shots, the computer's turn views) is rasterised after
  // the race screen shows, one drawing after the other: on the Pi the race took about a minute to load
  // (292 drawings for 8 racers on T02, author 13/12).
  const later: (() => Promise<unknown>)[] = [];
  const defer = (id: string, s: [number, number]) => later.push(() => load(id, s));
  const want = (id: string, s: [number, number]) => jobs.push(load(id, s));
  const load = (id: string, s: [number, number]) =>
      store.rasterize(id, s[0], s[1], { ...opt, label: labelOf(id) }).then(async (t) => {
        tex.sprites.set(id, t);
        tex.anchors.set(t, anchorOf(id));
        const spin = spins[id];
        if (spin && typeof spin === 'object') {
          const frames = [t];
          for (let k = 1; k < spin.frames; k++) frames.push(await store.rasterize(id, s[0], s[1], { ...opt, label: labelOf(id), turn: k * spin.step }));
          for (const f of frames) tex.anchors.set(f, anchorOf(id));
          tex.spins.set(t, { frames, fps: spin.fps });
        }
      });
  for (const id of ids) want(id, propSize(id));
  // A sign with its own writing (T11: one drawing, three towns) is a texture of its own, `asset#text`.
  for (const p of track.def.props) {
    if (!p.text || tex.sprites.has(`${p.asset}#${p.text}`)) continue;
    const key = `${p.asset}#${p.text}`;
    const s = propSize(p.asset);
    jobs.push(store.rasterize(p.asset, s[0], s[1], { ...opt, label: labelOf(p.asset, p.text) }).then((t) => {
      tex.sprites.set(key, t);
      tex.anchors.set(t, anchorOf(p.asset));
    }));
  }
  for (const id of Object.values(PICKUP_ASSET)) want(id, id.includes('prop') ? propSize(id) : size2('pickup'));
  for (const id of Object.values(SHOT_ASSET)) defer(id, size2('projectile'));
  for (const id of HEN_SHOTS) if (store.has(id) && !Object.values(SHOT_ASSET).includes(id)) defer(id, size2('projectile'));
  // Design's STOC! only when drawn (INT-119): no placeholder block over the player.
  for (const id of FX_ASSETS) if (!STOC_ASSETS.includes(id) || store.has(id)) defer(id, size2('fx'));
  for (const id of EXHAUST_PUFFS) if (store.has(id)) want(id, size2('projectile'));
  for (const id of new Set(groundMarksOf(track)?.assets ?? [])) if (store.has(id)) want(id, size2('groundMark'));
  // The cloud weapon (D319 weapon_cloud): frames of the falling rain over its 0.7 s, and one with the
  // lightning lit; the cloud is drawn from the sprite pool, so frames stand in for the rig.
  const cloudTracks = CLIPS.weapon_cloud?.tracks ?? [];
  const rain = cloudTracks.filter((t) => t.target !== 'lightning');
  later.push(() =>
    Promise.all([
      ...Array.from({ length: CLOUD_RAIN.frames }, (_, k) =>
        store.rasterize('lf_wpn_cloud', size2('fx')[0], size2('fx')[1], { ...opt, pose: { tracks: rain, t: (k * CLOUD_RAIN.cycle) / CLOUD_RAIN.frames } }),
      ),
      store.rasterize('lf_wpn_cloud', size2('fx')[0], size2('fx')[1], { ...opt, show: ['lightning'], pose: { tracks: rain, t: 0.0001 } }),
    ]).then((frames) => {
      for (const f of frames) tex.anchors.set(f, anchorOf('lf_wpn_cloud'));
      tex.cloud = frames;
    }),
  );
  defer('lf_wpn_agrojet_kit', size2('kit'));
  for (const id of BOOST_FLAMES) if (store.has(id)) defer(id, size2('projectile'));
  // Speed pads (D323): the variants of the track's surface, sliced one piece per segment when drawn.
  for (const id of padAssets(track, (a) => store.has(a))) {
    jobs.push(store.rasterize(id, R.boost.padTexture[0] ?? 480, R.boost.padTexture[1] ?? 400, opt).then((t) => void tex.pads.push([id, t])));
  }
  defer('lf_fx_flame', size2('projectile'));
  // The track's own arch if it has one (INT-131: mooring poles on the lake of T07), kept under the arch's name.
  const archId = (R.finishArchByTrack as Record<string, string | undefined>)[track.def.id] ?? FINISH_ARCH;
  if ((R.startArch || R.finishArch) && store.has(archId)) {
    jobs.push(store.rasterize(archId, ...size2('finishArch'), { ...opt }).then((t) => {
      tex.sprites.set(FINISH_ARCH, t);
      tex.anchors.set(t, anchorOf(archId));
    }));
  }
  const lights: Texture[] = [];
  if (store.has(START_LIGHT)) {
    const [lw, lh] = size2('startLight');
    LIGHT_STEPS.forEach((show, i) => jobs.push(store.rasterize(START_LIGHT, lw, lh, { ...opt, show }).then((t) => void (lights[i] = t))));
  }
  if (track.def.surface === 'water' && store.has(WATER_KIT)) {
    const [kw, kh] = size2('vehicle');
    jobs.push(store.rasterize(WATER_KIT, kw, kh, { ...opt, padX: R.vehicleFramePad }).then((t) => void (tex.waterKit = t)));
  }
  const shield: Texture[] = [];
  if (SHIELD_FRAMES.every((id) => store.has(id))) {
    const [sw, sh] = size2('vehicle');
    SHIELD_FRAMES.forEach((id, i) => jobs.push(store.rasterize(id, sw, sh, { ...opt, padX: R.vehicleFramePad }).then((t) => void (shield[i] = t))));
  }
  await Promise.all(jobs);
  tex.lights = lights;
  tex.shield = shield;

  const [vw, vh] = size2('vehicle');
  // Some turn views draw past their 512 frame (combine bars, INT-030): the frame is widened to show them.
  // Rolling wheels (author 11/12, D269): each view also in R.drive.rollPhases - 1 more phases of the tread.
  const phases = R.drive.rollPhases;
  // Players' vehicles roll in every view; the computer's only going straight (Pi texture budget).
  const humans = new Set(racers.filter((r) => r.human).map((r) => r.character.subject));
  // Exhaust tips of each view (Design, D313: race_drive.anchors), as shares of the widened texture.
  const tips = (animJson as { clips?: { race_drive?: { anchors?: Record<string, Record<string, number[]>> } } }).clips?.race_drive?.anchors ?? {};
  const veh = async (id: string, rolls = true) => {
    // Baldo's header stays where the straight view has it in every turn view (author 11/12).
    const t = await store.rasterize(id, vw, vh, { ...opt, padX: R.vehicleFramePad, still: STILL_GROUPS });
    const wd = store.entry(id)?.width ?? 512;
    const P = R.vehicleFramePad;
    const pts = Object.entries(tips[id] ?? {}).filter(([k]) => k.startsWith('exhaust')).map(([, v]) => [((v[0] ?? 0.5) * wd + P) / (wd + 2 * P), v[1] ?? 0.3] as [number, number]);
    if (pts.length) tex.exhaust.set(t, pts);
    if (rolls && !tex.rolls.has(t)) {
      const more = await Promise.all(Array.from({ length: phases - 1 }, (_, k) =>
        store.rasterize(id, vw, vh, { ...opt, padX: R.vehicleFramePad, still: STILL_GROUPS, roll: (k + 1) / phases })));
      tex.rolls.set(t, more);
    }
    return t;
  };
  const [dw, dh] = size2('driver');
  // Every racer's drawings at once, and inside each racer every view at once (they were awaited one by
  // one: some 200 rasterizations in a row before a full race could start).
  const subjects = [...new Set(racers.map((r) => r.character.subject))].filter((s) => !tex.racers.has(s));
  await Promise.all(subjects.map(async (s) => {
    const base = `lf_veh_${s}_rear`;
    const all = humans.has(s);
    const driverId = `lf_chr_${s}_rear`;
    // The computer's drivers do not flutter (small and far, Pi budget) and their turn views come later.
    const turnViews = () => Promise.all([
      Promise.all(TURN_VIEWS.map((view) => (store.has(`${base}_${view}`) ? veh(`${base}_${view}`, all) : null))),
      Promise.all(TURN_VIEWS.map((view) => (store.has(`${base}_${view}_right`) ? veh(`${base}_${view}_right`, all) : null))),
    ]);
    const [v0, views, driverFrames] = await Promise.all([
      veh(base),
      all ? turnViews() : null,
      store.has(driverId)
        ? Promise.all(Array.from({ length: all && DRIVE_TRACKS.length ? DRIVER_FLUTTER.frames : 1 }, (_, k) => (k === 0
          ? one(driverId, [dw, dh])
          : store.rasterize(driverId, dw, dh, { ...opt, pose: { tracks: DRIVE_TRACKS, t: (k * DRIVER_FLUTTER.cycle) / DRIVER_FLUTTER.frames } }))))
        : Promise.resolve([] as Texture[]),
    ]);
    tex.anchors.set(v0, anchorOf(base));
    // Until its turn views are there, a computer's vehicle shows the straight one (not mirrored).
    const vehicle: Texture[] = TURN_VIEWS.map(() => v0);
    vehicle.unshift(v0);
    const right: (Texture | null)[] = vehicle.map((t, i) => (i ? t : null));
    // A missing view repeats the one before it (straight for the first turn view; none on the right).
    const fill = ([turns, rights]: (Texture | null)[][]) => {
      turns!.forEach((t, i) => (vehicle[i + 1] = t ?? (vehicle[i] as Texture)));
      rights!.forEach((t, i) => (right[i + 1] = t ?? right[i] ?? null));
    };
    if (views) fill(views);
    else later.push(() => turnViews().then(fill));
    tex.racers.set(s, {
      vehicle,
      right,
      driver: driverFrames[0] ?? null,
      driverFrames,
      seat: { ...R.seat, y: driverOffset(s) },
    });
  }));
  /** Rasterises the rest, one after the other, once the race shows. */
  const loadLater = async () => {
    for (const job of later) await job();
  };
  return Object.assign(tex, { loadLater });
}
export type RaceTextures = Awaited<ReturnType<typeof loadRaceTextures>>;

const MAX_SPRITES = 300;
/** Pixels a ground point may sit below the crest line before the sprite is cut (rounding noise). */
const CLIP_TOLERANCE = 3;
const WATER_KIT = 'lf_fx_waterkit_rear';
/** Hay shield frames (INT-133): on the 512 canvas of the rear views, laid over the vehicle like the kit. */
const SHIELD_FRAMES = ['lf_fx_hay_shield_1', 'lf_fx_hay_shield_2', 'lf_fx_hay_shield_3'];
/** Start/finish arch (INT-022): poles at x 120 and 1080 of its 1200 canvas, standing on the outer rumble edge. */
const FINISH_ARCH = 'lf_prop_finish_arch';
const ARCH_POLES = 960 / 1200;
const RUMBLE_SHARE = 1.125;
/** Start light hung under the arch banner (art/props/lf_prop_start_light.json): steps of the sequence,
 *  the arch point it hangs from (1200×560 canvas) and its own width in arch units. */
const START_LIGHT = 'lf_prop_start_light';
const LIGHT_STEPS = lightJson.sequence.map((s) => s.show);
const LIGHT_AT = lightJson.hangFrom.point as [number, number];
const ARCH_SIZE = [1200, 560];
const LIGHT_WIDTH = 300;

/** Step of the start light: one red lamp more each countdown second, then green for the rest of the race. */
const smooth = (p: number) => {
  const q = Math.min(1, Math.max(0, p));
  return q * q * (3 - 2 * q);
};

/**
 * Camera zoom-out factor (author 12/12): during the start lights the camera comes down from high above
 * (`from`) to the grid view (`factor`), then after the start eases in to the race view (`cruise`, a little
 * wider than the old 1 so more road shows).
 */
export function startZoom(race: { countdown: number; countdownTotal: number; time: number }): number {
  const z = R.startZoom;
  if (race.countdown > 0) {
    const total = Math.max(0.001, race.countdownTotal);
    return z.from + (z.factor - z.from) * smooth((total - race.countdown) / (total * z.descentShare));
  }
  return z.factor + (z.cruise - z.factor) * smooth((race.time - z.holdSeconds) / z.easeSeconds);
}

/**
 * On a climb the camera rises and steps back (as on the grid), so the road beyond the crest is not
 * hidden behind the player's vehicle (author's playtest 11/12, D256). 1 on flat road and downhill.
 */
export function climbZoom(track: Track, distance: number): number {
  const c = R.climbZoom;
  const L = track.def.segmentLength;
  const rise = heightAt(track, distance + c.lookAheadSegments * L) - heightAt(track, distance);
  return 1 + Math.max(0, Math.min(c.max, (rise / PHYSICS.camera.height) * c.perHeight));
}

export function lightStep(countdown: number, total: number, steps: number): number {
  if (countdown <= 0) return steps - 1;
  return Math.max(1, Math.min(steps - 2, Math.floor(total - countdown) + 1));
}
const tintOf = (hex: string) => parseInt(hex.slice(1), 16);
const HIT_TINT = tintOf(R.flash.hitTint);
const BOOM_TINT = tintOf(R.flash.boomTint);

export class RaceView {
  readonly display: Sprite;
  readonly hud = new Container();
  private readonly target: RenderTexture;
  private readonly world = new Container();
  private readonly ground = new Graphics();
  private readonly road = new Graphics();
  /** Grass, rumble, road, lane and start line of the visible strips, one mesh (Pi budget, 12/12). */
  private roadMesh: RoadMesh | null = null;
  private readonly spriteLayer = new Container();
  private readonly pool: Sprite[] = [];
  private used = 0;
  private readonly markLayer = new Container();
  private readonly marks: Sprite[] = [];
  private marksUsed = 0;
  private readonly sky: Sprite | null;
  private readonly skyRig: Rig | null;
  private lastFrame = 0;
  /** The racer this view follows (set each frame). */
  private me: Racer | null = null;
  /** Vehicle view shown per racer slot (0–4), for the hysteresis. */
  private readonly views = new Map<number, number>();
  /** Where each driver's flutter is (frames) and when it was last drawn. */
  private readonly flutter = new Map<number, { phase: number; time: number }>();
  private readonly layers: { ts: TilingSprite; speed: number }[] = [];
  private readonly w: number;
  private readonly h: number;
  private scroll = 0;
  private roadW = 2000;
  /** Width of the view in its 16:9 layout (world pixels): sets the horizontal scale of the road. */
  private readonly sw: number;
  private ground2: { x: number; y: number } | null = null;
  private shown: { x: number; y: number } | null = null;
  private horizon: number | null = null;
  /** Smoothed climb zoom (climbZoom). */
  private climb = 1;
  /** Speed effect of a boost, eased 0..1 (author 11/12): wider view and speed lines. */
  private rush = 0;
  private readonly speedLines = new Graphics();
  /** Painted speed pads laid on the road in perspective, one mesh per visible segment slice (D323). */
  private readonly padLayer = new Container();
  private readonly padMeshes: PerspectiveMesh[] = [];
  /** Slices of each pad drawing, nearest first, one per segment of the pad. */
  private padSlices: Texture[][] | null = null;
  private track: Track | null = null;
  private readonly crops = new Map<string, Texture>();
  readonly rect: Rect;
  readonly follow: number;
  private readonly tex: RaceTextures;

  /** `scaleWidth`: the view's width in the 16:9 layout, when it is drawn wider (INT-123): the road keeps
   *  its proportions and the sides show more countryside. */
  /** The road strips of this view, rewritten every frame (no garbage on the Pi). */
  private readonly roadPool = projectionPool();

  constructor(rect: Rect, follow: number, tex: RaceTextures, scaleWidth = rect.width) {
    this.rect = rect;
    this.follow = follow;
    this.tex = tex;
    const size = worldSize(rect);
    this.w = size.width;
    this.h = size.height;
    this.sw = Math.round(scaleWidth / WORLD_PIXEL);
    this.target = RenderTexture.create({ width: this.w, height: this.h, scaleMode: 'nearest' });
    this.display = new Sprite(this.target);
    this.display.position.set(rect.x, rect.y);
    this.display.scale.set(rect.width / this.w, rect.height / this.h);
    this.hud.position.set(rect.x, rect.y);

    this.skyRig = tex.skyRigs[follow] ?? null;
    this.sky = tex.sky && !this.skyRig ? new Sprite(tex.sky) : null;
    if (this.skyRig) {
      // Wider than its 16:9 drawing (INT-123), the sky grows evenly from the horizon instead of stretching.
      const k = Math.max(this.w / this.skyRig.width, this.sw / this.skyRig.width);
      this.skyRig.root.scale.set(k, (this.h / this.skyRig.height) * (k * this.skyRig.width / this.sw));
      this.skyRig.root.position.set((this.w - this.skyRig.width * k) / 2, this.h - this.skyRig.height * this.skyRig.root.scale.y);
      this.world.addChild(this.skyRig.root);
    }
    if (this.sky) {
      this.sky.width = this.w;
      this.sky.height = this.h * (this.w / this.sw);
      this.sky.y = this.h - this.sky.height;
      this.world.addChild(this.sky);
    }
    const layerH = this.h * R.backgroundShareOfView;
    for (const [t, speed] of [[tex.far, R.parallax.far], [tex.mid, R.parallax.mid], [tex.near, R.parallax.near]] as const) {
      if (!t) continue;
      const ts = new TilingSprite({ texture: t, width: this.w, height: layerH });
      ts.tileScale.set(layerH / t.height);
      this.layers.push({ ts, speed });
      this.world.addChild(ts);
    }
    this.spriteLayer.sortableChildren = true;
    this.markLayer.sortableChildren = true;
    this.world.addChild(this.ground, this.road, this.padLayer, this.markLayer, this.spriteLayer, this.speedLines);
    for (let i = 0; i < MAX_MARKS; i++) {
      const s = new Sprite();
      s.visible = false;
      s.anchor.set(0.5, 1);
      this.marks.push(s);
      this.markLayer.addChild(s);
    }
    for (let i = 0; i < MAX_SPRITES; i++) {
      const s = new Sprite();
      s.visible = false;
      this.pool.push(s);
      this.spriteLayer.addChild(s);
    }
  }

  /** Next free pooled sprite, reset, or null when the pool is exhausted. */
  private sprite(tex: Texture | undefined): Sprite | null {
    if (!tex || this.used >= this.pool.length) return null;
    const s = this.pool[this.used++] as Sprite;
    s.texture = tex;
    s.visible = true;
    s.alpha = 1;
    s.tint = 0xffffff;
    s.rotation = 0;
    // Pixi keeps the sign of scale.x when the width is set: a pooled sprite mirrored last frame (a right
    // turn, a mirrored prop) stayed mirrored, and a negative width then un-mirrored it. Baldo's auger and
    // Oscar's exhausts jumped from side to side (author 12/12).
    s.scale.set(1, 1);
    s.anchor.set(0.5, 1);
    s.zIndex = this.used;
    return s;
  }

  /** Places a sprite by its height, bottom-centre at (x, y); `flip` mirrors it. */
  private place(tex: Texture | undefined, x: number, y: number, height: number, clipY: number, flip = false): Sprite | null {
    // The drawing stands on its ground point (manifest anchor), not on the bottom of its canvas: the
    // margin below it, times a tall prop like the farmhouse, made props hover (INT-039).
    if (!tex) return null;
    const groundY = y;
    y += (1 - (this.tex.anchors.get(tex) ?? 1)) * height;
    if (height < 1 || y - height >= clipY) return null;
    // Behind a crest the bottom of the sprite is hidden by the hill: only the part above clipY is drawn
    // (drawn whole, houses beyond a rise looked like they were flying). The cut starts only when the
    // ground point is really behind the hill (CLIP_TOLERANCE pixels): on rounding noise of a pixel or two
    // rocks and trees were cut and not cut on alternate frames, and blinked (author 12/12, T08).
    const hidden = groundY - clipY > CLIP_TOLERANCE ? (y - clipY) / height : 0;
    const shown = hidden > 0 ? this.cropped(tex, 1 - hidden) : tex;
    const s = this.sprite(shown);
    if (!s) return null;
    const width = (height * tex.width) / tex.height;
    s.height = height * (shown.height / tex.height);
    s.width = width * (flip ? -1 : 1);
    // The top of the drawing stays put whatever the cut (cut in 1/32 steps, the drawing hopped up and down).
    s.position.set(Math.round(x), Math.round(y - height + s.height));
    return s;
  }

  /** Top part of a texture, keep = share of its height, in 1/32 steps (cached). */
  private cropped(tex: Texture, keep: number): Texture {
    const q = Math.max(1, Math.round(keep * 32));
    const key = `${tex.uid}:${q}`;
    let c = this.crops.get(key);
    if (!c) {
      const f = tex.frame;
      c = new Texture({ source: tex.source, frame: new Rectangle(f.x, f.y, f.width, Math.max(1, Math.round((f.height * q) / 32))) });
      this.crops.set(key, c);
    }
    return c;
  }

  render(renderer: Renderer, race: RaceState, fx: FxWorld): void {
    if (this.skyRig) {
      const now = performance.now();
      this.skyRig.update(this.lastFrame ? Math.min(0.1, (now - this.lastFrame) / 1000) : 0);
      this.lastFrame = now;
    }
    const me = race.racers[this.follow] as Racer;
    this.me = me;
    const track = race.track;
    const L = track.def.segmentLength;
    const pal = track.def.palette;
    const cam = PHYSICS.camera;
    // On the grid the camera is higher and further back (the whole field in view), then eases in.
    // Height and distance scale together: the road under the player stays at the same screen line.
    this.climb += (climbZoom(track, me.distance) - this.climb) * R.climbZoom.ease;
    const zoom = startZoom(race) * this.climb;
    // A boost widens the view a little (the road rushes by) and eases back after (author 11/12).
    this.rush += ((me.boostT > 0 ? 1 : 0) - this.rush) * (me.boostT > 0 ? 0.15 : 0.05);
    const fov = cam.fov * (1 + R.boost.fovShare * this.rush);
    // The camera sits further back so that the road under the followed racer projects at
    // playerBottomShare of the view (above the gauge band, INT-004): the vehicle stays on the road.
    const playerDistance = (zoom * cam.height * cameraDepth(fov)) / (2 * R.playerBottomShare - 1);
    const camZ = me.distance - playerDistance;
    const view = { width: this.w, height: this.h, scaleWidth: this.sw };
    this.track = track;
    // The others are as big as the player's vehicle when level with it: the world height that projects,
    // at the player's distance, to playerShareOfView of the view (author's playtest 11/12: they were
    // nearly twice as big since the player's vehicle shrank, D256).
    const racerWorldHeight = (R.playerShareOfView * 2 * cam.height) / (2 * R.playerBottomShare - 1);
    const proj = projectRoad(track, { x: me.x, z: camZ, height: cam.height * zoom, fov, playerDistance }, view, cam.drawDistance, this.roadPool);

    const [cMin, cMax] = R.horizonClamp as [number, number];
    // The horizon is where the visible road ends: at a crest it moves by several pixels in one frame (the
    // road beyond appears or disappears) and the backgrounds hopped. It eases towards the new line instead.
    const target = Math.max(this.h * cMin, Math.min(this.h * cMax, proj.horizonY));
    this.horizon = this.horizon === null ? target : this.horizon + (target - this.horizon) * 0.12;
    const hz = Math.round(this.horizon);
    // Parallax follows the curve under the player, as in the prototype.
    const under = proj.scanned[Math.floor(playerDistance / L)]?.segment.curve ?? 0;
    this.scroll += (under * me.speed) / PHYSICS.maxSpeed / 60;
    for (const l of this.layers) {
      l.ts.y = Math.round(hz - l.ts.height);
      l.ts.tilePosition.x = Math.round(-this.scroll * l.speed * R.parallax.pixelsPerUnit);
    }

    this.ground.clear();
    if (!this.sky && !this.skyRig) this.ground.rect(0, 0, this.w, hz).fill(pal.sky[1] ?? '#8DB4E2');
    this.ground.rect(0, hz, this.w, this.h - hz).fill(pal.ground);

    const g = this.road;
    g.clear();
    if (!this.roadMesh) {
      const colors = [...Object.values(pal).flatMap((v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? v : Object.values(v ?? {}))), '#222222', '#5E8AA8', '#527E9C']
        .filter((c): c is string => typeof c === 'string');
      this.roadMesh = new RoadMesh(colors);
      this.world.addChildAt(this.roadMesh.mesh, this.world.getChildIndex(this.road));
    }
    const rm = this.roadMesh;
    rm.begin();
    const marks = groundMarksOf(track);
    const markTex = (marks?.assets ?? []).map((id) => this.tex.sprites.get(id)).filter((t): t is Texture => !!t);
    this.marksUsed = 0;
    // A point-to-point race starts where its difficulty puts it (D314): the chequered line is drawn there too.
    const startSeg = race.linear ? Math.round(race.linear.startZ / track.def.segmentLength) : -1;
    const lineAt = (ps: ProjectedSegment) => ps.segment.band === 'start' || ps.segment.index === startSeg;
    // The chequered band of the finish is wider than its line (D350): the line and the segments before it.
    const chequerAt = (ps: ProjectedSegment) => lineAt(ps) || this.finishBand(track).has(ps.segment.index);
    for (const ps of proj.visible) {
      const band = chequerAt(ps) ? pal.start : pal[ps.segment.band];
      if (ps.segment.water) {
        // A river under the road: the grass becomes water, edge to edge (author 11/12, D269).
        const w = pal.water ?? ['#5E8AA8', '#527E9C'];
        this.strip(rm, ps, { ...band, grass: (ps.segment.band === 'dark' ? w[1] : w[0]) ?? '#5E8AA8' }, chequerAt(ps));
        continue;
      }
      this.strip(rm, ps, band, chequerAt(ps));
      if (marks && markTex.length) this.groundSprites(ps, marks, markTex);
      else if (marks) this.groundMarks(g, ps, marks);
    }
    rm.end();
    for (let i = this.marksUsed; i < this.marks.length; i++) (this.marks[i] as Sprite).visible = false;
    this.boostPads(g, proj.scanned, track, race);
    this.skidMarks(g, proj.scanned, track, fx);

    // Moving things bucketed by segment, then drawn back to front with the props.
    const n = track.segments.length;
    const bucket = <T>(items: T[], z: (t: T) => number) => {
      const m = new Map<number, T[]>();
      for (const it of items) {
        const k = Math.floor(wrapZ(track, z(it)) / L) % n;
        const list = m.get(k);
        if (list) list.push(it);
        else m.set(k, [it]);
      }
      return m;
    };
    const others = bucket(race.racers.filter((r) => r !== me && r.distance > camZ + playerDistance * 0.4), (r) => r.distance);
    const shots = bucket(race.projectiles, (p) => p.z);
    const effects = bucket(fx.list, (f) => f.z);
    // Like the racers, a pickup already passed (between the camera and the player) is not drawn: right by
    // the camera it was a giant crate in the corner of the view.
    const pickups = bucket(race.pickups.filter((p) => p.respawnT <= 0 && (p.kind !== 'fuel' || race.difficulty.fuel)
      && wrapZ(track, p.segment * L - camZ) > playerDistance * 0.4), (p) => p.segment * L);
    const roadW = track.def.roadHalfWidth;
    this.roadW = roadW;

    this.used = 0;
    const front: [Fx, ProjectedSegment][] = [];
    for (let i = proj.scanned.length - 1; i > 0; i--) {
      const ps = proj.scanned[i] as ProjectedSegment;
      if (!(ps.near.scale > 0)) continue;
      const idx = ps.segment.index;
      if (lineAt(ps)) {
        // No arch over the start (author 11/12, D269: poles and banner made the start too busy): the
        // light hangs alone, higher, while the race starts; the chequered line stays on the road.
        const [aw, ah] = ARCH_SIZE as [number, number];
        const width = (2 * RUMBLE_SHARE * ps.near.w) / ARCH_POLES;
        const h = (width * ah) / aw;
        // The arch is back over the finish once the start is over (D350); a point-to-point start never has it.
        const finishLine = ps.segment.band === 'start' && race.time >= R.startLightSeconds;
        const arch = R.startArch || (R.finishArch && finishLine) ? this.tex.sprites.get(FINISH_ARCH) : undefined;
        const placed = arch ? this.place(arch, ps.near.x, ps.near.y, h, ps.clipY) : null;
        const a = placed ?? { x: Math.round(ps.near.x), y: Math.round(ps.near.y - h * R.startLightRaise) };
        const light = this.tex.lights[lightStep(race.countdown, race.countdownTotal, this.tex.lights.length)];
        // The light only belongs to the start: on the finish arch (D350) it is gone.
        if (light && ((placed && R.startArch) || race.time < R.startLightSeconds)) {
          const lw = (width * LIGHT_WIDTH) / aw;
          const s = this.sprite(light);
          if (s) {
            s.anchor.set(0.5, 0);
            s.width = lw;
            s.height = (lw * light.height) / light.width;
            s.position.set(Math.round(a.x + (placed ? (LIGHT_AT[0] / aw - 0.5) * width : 0)), Math.round(a.y - h + (LIGHT_AT[1] / ah) * h));
          }
        }
      }
      for (const p of race.propsBySegment[idx] ?? []) {
        if (p.broken) continue;
        let asset = p.def.asset;
        let offset = p.def.offset;
        if (p.fleeT > 0) {
          asset = FLEE_ASSET[asset] ?? asset;
          offset += p.fleeDir * COMBAT.obstacles.animal.fleeDistance * Math.min(1, p.fleeT / COMBAT.obstacles.animal.fleeSeconds);
        }
        const at = placeSprite(ps, offset, p.def.height, roadW, view);
        let still = this.tex.sprites.get(p.def.text ? `${asset}#${p.def.text}` : asset);
        const spin = still && this.tex.spins.get(still);
        if (spin) still = spin.frames[Math.floor(race.time * spin.fps) % spin.frames.length];
        this.place(still, at.x, at.y, at.height, ps.clipY, (!!p.def.mirrorRight && p.def.offset > 0) !== (p.fleeT > 0 && p.fleeDir < 0));
      }
      for (const p of pickups.get(idx) ?? []) {
        const at = placeSprite(ps, p.offset, R.pickupWorldHeight, roadW, view);
        const bob = p.kind === 'weapon' ? 0 : Math.sin(race.time * 4 + p.segment) * at.height * 0.08 + at.height * 0.15;
        this.place(this.tex.sprites.get(PICKUP_ASSET[p.kind] ?? ''), at.x, at.y - bob, at.height, ps.clipY);
      }
      for (const p of shots.get(idx) ?? []) this.shot(p, ps, view, race.time);
      for (const r of others.get(idx) ?? []) {
        const at = placeSprite(ps, r.x, racerWorldHeight, roadW, view, this.along(track, r.distance));
        this.racer(r, at.x, at.y, at.height, ps.clipY, race.time);
      }
      for (const f of effects.get(idx) ?? []) {
        // Effects behind the followed racer's wheels (off-road spray) are drawn over it, after it.
        if (f.z < me.distance) front.push([f, ps]);
        else this.effect(f, ps, view);
      }
    }
    // The followed racer: fixed at the bottom centre, Top Gear style.
    // The followed racer stands on the projected road under it (hills and curves included).
    const ground = this.groundUnder(proj.scanned, track.def.segmentLength, wrapZ(track, me.distance), me.x, roadW);
    // Smoothed: the projected road point moves by fractions of a pixel between frames and its rounding
    // made the vehicle tremble by a block (it looked like flickering).
    const gx = ground?.x ?? this.w / 2;
    const gy = ground?.y ?? this.h * R.playerBottomShare;
    this.ground2 = this.ground2 ? { x: this.ground2.x + (gx - this.ground2.x) * 0.35, y: this.ground2.y + (gy - this.ground2.y) * 0.35 } : { x: gx, y: gy };
    // Whole pixels with a dead band: the vehicle moves only when the road has really moved a pixel.
    const shown = this.shown ?? { x: Math.round(this.ground2.x), y: Math.round(this.ground2.y) };
    if (Math.abs(this.ground2.x - shown.x) >= 1) shown.x = Math.round(this.ground2.x);
    if (Math.abs(this.ground2.y - shown.y) >= 1) shown.y = Math.round(this.ground2.y);
    this.shown = shown;
    const meH = (this.h * R.playerShareOfView) / zoom;
    this.racer(me, shown.x, shown.y, meH, this.h, race.time);
    // Effects over the followed vehicle never hide it (author 11/12, D262): smaller and see-through.
    for (const [f, ps] of front) this.effect(f, ps, view, meH);
    for (let i = this.used; i < this.pool.length; i++) (this.pool[i] as Sprite).visible = false;

    this.drawSpeedLines(race.time);
    // Shake the view when the followed racer is hit.
    const shake = me.hitFlash > COMBAT.hitFlashSeconds - 0.25 ? 2 : 0;
    this.display.position.set(this.rect.x + (shake ? (Math.random() - 0.5) * shake * 2 : 0), this.rect.y + (shake ? (Math.random() - 0.5) * shake : 0));
    renderer.render({ container: this.world, target: this.target, clear: true });
  }

  /**
   * Speed pads on the road (author 11/12): Design's painted words (D323), laid on the road in perspective,
   * one slice of the drawing per segment of the pad. Arrows drawn here while a surface has no drawing.
   */
  private boostPads(g: Graphics, scanned: ProjectedSegment[], track: Track, race: RaceState): void {
    let used = 0;
    if (race.boostPads.length) {
      const P = PHYSICS.boost;
      const n = track.segments.length;
      const slices = this.slicePads();
      for (const ps of scanned) {
        if (!(ps.near.scale > 0) || ps.near.y > ps.clipY + 1 || ps.far.y >= ps.near.y) continue;
        const pad = race.boostAt.get(ps.segment.index % n);
        if (!pad) continue;
        const k = (ps.segment.index - pad.segment + n) % n;
        const half = P.padHalfWidth;
        const nx = ps.near.x + pad.x * ps.near.w;
        const fx = ps.far.x + pad.x * ps.far.w;
        const nw = half * ps.near.w;
        const fw = half * ps.far.w;
        // Variant by the pad's place on the track: 1, 2, 3, 1… (D323).
        const set = slices.length ? slices[race.boostPads.indexOf(pad) % slices.length] : undefined;
        const slice = set?.[k];
        if (slice) {
          let m = this.padMeshes[used];
          if (!m) {
            m = new PerspectiveMesh({ texture: slice, verticesX: 4, verticesY: 4 });
            this.padMeshes.push(m);
            this.padLayer.addChild(m);
          }
          used++;
          m.texture = slice;
          m.visible = true;
          // Corners: far left, far right, near right, near left.
          m.setCorners(fx - fw, ps.far.y, fx + fw, ps.far.y, nx + nw, ps.near.y, nx - nw, ps.near.y);
          continue;
        }
        const flash = 0.75 + 0.25 * Math.sin(race.time * 10);
        g.poly([nx - nw, ps.near.y, nx + nw, ps.near.y, fx + fw, ps.far.y, fx - fw, ps.far.y]).fill({ color: R.boost.plate, alpha: 0.85 });
        // u across the pad (-1..1), v along it (0 near, 1 far).
        const pt = (u: number, v: number) => [nx + (fx - nx) * v + u * (nw + (fw - nw) * v), ps.near.y + (ps.far.y - ps.near.y) * v];
        g.poly([...pt(-0.8, 0.1), ...pt(-0.35, 0.1), ...pt(0, 0.5), ...pt(0.35, 0.1), ...pt(0.8, 0.1), ...pt(0, 0.9)])
          .fill({ color: k % 2 ? R.boost.arrow : R.boost.arrowAlt, alpha: flash });
      }
    }
    for (let i = used; i < this.padMeshes.length; i++) (this.padMeshes[i] as PerspectiveMesh).visible = false;
  }

  /** The pad drawings cut in one slice per segment, nearest (bottom of the drawing) first. */
  private slicePads(): Texture[][] {
    if (this.padSlices) return this.padSlices;
    const segs = PHYSICS.boost.padSegments;
    const order = this.tex.pads.map(([id]) => id);
    const wanted = this.track ? padAssets(this.track, (a) => order.includes(a)) : order;
    const pads = [...this.tex.pads].sort((a, b) => wanted.indexOf(a[0]) - wanted.indexOf(b[0]));
    this.padSlices = pads.map(([, t]) => {
      const f = t.frame;
      const out: Texture[] = [];
      for (let k = 0; k < segs; k++) {
        const y0 = f.y + (f.height * (segs - k - 1)) / segs;
        out.push(new Texture({ source: t.source, frame: new Rectangle(f.x, y0, f.width, f.height / segs) }));
      }
      return out;
    });
    return this.padSlices;
  }

  /** White streaks from the edges of the view while the followed racer is boosted (author 11/12). */
  private drawSpeedLines(time: number): void {
    const g = this.speedLines;
    g.clear();
    if (this.rush < 0.05) return;
    const cx = this.w / 2;
    const cy = this.h * 0.45;
    const count = R.boost.lines;
    for (let i = 0; i < count; i++) {
      // A different set of streaks every few frames, spread around the edges.
      const seed = Math.sin((i + 1) * 12.9898 + Math.floor(time * 20) * 78.233) * 43758.5453;
      const r = seed - Math.floor(seed);
      const a = (i / count) * Math.PI * 2 + r * 0.4;
      const ex = cx + Math.cos(a) * this.w * 0.62;
      const ey = cy + Math.sin(a) * this.h * 0.62;
      const len = 0.3 + 0.25 * r;
      const sx = ex + (cx - ex) * len;
      const sy = ey + (cy - ey) * len;
      g.moveTo(ex, ey).lineTo(sx, sy).stroke({ color: 0xffffff, width: 3 + r * 4, alpha: 0.7 * this.rush });
    }
  }

  /** Tyre marks of near-drifts (D259): dark quads on the road, fading, hidden behind crests. */
  private skidMarks(g: Graphics, scanned: ProjectedSegment[], track: Track, fx: FxWorld): void {
    if (!fx.marks.length) return;
    const L = track.def.segmentLength;
    const n = track.segments.length;
    // The scan runs segment after segment from the camera's: a segment's strip is found by its distance
    // from the first one (a lookup table built every frame for every view showed up on the Pi profile).
    const first = scanned[0]?.segment.index ?? 0;
    const at = (z: number, x: number) => {
      const w = wrapZ(track, z);
      const ps = scanned[(((Math.floor(w / L) % n) - first) % n + n) % n];
      if (!ps || ps.near.scale <= 0) return null;
      const f = (w - Math.floor(w / L) * L) / L;
      const half = ps.near.w + (ps.far.w - ps.near.w) * f;
      const y = ps.near.y + (ps.far.y - ps.near.y) * f;
      if (y > ps.clipY + 1) return null;
      return { x: ps.near.x + (ps.far.x - ps.near.x) * f + x * half, y, half };
    };
    for (const m of fx.marks) {
      const a = at(m.z0, m.x0);
      const b = at(m.z1, m.x1);
      if (!a || !b || a.y < b.y - 40) continue;
      const wa = Math.max(0.5, a.half * R.skid.tyre);
      const wb = Math.max(0.5, b.half * R.skid.tyre);
      const alpha = R.skid.alpha * Math.min(1, (R.skid.markSeconds - m.t) / 1.5);
      g.poly([a.x - wa, a.y, a.x + wa, a.y, b.x + wb, b.y, b.x - wb, b.y]).fill({ color: 0x2a2522, alpha });
    }
  }

  /** Where a distance falls inside its segment (0..1), for placeSprite. */
  private along(track: Track, z: number): number {
    const L = track.def.segmentLength;
    const w = wrapZ(track, z);
    return (w - Math.floor(w / L) * L) / L;
  }

  private shot(p: Projectile, ps: ProjectedSegment, view: { width: number; height: number }, time: number) {
    const worldH = (R.projectileWorldHeight as Record<string, number>)[p.item] ?? 300;
    const at = placeSprite(ps, p.x, worldH, this.roadW, view, this.along(this.track!, p.z));
    const k = at.height / worldH;
    const lift = (SHOT_LIFT[p.item] ?? 0) * k;
    const id = p.item === 'hen' ? (HEN_SHOTS[p.id % HEN_SHOTS.length] as string) : (SHOT_ASSET[p.item] ?? '');
    const s = this.place(this.tex.sprites.get(id) ?? this.tex.sprites.get(SHOT_ASSET[p.item] ?? ''), at.x, at.y - lift, at.height, ps.clipY);
    if (s && (p.item === 'bale' || p.item === 'barrel')) s.rotation = time * 8;
  }

  private effect(f: Fx, ps: ProjectedSegment, view: { width: number; height: number }, over = 0) {
    const at = placeSprite(ps, f.x, f.height, this.roadW, view, this.along(this.track!, f.z));
    const k = at.height / f.height;
    const p = f.t / f.life;
    const centre = at.y - f.lift * k;
    let h = at.height * (f.pop ? popIn(f.t, R.stoc.popSeconds, R.stoc.overshoot) : 1 + f.grow * p);
    // Off-road spray stays well visible beside the wheels (D263); the rest over the vehicle is see-through.
    // The STOC! pop is the message itself: whole and opaque.
    const rule = SPRAY_ASSETS.has(f.asset) ? R.fxOverPlayer.spray : R.fxOverPlayer;
    if (over > 0 && !f.pop) h = Math.min(h, over * rule.maxShareOfVehicle);
    const s = this.place(this.tex.sprites.get(f.asset), at.x, centre, h, ps.clipY + at.height);
    if (!s) return;
    // The effect's centre at `lift` above the road. The drawings stand on their centre (manifest
    // anchor 0.5), which place() already applies: adding another half height drew every effect half
    // its size too low, often out of the view or under the vehicle (author's playtest 11/12, D258).
    s.anchor.set(0.5, 0.5);
    s.y = Math.round(centre);
    s.rotation = f.rotation;
    s.alpha = (p > 0.6 ? 1 - (p - 0.6) / 0.4 : 1) * (over > 0 && !f.pop ? rule.alpha : 1);
  }

  /** Screen point of the road at lap position z and lateral x, interpolated inside its segment. */
  private groundUnder(scanned: ProjectedSegment[], L: number, z: number, x: number, roadW: number): { x: number; y: number } | null {
    for (const ps of scanned.slice(0, 12)) {
      const rel = z - ps.segment.z1;
      if (rel < 0 || rel >= L || !(ps.near.scale > 0)) continue;
      const f = rel / L;
      const s = ps.near.scale + (ps.far.scale - ps.near.scale) * f;
      return {
        x: ps.near.x + (ps.far.x - ps.near.x) * f + s * x * roadW * (this.sw / 2),
        y: Math.min(this.h, ps.near.y + (ps.far.y - ps.near.y) * f),
      };
    }
    return null;
  }

  /**
   * Things on the ground off the road (author 11/12, D263): grass tufts, stones and clods by the verge
   * terrain, fixed to their segment so they run past like the road. Only on the near segments (cheap on the Pi).
   */
  private groundMarks(g: Graphics, ps: ProjectedSegment, m: GroundMarks) {
    const { x: x1, y: y1, w: w1 } = ps.near;
    const { x: x2, y: y2, w: w2 } = ps.far;
    if (w1 < m.minHalfWidth || y1 - y2 < 0.5) return;
    const i = ps.segment.index;
    for (let k = 0; k < m.perSide * 2; k++) {
      const side = k % 2 ? 1 : -1;
      const u = m.from + hash(i, k) * (m.to - m.from);
      const f = hash(i, k + 50);
      const x = x1 + (x2 - x1) * f + side * u * (w1 + (w2 - w1) * f);
      const y = y1 + (y2 - y1) * f;
      if (x < -20 || x > this.w + 20) continue;
      const s = Math.max(1, (w1 + (w2 - w1) * f) * m.size * (0.6 + hash(i, k + 100) * 0.8));
      const c = m.colors[Math.floor(hash(i, k + 150) * m.colors.length)] ?? '#000000';
      if (m.shape === 'tuft') {
        for (const b of [-1, 0, 1]) {
          const lean = b * 0.45 * s;
          g.poly([x + b * s * 0.28 - s * 0.12, y, x + b * s * 0.28 + s * 0.12, y, x + b * s * 0.28 + lean, y - s * (b ? 0.8 : 1.1)]).fill(c);
        }
      } else {
        g.ellipse(x, y - s * 0.15, s * 0.5, s * 0.28).fill(c);
        if (hash(i, k + 200) < 0.4) g.ellipse(x + s * 0.7, y - s * 0.05, s * 0.25, s * 0.14).fill(c);
      }
    }
  }

  /**
   * Design's ground drawings off the road (D263, D311): same places as the drawn marks, fewer and bigger.
   * Near segments come first, so when the pool runs out only far marks are left out.
   */
  private groundSprites(ps: ProjectedSegment, m: GroundMarks, tex: Texture[]) {
    const { x: x1, y: y1, w: w1 } = ps.near;
    const { x: x2, y: y2, w: w2 } = ps.far;
    if (w1 < m.minHalfWidth || y1 - y2 < 0.5) return;
    const i = ps.segment.index;
    const per = m.assetPerSide ?? 2;
    for (let k = 0; k < per * 2; k++) {
      if (this.marksUsed >= this.marks.length) return;
      const side = k % 2 ? 1 : -1;
      const u = m.from + hash(i, k) * (m.to - m.from);
      const f = hash(i, k + 50);
      const w = w1 + (w2 - w1) * f;
      const x = x1 + (x2 - x1) * f + side * u * w;
      const y = y1 + (y2 - y1) * f;
      const t = tex[Math.floor(hash(i, k + 150) * tex.length)] as Texture;
      const h = w * (m.assetSize ?? 0.12) * (0.7 + hash(i, k + 100) * 0.6);
      const width = (h * t.width) / t.height;
      if (h < 2 || x + width / 2 < 0 || x - width / 2 > this.w) continue;
      const s = this.marks[this.marksUsed++] as Sprite;
      s.texture = t;
      s.visible = true;
      s.height = h;
      s.width = width * (hash(i, k + 200) < 0.5 ? -1 : 1);
      s.position.set(Math.round(x), Math.round(y));
      s.zIndex = -ps.n;
    }
  }

  /** Segments of the chequered band before each finish line (D350), once per track. */
  private finishSegs: { track: Track; set: Set<number> } | null = null;
  private finishBand(track: Track): Set<number> {
    if (this.finishSegs?.track === track) return this.finishSegs.set;
    const set = new Set<number>();
    const n = track.segments.length;
    for (const i of track.def.startSegments ?? []) for (let k = 1; k < R.finishLine.segments; k++) set.add((((i - k) % n) + n) % n);
    this.finishSegs = { track, set };
    return set;
  }

  private strip(m: RoadMesh, ps: ProjectedSegment, c: { road: string; grass: string; rumble: string; lane: string | null }, chequer = false) {
    const { x: x1, y: y1, w: w1 } = ps.near;
    const { x: x2, y: y2, w: w2 } = ps.far;
    m.rect(0, y2, this.w, y1 - y2, c.grass);
    const r1 = w1 / 8;
    const r2 = w2 / 8;
    m.quad(x1 - w1 - r1, y1, x1 - w1, y1, x2 - w2, y2, x2 - w2 - r2, y2, c.rumble);
    m.quad(x1 + w1 + r1, y1, x1 + w1, y1, x2 + w2, y2, x2 + w2 + r2, y2, c.rumble);
    m.quad(x1 - w1, y1, x1 + w1, y1, x2 + w2, y2, x2 - w2, y2, c.road);
    if (chequer) {
      // Start/finish line: a chequered band across the road, two rows of ten squares per segment, dark and
      // light (D350: dark squares alone vanished on light roads and snow).
      const cols = 10;
      const rows = 2;
      for (let j = 0; j < rows; j++) {
        const ya = y1 + ((y2 - y1) * j) / rows;
        const yb = y1 + ((y2 - y1) * (j + 1)) / rows;
        const xa = x1 + ((x2 - x1) * j) / rows;
        const xb = x1 + ((x2 - x1) * (j + 1)) / rows;
        const wa = w1 + ((w2 - w1) * j) / rows;
        const wb = w1 + ((w2 - w1) * (j + 1)) / rows;
        for (let i = 0; i < cols; i++) {
          const u0 = -1 + (2 * i) / cols;
          const u1 = -1 + (2 * (i + 1)) / cols;
          const dark = (i + ps.segment.index + j) % 2 === 0;
          m.quad(xa + u0 * wa, ya, xa + u1 * wa, ya, xb + u1 * wb, yb, xb + u0 * wb, yb, dark ? R.finishLine.dark : R.finishLine.light);
        }
      }
      return;
    }
    if (c.lane) {
      const l1 = w1 / 40;
      const l2 = w2 / 40;
      m.quad(x1 - l1, y1, x1 + l1, y1, x2 + l2, y2, x2 - l2, y2, c.lane);
    }
  }

  /**
   * Vehicle + separate driver (not mirrored); pose sprites lean left and are mirrored for right turns.
   * States: rollover (the vehicle drawing spins), explosion (blackened), respawn protection (blinking),
   * hit (short red flash), cloud above the head, AgroJet wings and flames.
   */
  private racer(r: Racer, x: number, bottom: number, size: number, clipY: number, time: number) {
    // Each pair has its own size (D258): the combine harvester towers over the lawnmower.
    size *= r.character.scale;
    const t = this.tex.racers.get(r.character.subject);
    if (!t || size < 2 || bottom > clipY + size * 0.5) return;
    if (this.used + 6 > this.pool.length) return;
    if (r.protect > 0 && Math.floor(time * R.flash.blinkHz) % 2 === 0) return;
    // Hit: the vehicle blinks red for hitBlinkSeconds (a single short tint went unnoticed).
    const sinceHit = COMBAT.hitFlashSeconds - r.hitFlash;
    const hitBlink = r.hitFlash > 0 && sinceHit < R.flash.hitBlinkSeconds && Math.floor(sinceHit * R.flash.blinkHz * 1.2) % 2 === 0;
    const tint = r.stun === 'boom' ? BOOM_TINT : hitBlink ? HIT_TINT : 0xffffff;
    // One rounding for the whole racer: the parts are placed at whole-pixel offsets from it, so the
    // driver never shifts by a block against the vehicle.
    x = Math.round(x);
    const lift = r.jetT > 0 ? size * 0.22 : 0;
    // Wheels on the road: the vehicle's ground point (manifest anchor) is a little above its canvas bottom.
    const y0 = Math.round(bottom - lift + (1 - (this.tex.anchors.get(t.vehicle[0] as Texture) ?? 1)) * size);
    // On the move (author 11/12, D269): the vehicle bumps on the road and the driver bounces a little
    // later, each racer out of step with the others; the wheels roll with the distance covered.
    const D = R.drive;
    const moving = Math.min(1, r.speed / (PHYSICS.maxSpeed * 0.3));
    const own = r === this.me ? D.playerShare : 1;
    const ph = r.slot * 1.7;
    const bob = Math.round(Math.sin((time / D.vehiclePeriod) * Math.PI * 2 + ph) * D.vehicleBob * size * moving * own);
    const dBob = Math.round(Math.sin((time / D.driverPeriod) * Math.PI * 2 + ph + 1) * D.driverBob * size * moving * own);
    const sway = Math.sin((time / D.swayPeriod) * Math.PI * 2 + ph) * ((D.swayDegrees * Math.PI) / 180) * moving * own;
    const y = y0 - Math.max(0, bob);
    const roll = r.speed > 0 ? Math.floor(r.distance / D.rollStep) % D.rollPhases : 0;

    // Soft shadow on the ground under the vehicle (author 12/12: the vehicles looked pasted on the road);
    // it stays on the ground when the AgroJet lifts the vehicle.
    const gs = R.groundShadow;
    const shade = this.sprite(groundShadow());
    if (shade) {
      shade.anchor.set(0.5, 0.5);
      shade.width = Math.round(size * gs.width);
      shade.height = Math.max(2, Math.round(size * gs.height));
      shade.position.set(x, Math.round(bottom + (1 - (this.tex.anchors.get(t.vehicle[0] as Texture) ?? 1)) * size - size * gs.lift));
      shade.alpha = gs.alpha;
    }

    if (r.jetT > 0) {
      const kit = this.place(this.tex.sprites.get('lf_wpn_agrojet_kit'), x, y - size * 0.15, size * 0.95, clipY + size);
      if (kit) kit.zIndex -= 0.5;
      for (const dx of [-0.32, 0.32]) this.place(this.tex.sprites.get('lf_fx_flame'), x + dx * size, y + size * 0.12 + Math.sin(time * 40 + dx) * 2, size * 0.3, clipY + size);
    }

    if (r.stun === 'flip') {
      // Rollover: the vehicle drawing turns over once; the driver ducks out of sight.
      const p = 1 - Math.max(0, r.stunT) / content.rules.life.flipStopSeconds;
      const veh = this.sprite(t.vehicle[0]);
      if (!veh) return;
      veh.anchor.set(0.5, 0.5);
      veh.height = size;
      veh.width = (size * veh.texture.width) / veh.texture.height;
      veh.rotation = Math.min(1, p * 1.4) * Math.PI * 2 * (r.dir >= 0 ? 1 : -1);
      veh.position.set(Math.round(x), Math.round(y - size / 2 - Math.sin(Math.min(1, p * 1.4) * Math.PI) * size * 0.35));
      veh.tint = tint;
      return;
    }

    // View among the five, from the smoothed steering, with a little hysteresis so it does not flicker
    // between two neighbours (D269).
    const c = Math.min(2, Math.abs(r.lean) / R.poseBlend.leanPerPose) * 2;
    const last = this.views.get(r.slot) ?? 0;
    const view = r.speed <= 0 ? 0 : Math.abs(c - last) > R.poseBlend.hysteresis ? Math.max(0, Math.min(4, Math.round(c))) : last;
    this.views.set(r.slot, view);
    const toRight = (r.dir || Math.sign(r.lean)) > 0;
    const ownRight = view > 0 && toRight ? (t.right[view] ?? null) : null;
    const flip = view > 0 && toRight && !ownRight;
    if (this.tex.waterKit && !r.jetT) {
      // On the water the vehicle rides the kit (D314): same canvas as the vehicle, drawn under it, tilting
      // with it in the curves and rocking a little more than on the road.
      const k = this.sprite(this.tex.waterKit);
      if (k) {
        const kw = Math.max(2, Math.round((size * k.texture.width) / k.texture.height / 2) * 2);
        k.height = size;
        k.width = flip ? -kw : kw;
        k.position.set(x, Math.round(y0 - bob * 0.5));
        k.rotation = sway * 1.5 + Math.max(-1, Math.min(1, r.lean)) * 0.05;
      }
    }
    if (t.driver && t.seat) {
      // Driver first (behind the vehicle body), as in the prototype.
      // The clothes, hair and ears flutter faster the faster the vehicle goes; still when it stops.
      const fr = t.driverFrames;
      const pace = Math.max(0, Math.min(1, r.speed / PHYSICS.maxSpeed));
      const was = this.flutter.get(r.slot) ?? { phase: r.slot * 0.37, time };
      const phase = was.phase + (pace * Math.max(0, Math.min(0.1, time - was.time)) * fr.length) / DRIVER_FLUTTER.cycle;
      this.flutter.set(r.slot, { phase, time });
      const d = this.sprite(pace > 0.05 && fr.length > 1 ? fr[Math.floor(phase) % fr.length] : t.driver);
      if (d) {
        // Design's race_drive clip (art/anim/lf_anim.json): the driver leans with the steering around
        // its own bottom centre (origin 0.5/1), so it stays seated instead of sliding off the seat.
        const k = size / 512;
        // Continuous between the poses (author 11/12, D264): the driver follows the steering smoothly
        // instead of jumping with the vehicle drawing.
        const c = Math.min(2, Math.abs(r.lean) / R.poseBlend.leanPerPose);
        const at = (arr: number[]) => {
          const i = Math.floor(c);
          const a = arr[i] ?? 0;
          return a + ((arr[Math.min(2, i + 1)] ?? a) - a) * (c - i);
        };
        const side = (r.dir || Math.sign(r.lean)) > 0 ? -1 : 1;
        const shift = at(t.seat.shift) * side * k;
        const angle = ((at(t.seat.lean) * Math.PI) / 180) * side;
        const ds = t.seat.size * k;
        d.anchor.set(0.5, 1);
        d.width = ds;
        d.height = ds;
        // Horizontal seat measured from the centre of the 512 reference canvas, so a vehicle drawn on a
        // wider canvas (more room for the lean in curves) keeps its driver in place.
        d.position.set(x + Math.round((t.seat.x + t.seat.size / 2 - 256) * k + shift), y - Math.max(0, dBob) + Math.round(-size + t.seat.y * k + ds));
        d.rotation = angle + sway;
        d.tint = tint;
      }
    }
    const first = ownRight ?? (t.vehicle[view] as Texture);
    const veh = this.sprite(roll ? (this.tex.rolls.get(first)?.[roll - 1] ?? first) : first);
    if (!veh) return;
    // Height is the 512 reference; width follows the drawing (vehicles may use a wider canvas). An even
    // whole number of pixels: mirrored or not, the drawing's pixels fall on the same grid (it shimmered
    // when mirrored for right turns).
    const vw = Math.max(2, Math.round((size * veh.texture.width) / veh.texture.height / 2) * 2);
    veh.height = size;
    veh.width = flip ? -vw : vw;
    veh.position.set(Math.round(x), Math.round(y));
    veh.tint = tint;
    this.exhaust(r, first, x, y, size, flip ? -vw : vw, time);

    // The hay shield (INT-133, D360): the whole ring while it is on; when it takes a hit, the ring
    // opening for the first half of the break and the straw falling for the second, fading out.
    const breaking = r.shieldT > 0 ? 1 - r.shieldT / COMBAT.shield.breakSeconds : -1;
    const ring = r.shield ? this.tex.shield[0] : breaking >= 0 ? this.tex.shield[breaking < 0.5 ? 1 : 2] : undefined;
    const s = this.sprite(ring);
    if (s) {
      s.height = size;
      s.width = Math.max(2, Math.round((size * s.texture.width) / s.texture.height / 2) * 2);
      s.position.set(Math.round(x), Math.round(y + (breaking >= 0.5 ? (breaking - 0.5) * size * 0.3 : 0)));
      if (breaking >= 0.5) s.alpha = Math.min(1, (1 - breaking) * 3);
    }

    if (r.slowT > 0) {
      // The rain falls and the lightning flashes as in Design's weapon_cloud clip (D319): rain every 0.7 s,
      // a double flash every 3.4 s, each racer at its own moment.
      const frames = this.tex.cloud;
      const flash = trackValue(CLOUD_FLASH, time, r.slot * 1.13) > 0.5;
      const n = CLOUD_RAIN.frames;
      const frame = flash ? frames[n] : frames[Math.floor(((time + r.slot * 0.2) / CLOUD_RAIN.cycle) * n) % n];
      const c = this.place(frame, x, y - size * 0.95 + Math.sin(time * 3) * size * 0.03, size * 0.55, clipY + size);
      if (c) c.alpha = Math.min(1, r.slowT * 2);
    }
  }

  /**
   * Smoke from the exhaust tips of the view shown (D313): puffs that rise, grow and fade, quicker with
   * the revs. Over the followed vehicle small and see-through, like every effect on it (D262).
   */
  private exhaust(r: Racer, view: Texture, x: number, y: number, size: number, width: number, time: number): void {
    const E = R.exhaust;
    const tips = this.tex.exhaust.get(view);
    if (!tips || size < E.minSize || r.stun || r.finished) return;
    const pct = Math.max(0, Math.min(1, r.speed / PHYSICS.maxSpeed));
    const hz = E.hzIdle + (E.hzFull - E.hzIdle) * pct * ((r.gas ?? 1) > 0 ? 1 : 0.4);
    const mine = r === this.me;
    if (r.boostT > 0) {
      // Boosted: a flame on every tip, flickering between Design's two phases (D323).
      const flame = this.tex.sprites.get(BOOST_FLAMES[Math.floor(time * 16 + r.slot) % BOOST_FLAMES.length] as string);
      for (const [fx, fy] of tips) {
        const s = this.sprite(flame);
        if (!s) break;
        const h = size * R.boost.flame * (mine ? E.playerSize : 1);
        s.anchor.set(0.5, 0.93);
        s.height = h;
        s.width = (h * (flame?.width ?? 1)) / (flame?.height ?? 1);
        s.position.set(Math.round(x + (fx - 0.5) * width), Math.round(y - size + fy * size));
      }
    }
    tips.forEach(([fx, fy], i) => {
      for (let k = 0; k < E.puffs; k++) {
        const p = (((time * hz + r.slot * 0.37 + i * 0.29 + k / E.puffs) % 1) + 1) % 1;
        const tex = this.tex.sprites.get(EXHAUST_PUFFS[(Math.floor(time * hz + k + i) + r.slot) % EXHAUST_PUFFS.length] as string);
        const s = this.sprite(tex);
        if (!s) return;
        const h = size * E.size * (0.5 + p) * (mine ? E.playerSize : 1);
        s.anchor.set(0.5, 1);
        s.height = h;
        s.width = (h * (tex?.width ?? 1)) / (tex?.height ?? 1);
        s.position.set(Math.round(x + (fx - 0.5) * width + p * size * E.drift * (fx < 0.5 ? -1 : 1)), Math.round(y - size + fy * size - p * size * E.rise));
        s.alpha = (1 - p) * (mine ? E.playerAlpha : E.alpha);
      }
    });
  }

  destroy(): void {
    // The sky's layers are textures of their own (rasterised for this race): freed with it.
    // Whatever shows a texture goes first, the texture after (the other way round Pixi warned that a
    // texture was destroyed while still bound to a shader).
    this.display.destroy();
    this.hud.destroy({ children: true });
    this.skyRig?.destroy();
    this.roadMesh?.destroy();
    this.world.destroy({ children: true });
    this.target.destroy(true);
  }
}
