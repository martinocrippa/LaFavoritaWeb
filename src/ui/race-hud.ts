// Race HUD for one view, with Design's art (art/ui, INT-004) in the positions of master spec §11.9
// and of Design's mounted HUD (art/tools/build_review.py, hud()): top left portrait and life, top
// centre position, top right lap and time, bottom left weapon, bottom centre speedometer and rev
// counter (+ fuel in Hard/Crazy), bottom right minimap. In split screen the same hierarchy, elements
// ×1.25 relative to the view. Texts and numbers are drawn by the game.
// The portrait always moves (D: "deve far sentire sforzo e colpi"): engine tremble, shake on hits.

import { Container, Graphics, Sprite, Text, type Texture, type TextStyleOptions } from 'pixi.js';
import { popIn, popOut } from './pop.ts';
import { FONT_BUBBLE, FONT_COMIC, FONT_UI } from './fonts.ts';
import { audio, climbOf, engineRpm } from '../audio/audio.ts';
import { COMBAT, PHYSICS, lapLabel, maxSpeedOf, type RaceEvent, type RaceState, type Racer } from '../core/race.ts';
import { content, lineOf, type LineSituation } from '../core/content.ts';
import { SAY_ORDER, lineSituation } from '../core/lines.ts';
import { EXPRESSIONS, portraitId, type Expression } from '../assets/manifest.ts';
import { segmentAt, type Track } from '../engine/track.ts';
import { outlineAt, trackOutline, type Outline } from './minimap.ts';
import type { Rect } from '../render/layout.ts';
import type { TextureStore } from '../render/textures.ts';
import { TitleCard } from './titles.ts';
import renderJson from '../../data/render.json' with { type: 'json' };

const INK = '#222222';
const POSITION_RED = '#A4232E';
const TRACK_LINE = '#8F6C65';
/** HUD art is rasterised at twice the logical size: sharp on a 1920×1080 output. */
const HUD_RES = 2;

export const PLAYER_COLORS = ['#E8508A', '#4F7BA8', '#E9B83C', '#4A7A2F'];

const WEAPON_ICON: Record<string, string> = {
  corn: 'lf_wpn_corn_icon', barrel: 'lf_wpn_barrel_icon', bale: 'lf_wpn_bale_icon', apples: 'lf_wpn_apple_icon',
  cloud: 'lf_wpn_cloud_icon', hen: 'lf_wpn_hen_icon', agrojet: 'lf_wpn_agrojet_icon',
  // The drink (author 11/12, D323).
  drink: 'lf_wpn_drink_icon',
  // The hay shield (INT-133, D360).
  shield: 'lf_wpn_shield_icon',
};

/** The icon beside what hurt the player (INT-129, D356): Design's two for bumps and obstacles, else the weapon's. */
const CAUSE_ICON: Record<string, string> = { ...WEAPON_ICON, bump: 'lf_ui_cause_bump', obstacle: 'lf_ui_cause_obstacle' };
const CAUSE_ICON_SIZE = 30;

/** Icons still to be drawn, and what stands in for them meanwhile. */
const STAND_IN: Record<string, string> = { lf_wpn_drink_icon: 'lf_wpn_fuel_icon' };

/** Design sizes in logical pixels of a 960×540 view (build_review.py, hud()). */
const GAUGES = 'lf_ui_hud_gauges';
const ART: Record<string, number> = {
  lf_ui_hud_portrait_frame: 88, lf_ui_hud_life_frame: 150, lf_ui_hud_life_segment_ok: 13, lf_ui_hud_life_segment_mid: 13,
  lf_ui_hud_life_segment_low: 13, lf_ui_hud_position_plate: 80, lf_ui_hud_lap_plate: 140, lf_ui_hud_slot: 74,
  lf_ui_hud_gauges: 200, lf_ui_hud_needle: 100, lf_ui_hud_fuel_gauge: 70, lf_ui_hud_minimap_frame: 74,
  lf_ui_player_p1: 22, lf_ui_player_p2: 22, lf_ui_player_p3: 22, lf_ui_player_p4: 22,
  lf_fx_feather_white: 120, lf_fx_feather_chestnut: 120, lf_fx_feather_light: 120, lf_ui_results_board: 640,
  lf_ui_bubble_left: 170,
};

/** Hits that flash the view red and make the driver speak (author, D224; line from D229). */
const HIT_EVENTS = new Set(['hit', 'boom', 'flip']);
/** The square boxes (portrait, weapon slot, minimap) a little bigger than Design's (author 11/12, D259). */
const BOX = 1.18;
/** The whole HUD a little bigger than Design's sizes (author 11/12, D260); race titles excluded. */
const HUD_SCALE = 1.1;
/**
 * Needle feel (D269): speedTop = share of the dial at top speed (in the red, never at the stop), speedQuiver
 * degrees of quiver there; follow/rpmDrop how fast the needles move (per second); rpmShake degrees of
 * engine shake, ×(1 + climbShake) on the steepest climbs; rpmTop the furthest the rev needle goes.
 */
const NEEDLES = { speedTop: 0.88, speedQuiver: 1.4, follow: 6, rpmDrop: 14, rpmShake: 2, climbShake: 2.5, rpmTop: 0.95 };

/** Touch layout (D311): top of the weapon slot below the portrait, top of the minimap below the lap plate. */
const TOUCH_SLOT_Y = 16;
const TOUCH_MAP_Y = 76;

/** Race titles (countdown, start cry, finish, win/lose) at this share of Design's size. */
const RACE_TITLE_SCALE = 0.7;
const RED_FLASH = { color: '#FF2A1A', alpha: 0.38, seconds: 0.35 };
/** The driver's line: on screen this long, at most once every `every` s. In split screen the bubble and
 *  its words do not shrink below `minWidth` and `minFont` (logical px; author 14/12: readable with 4 players). */
/** What hurt the player, under the portrait (D349): seconds shown after a hit and after an explosion. */
const CAUSE = { hitSeconds: 1.4, boomSeconds: 3, inSeconds: 0.18, outSeconds: 0.3 };
const HIT_LINE = { seconds: 3, every: 6, inSeconds: 0.22, outSeconds: 0.3, minWidth: 140, minFont: 14 };
/** Design's bubble with the tip on the left (INT-127): tip and text box in fractions of the canvas. */
const SAID_BUBBLE = 'lf_ui_bubble_left';
const SAID_SHAPE = renderJson.bubbles[SAID_BUBBLE] as { tip: number[]; box: number[] };

export function formatTime(t: number): string {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const c = Math.floor((t * 100) % 100);
  return `${m}'${String(s).padStart(2, '0')}"${String(c).padStart(2, '0')}`;
}

export interface HudArt {
  tex: Map<string, Texture>;
  portraits: Map<string, Texture>;
  outline: Outline;
}

/** Rasterises the HUD art once for the race (shared by every view). */
export async function loadHudArt(store: TextureStore, track: Track, subjects: string[], linear: boolean): Promise<HudArt> {
  const tex = new Map<string, Texture>();
  const smooth = { crisp: false, filter: 'linear' as const };
  const jobs: Promise<unknown>[] = [];
  for (const [id, w] of Object.entries(ART)) {
    const e = store.entry(id);
    const h = e ? (w * e.height) / e.width : w;
    jobs.push(store.rasterize(id, w * HUD_RES, h * HUD_RES, smooth).then((t) => tex.set(id, t)));
  }
  // The gauges in each player's vehicle colour (INT-108: Design's accent-* groups, data-tint="vehicle").
  const gauges = Object.entries(ART).find(([id]) => id === GAUGES)?.[1] ?? 200;
  const ge = store.entry(GAUGES);
  for (const color of new Set(subjects.map((s) => content.characters.find((c) => c.subject === s)?.color).filter((c): c is string => !!c))) {
    const gh = ge ? (gauges * ge.height) / ge.width : gauges;
    jobs.push(store.rasterize(GAUGES, gauges * HUD_RES, gh * HUD_RES, { ...smooth, tint: color }).then((t) => tex.set(`${GAUGES}~${color}`, t)));
  }
  for (const id of Object.values(WEAPON_ICON)) {
    const drawn = store.has(id) ? id : STAND_IN[id];
    if (drawn) jobs.push(store.rasterize(drawn, 56 * HUD_RES, 56 * HUD_RES, smooth).then((t) => tex.set(id, t)));
  }
  for (const id of ['lf_ui_cause_bump', 'lf_ui_cause_obstacle']) {
    if (store.has(id)) jobs.push(store.rasterize(id, CAUSE_ICON_SIZE * HUD_RES, CAUSE_ICON_SIZE * HUD_RES, smooth).then((t) => tex.set(id, t)));
  }
  const portraits = new Map<string, Texture>();
  for (const s of subjects) {
    for (const ex of EXPRESSIONS) {
      const id = portraitId(store.data, s, ex) ?? (store.has(`lf_chr_${s}_bust`) ? `lf_chr_${s}_bust` : `lf_chr_${s}_portrait_${ex}`);
      jobs.push(store.rasterize(id, 72 * HUD_RES, 72 * HUD_RES, smooth).then((t) => portraits.set(`${s}:${ex}`, t)));
    }
  }
  await Promise.all(jobs);
  return { tex, portraits, outline: trackOutline(track, linear) };
}

export interface HudOptions {
  /** Index of the human player (0–3): colour and marker. */
  player: number;
  /** Split screen: same hierarchy, elements ×1.25 relative to the view. */
  compact: boolean;
  fuel: boolean;
  minimap: boolean;
  /** Main colour of the player's vehicle, echoed by the speedometer (D260). */
  color: string;
  /** Played with the touch buttons (INT-054): the weapon slot goes under the portrait and the minimap
   *  under the lap plate, out of the thumbs' way (Design's proposal, D311). */
  touch?: boolean;
}

export class RaceHud {
  private readonly root = new Container();
  private readonly art: HudArt;
  private readonly k: number;
  private readonly rect: Rect;
  private readonly opts: HudOptions;
  private readonly portrait = new Sprite();
  private readonly portraitBox = new Container();
  private readonly segments: Sprite[] = [];
  private readonly pos: Text;
  private readonly posOf: Text;
  private readonly posCentre: number;
  private readonly lap: Text;
  private readonly time: Text;
  private readonly weapon = new Sprite();
  private readonly speedNeedle: Sprite;
  private readonly rpmNeedle: Sprite;
  private readonly fuelNeedle: Sprite | null = null;
  private readonly map = new Graphics();
  private readonly mapBox: { x: number; y: number; s: number };
  private readonly markers: Sprite[] = [];
  private readonly title: TitleCard;
  private readonly feathers: Sprite[] = [];
  private readonly last = new Map<Text, string>();
  private mood: { ex: Expression; until: number } = { ex: 'idle', until: 0 };
  private readonly flash = new Graphics();
  private flashT = 0;
  /** What hurt the player (D349), under the portrait; its time left and its full time. */
  private readonly cause: Text;
  private readonly causeIcon = new Sprite();
  private readonly causeBox = new Container();
  private causeT = 0;
  private causeLife = 1;
  private readonly said = new Container();
  private readonly saidText: Text;
  private readonly saidBubble: Sprite;
  private readonly saidBubbleH: number;
  /** Where the bubble's tip touches the portrait frame: the bubble grows from there. */
  private readonly saidTip: { x: number; y: number };
  private saidT = 0;
  private saidNext = 0;
  private shownLife = -1;
  /** Needles as shown: they sweep towards their value instead of jumping (gear shifts, D269). */
  private speedShown = 0;
  private rpmShown = 0;

  constructor(parent: Container, rect: Rect, art: HudArt, opts: HudOptions) {
    this.rect = rect;
    this.art = art;
    this.opts = opts;
    this.k = Math.min(rect.width / 960, rect.height / 540) * (opts.compact ? 1.25 : 1) * HUD_SCALE;
    parent.addChild(this.root);
    const K = (v: number) => v * this.k;
    const W = rect.width;
    const H = rect.height;

    // Red flash over the whole view when this player is hit, under the HUD.
    this.flash.rect(0, 0, W, H).fill(RED_FLASH.color);
    this.flash.alpha = 0;
    this.root.addChild(this.flash);

    // Top left: portrait (animated) inside its frame, player marker, life.
    const B = BOX;
    const lifeX = 88 * (B - 1);
    this.portraitBox.position.set(K(10 + 44 * B), K(10 + 44 * B));
    this.portrait.anchor.set(0.5);
    this.portraitBox.addChild(this.portrait);
    this.root.addChild(this.portraitBox);
    this.put('lf_ui_hud_portrait_frame', K(10), K(10), K(88 * B));
    this.put(`lf_ui_player_p${opts.player + 1}`, K(10 + 72 * B), K(10 + 68 * B), K(22));
    const lifeFrame = this.put('lf_ui_hud_life_frame', K(104 + lifeX), K(14), K(150));
    for (let i = 0; i < 10; i++) {
      const s = this.put('lf_ui_hud_life_segment_ok', K(109 + lifeX + i * 14), K(19), K(13));
      this.segments.push(s);
    }

    // The driver's line: bubble out of the portrait frame, its tip on the frame's right edge (INT-127),
    // as high as the portrait's middle but always under the life bar.
    const bubbleW = Math.max(K(170), HIT_LINE.minWidth);
    const bubble = this.put(SAID_BUBBLE, 0, 0, bubbleW);
    this.root.removeChild(bubble);
    const [tx, ty] = SAID_SHAPE.tip as [number, number];
    const tipY = Math.max(K(10 + 44 * B), lifeFrame.y + lifeFrame.height + K(3) + ty * bubble.height);
    this.saidTip = { x: K(10 + 88 * B) - K(1), y: tipY };
    bubble.x = this.saidTip.x - tx * bubbleW;
    this.saidBubble = bubble;
    this.saidBubbleH = bubble.height;
    const font = Math.round(Math.max(K(16), HIT_LINE.minFont));
    this.saidText = new Text({
      text: '',
      resolution: 2,
      style: { fontFamily: FONT_BUBBLE, fontSize: font, fill: '#222222', align: 'center', wordWrap: true, wordWrapWidth: bubbleW * (SAID_SHAPE.box[2] as number), lineHeight: font },
    });
    this.saidText.anchor.set(0.5);
    this.fitSaid();
    this.said.addChild(bubble, this.saidText);
    // It grows from its tip, by the portrait (pop in, shrink out).
    this.said.pivot.set(this.saidTip.x, this.saidTip.y);
    this.said.position.set(this.saidTip.x, this.saidTip.y);
    this.said.visible = false;
    this.root.addChild(this.said);

    // What hurt the player, under the portrait frame (D349: "why did I blow up?").
    this.cause = new Text({
      text: '',
      resolution: 2,
      style: { fontFamily: FONT_COMIC, fontSize: Math.round(Math.max(K(22), 16)), fill: '#F4EEE2', stroke: { color: '#222222', width: Math.max(K(6), 4), join: 'round' } },
    });
    this.cause.anchor.set(0, 0.5);
    this.causeIcon.anchor.set(0, 0.5);
    this.causeBox.position.set(K(12), K(10 + 88 * B) + K(18));
    this.causeBox.visible = false;
    this.causeBox.addChild(this.causeIcon, this.cause);
    this.root.addChild(this.causeBox);

    const style = (size: number, fill: string, extra: Partial<TextStyleOptions> = {}): TextStyleOptions => ({
      fontFamily: FONT_UI, fontWeight: '700', fontStyle: 'italic', fontSize: Math.round(size), fill, ...extra,
    });
    // Top centre: position on its plate (text box from build_review.py TEXT_BOX).
    const plate = this.put('lf_ui_hud_position_plate', W / 2 - K(40), K(8), K(80));
    this.pos = new Text({ text: '', style: style(K(52), POSITION_RED) });
    this.pos.anchor.set(0.5);
    this.pos.position.set(plate.x + plate.width * (94 / 192), plate.y + plate.height * (79 / 162));
    this.posCentre = this.pos.x;
    // How many race, smaller, right after the place: "7/12", the two centred together in the plate (D269).
    this.posOf = new Text({ text: '', style: style(K(20), INK) });
    this.posOf.anchor.set(0, 1);
    this.posOf.y = plate.y + plate.height * 0.8;
    this.root.addChild(this.pos, this.posOf);

    // Top right: lap and time on the plate.
    this.put('lf_ui_hud_lap_plate', W - K(150), K(10), K(140));
    this.lap = new Text({ text: '', style: style(K(19), INK) });
    this.lap.anchor.set(0, 0.78);
    this.lap.position.set(W - K(104), K(30));
    this.time = new Text({ text: '', style: style(K(19), INK) });
    this.time.anchor.set(0, 0.78);
    this.time.position.set(W - K(104), K(55));
    this.root.addChild(this.lap, this.time);

    // Bottom left: weapon slot.
    const slotY = opts.touch ? K(TOUCH_SLOT_Y + 80 * B) : H - K(10 + 74 * B);
    this.put('lf_ui_hud_slot', K(10), slotY, K(74 * B));
    this.weapon.position.set(K(10 + 9 * B), slotY + K(9 * B));
    this.root.addChild(this.weapon);

    // Bottom centre: speedometer and rev counter, analog needles (pivot at 12/120 of the needle).
    const gw = K(200);
    const gh = (gw * 156) / 440;
    const gx = W / 2 - gw / 2;
    const gy = H - gh - K(4);
    this.put(this.art.tex.has(`${GAUGES}~${opts.color}`) ? `${GAUGES}~${opts.color}` : GAUGES, gx, gy, gw);
    const gs = gw / 440;
    const needle = (dx: number, dy: number, len: number) => {
      const n = new Sprite(this.art.tex.get('lf_ui_hud_needle'));
      const L = (len * gs * 120) / 102;
      n.anchor.set(12 / 120, 0.5);
      n.width = L;
      n.height = (L * 24) / 120;
      n.position.set(gx + dx * gs, gy + dy * gs);
      this.root.addChild(n);
      return n;
    };
    // The rims, hubs and band are in the vehicle's colour in the drawing itself (INT-108).
    this.speedNeedle = needle(150, 138, 84);
    this.rpmNeedle = needle(340, 138, 56);
    if (opts.fuel) {
      const fw = K(70);
      const fh = (fw * 104) / 160;
      const fx = gx + gw + K(4);
      const fy = H - fh - K(4);
      this.put('lf_ui_hud_fuel_gauge', fx, fy, fw);
      const n = new Sprite(this.art.tex.get('lf_ui_hud_needle'));
      const L = fw * 0.42;
      n.anchor.set(12 / 120, 0.5);
      n.width = L;
      n.height = (L * 24) / 120;
      n.position.set(fx + fw * 0.5, fy + fh * 0.86);
      this.root.addChild(n);
      this.fuelNeedle = n;
    }

    // Bottom right: minimap generated from the track (INT-012).
    const ms = K(74 * B);
    this.mapBox = { x: W - K(10 + 74 * B), y: opts.touch ? K(TOUCH_MAP_Y) : H - K(10 + 74 * B), s: ms };
    if (opts.minimap) {
      this.put('lf_ui_hud_minimap_frame', this.mapBox.x, this.mapBox.y, ms);
      this.root.addChild(this.map);
      drawOutline(this.map, art.outline, this.mapBox.x + ms * 0.2, this.mapBox.y + ms * 0.2, ms * 0.6, Math.max(1.5, K(3)));
    }

    // Centre: big titles (countdown, start cry, finish, win/lose), INT-029.
    // Smaller than Design's sizes: they covered the road (author 11/12, D259).
    this.title = new TitleCard(this.root, { width: W, height: H }, (this.k / (opts.compact ? 1.25 : 1) / HUD_SCALE) * RACE_TITLE_SCALE);

    // Hen hit: feathers across the view for a moment (spec §8.2, "breve oscuramento").
    for (let i = 0; i < 7; i++) {
      const f = this.put(['lf_fx_feather_white', 'lf_fx_feather_chestnut', 'lf_fx_feather_light'][i % 3] as string, 0, 0, K(120) * (1 + (i % 3) * 0.4));
      f.anchor.set(0.5);
      f.visible = false;
      this.feathers.push(f);
    }
  }

  /** Bubble as tall as the words need (three lines: taller), tip still on the portrait, words in its box. */
  private fitSaid(): void {
    const b = this.saidBubble;
    const [bx, by, bw, bh] = SAID_SHAPE.box as [number, number, number, number];
    b.height = Math.max(this.saidBubbleH, this.saidText.height / (bh * 0.9));
    b.y = this.saidTip.y - (SAID_SHAPE.tip[1] as number) * b.height;
    this.saidText.position.set(b.x + (bx + bw / 2) * b.width, b.y + (by + bh / 2) * b.height);
  }

  private put(id: string, x: number, y: number, w: number): Sprite {
    const s = new Sprite(this.art.tex.get(id));
    s.position.set(x, y);
    s.width = w;
    s.height = s.texture ? (w * s.texture.height) / s.texture.width : w;
    this.root.addChild(s);
    return s;
  }

  private set(t: Text, value: string) {
    if (this.last.get(t) === value) return;
    this.last.set(t, value);
    t.text = value;
  }

  /** Expression from what is happening (spec §11.9: effort, hits, overtakes). */
  private expression(race: RaceState, r: Racer, events: RaceEvent[]): Expression {
    for (const e of events) {
      if (e.slot !== r.slot) continue;
      if (e.type === 'fire') this.mood = { ex: 'signature', until: race.time + 0.9 };
      else if (e.type === 'overtake' || e.type === 'pickup') this.mood = { ex: 'happy', until: race.time + 0.8 };
      else if (e.type === 'overtaken') this.mood = { ex: 'angry', until: race.time + 0.8 };
    }
    if (r.stun === 'boom' || r.stun === 'flip' || r.hitFlash > COMBAT.hitFlashSeconds - 0.6) return 'hit';
    if (r.finished) return r.place === 1 ? 'happy' : 'idle';
    if (r.life <= 30 || r.stun === 'fuel') return 'afraid';
    if (race.time < this.mood.until) return this.mood.ex;
    const seg = segmentAt(race.track, r.distance);
    // Effort only when it is real: off the road, on a steep climb, or pulling away from a standstill.
    const L = race.track.def.segmentLength;
    const steep = (seg.y2 - seg.y1) / L > 0.06;
    if (r.speed > 0 && race.countdown <= 0 && (Math.abs(r.x) > 1.05 || steep || r.speed < PHYSICS.maxSpeed * 0.3)) return 'effort';
    return 'idle';
  }

  /** dt: real seconds since the last frame (0 while paused), for the title animation. */
  update(race: RaceState, slot: number, events: RaceEvent[], players: Racer[], dt = 1 / 60): void {
    const r = race.racers[slot];
    if (!r) return;
    const K = (v: number) => v * this.k;
    const subject = r.character.subject;

    // Portrait: expression and movement.
    const ex = this.expression(race, r, events);
    const t = this.art.portraits.get(`${subject}:${ex}`) ?? this.art.portraits.get(`${subject}:idle`);
    if (t && this.portrait.texture !== t) this.portrait.texture = t;
    this.portrait.width = K(72 * BOX);
    this.portrait.height = K(72 * BOX);
    const pct = r.speed / maxSpeedOf(r);
    const hit = r.hitFlash > COMBAT.hitFlashSeconds - 0.3;
    const tremble = race.countdown > 0 ? 0.3 : 0.4 + pct * 1.2;
    this.portraitBox.position.set(
      K(10 + 44 * BOX) + (hit ? (Math.random() - 0.5) * K(8) : Math.sin(race.time * 37) * K(tremble) * 0.5),
      K(10 + 44 * BOX) + Math.sin(race.time * 29) * K(tremble) + (ex === 'effort' ? Math.sin(race.time * 9) * K(1) : 0),
    );
    this.portraitBox.rotation = hit ? (Math.random() - 0.5) * 0.12 : 0;
    this.portraitBox.scale.set(1, ex === 'happy' ? 1 + Math.abs(Math.sin(race.time * 10)) * 0.05 : 1);

    // Life: 10 segments, colour and count (spec §11.9: not by colour alone).
    const life = r.life / content.rules.life.max;
    if (life !== this.shownLife) {
      this.shownLife = life;
      const id = life > 0.5 ? 'lf_ui_hud_life_segment_ok' : life > 0.25 ? 'lf_ui_hud_life_segment_mid' : 'lf_ui_hud_life_segment_low';
      const on = Math.round(10 * life);
      this.segments.forEach((s, i) => {
        s.visible = i < on;
        const tx = this.art.tex.get(id);
        if (tx) s.texture = tx;
      });
    }

    this.set(this.pos, String(r.place));
    this.set(this.posOf, `/${race.racers.length}`);
    const total = this.pos.width + this.posOf.width;
    this.pos.x = this.posCentre - total / 2 + this.pos.width / 2;
    this.posOf.x = this.pos.x + this.pos.width / 2;
    this.set(this.lap, lapLabel(race, r, content.texts.lap));
    this.set(this.time, formatTime(r.finished ? r.finishTime : race.time));

    // Weapon slot.
    const icon = r.weapon ? this.art.tex.get(WEAPON_ICON[r.weapon] ?? '') : undefined;
    this.weapon.visible = !!icon;
    if (icon && this.weapon.texture !== icon) this.weapon.texture = icon;
    this.weapon.width = K(56 * BOX);
    this.weapon.height = K(56 * BOX);

    // Needles: half dial from left (0) to right (max).
    // Like a real car (author 11/12, D269): at top speed the needle sits in the red and quivers with
    // the engine, never at the end stop. The rev counter follows the road and the pedal: it climbs and
    // drops with the gears, labours uphill (higher, shaking), falls back off the gas.
    const N = NEEDLES;
    const k = Math.min(1, dt * N.follow);
    this.speedShown += (Math.min(1, Math.max(0, pct)) * N.speedTop - this.speedShown) * k;
    const atTop = Math.max(0, (pct - 0.9) / 0.1);
    const quiver = Math.sin(race.time * 31) * N.speedQuiver * atTop + Math.sin(race.time * 17 + 1) * N.speedQuiver * 0.5 * atTop;
    this.speedNeedle.angle = -180 + this.speedShown * 180 + quiver;
    const climb = climbOf(segmentAt(race.track, r.distance), race.track.def.segmentLength);
    const rpm = engineRpm(pct, race.countdown > 0, !!r.stun, climb, r.gas ?? 1);
    // The fall at a shift is quick, the climb in a gear follows the engine.
    this.rpmShown += (rpm - this.rpmShown) * Math.min(1, dt * (rpm < this.rpmShown ? N.rpmDrop : N.follow));
    const shake = N.rpmShake * (1 + climb * N.climbShake);
    this.rpmNeedle.angle = -180 + Math.min(N.rpmTop, this.rpmShown) * 180 + (Math.random() - 0.5) * shake;
    if (this.fuelNeedle) this.fuelNeedle.angle = -150 + Math.max(0, Math.min(1, r.fuel / r.fuelMax)) * 120;

    // Minimap markers: humans with their marker, AI as small dots.
    if (this.opts.minimap) this.updateMarkers(race, players, this.mapBox, this.k);

    // Centre: countdown numbers one per second, then the start cry; the player's finish; win or lose
    // when the race is over (the results board follows).
    const words = content.texts.start;
    const numbers = words.length - 1;
    // First wins; second and third are on the podium (D348, play-test 21/12: "it says you lost but you
    // are on the podium"); further back, a race no human wins is lost by everyone: "fine partita"
    // (author, D228); when another human wins, the others have simply lost.
    if (race.over) {
      const humanWon = race.racers.some((o) => o.human && o.place === 1);
      if (r.place === 1) this.title.show('lf_ui_title_win', content.texts.win, 60);
      // Silver and bronze outlines for second and third (INT-130, D358).
      else if (r.place <= 3) this.title.show(r.place === 2 ? 'lf_ui_title_podium_2' : 'lf_ui_title_podium_3', content.texts.onPodium ?? content.texts.win, 60);
      else if (humanWon) this.title.show('lf_ui_title_lose', content.texts.lose, 60);
      else this.title.show('lf_ui_title_gameover', content.texts.gameOver, 60);
    }
    else if (r.finished) this.title.show('lf_ui_title_finish', content.texts.finish, 1.6);
    else if (race.countdown > 0) {
      const i = Math.max(0, Math.min(numbers - 1, numbers - Math.ceil(race.countdown)));
      this.title.show('lf_ui_title_go', words[i] ?? '', 0.4);
    } else if (race.time < 1) this.title.show('lf_ui_title_go', words[numbers] ?? '', 1.2);
    this.title.update(dt);

    // Hit: red flash on the view. Now and then the driver says a line in a bubble under the life: hit,
    // flipped, hitting someone, overtaking, a weapon picked up (INT-125), the most important of the frame.
    let say: LineSituation | null = null;
    for (const e of events) {
      if (!r.human) break;
      if (e.slot === r.slot && HIT_EVENTS.has(e.type)) this.flashT = RED_FLASH.seconds;
      const s = lineSituation(e, r.slot);
      if (s && (!say || SAY_ORDER.indexOf(s) < SAY_ORDER.indexOf(say))) say = s;
    }
    if (say && race.time >= this.saidNext && !r.finished) {
      this.saidText.text = lineOf(r.character, say);
      audio.line(r.character.subject, say, this.saidText.text);
      this.fitSaid();
      this.saidT = HIT_LINE.seconds;
      this.saidNext = race.time + HIT_LINE.every;
    }
    // What hurt: the last hit or explosion of this player in the frame (an explosion wins).
    if (r.human) {
      const words = content.texts.causes ?? {};
      let boom = false;
      let what = '';
      let item = '';
      for (const e of events) {
        if (e.slot !== r.slot) continue;
        // The hay shield took the hit (D360): its icon and word, as for a hit.
        if (e.type === 'parry' && words.parry && !boom) {
          what = words.parry;
          item = 'shield';
          continue;
        }
        if ((e.type !== 'hit' && e.type !== 'boom' && e.type !== 'flip') || !e.item || !words[e.item]) continue;
        if (boom && e.type !== 'boom') continue;
        boom = e.type === 'boom';
        what = words[e.item]!;
        item = e.item;
      }
      if (what) {
        const icon = this.art.tex.get(CAUSE_ICON[item] ?? '');
        this.causeIcon.visible = !!icon;
        if (icon) {
          this.causeIcon.texture = icon;
          this.causeIcon.width = this.causeIcon.height = K(CAUSE_ICON_SIZE);
        }
        this.cause.x = icon ? K(CAUSE_ICON_SIZE + 4) : 0;
        this.cause.text = boom ? `${words.ko ?? 'KO:'} ${what}` : what;
        this.cause.style.fill = boom ? '#FFB020' : '#F4EEE2';
        this.causeLife = this.causeT = boom ? CAUSE.boomSeconds : CAUSE.hitSeconds;
      }
    }
    this.causeT = Math.max(0, this.causeT - dt);
    this.causeBox.visible = this.causeT > 0;
    if (this.causeBox.visible) {
      const going = popOut(this.causeT, CAUSE.outSeconds);
      this.causeBox.scale.set(popIn(this.causeLife - this.causeT, CAUSE.inSeconds) * going.scale);
      this.causeBox.alpha = going.alpha;
    }
    this.flashT = Math.max(0, this.flashT - dt);
    this.flash.alpha = (this.flashT / RED_FLASH.seconds) * RED_FLASH.alpha;
    this.saidT = Math.max(0, this.saidT - dt);
    this.said.visible = this.saidT > 0;
    if (this.said.visible) {
      // Pops in with a bounce and shrinks away fading (author 12/12: it was switched on and off).
      const going = popOut(this.saidT, HIT_LINE.outSeconds);
      this.said.scale.set(popIn(HIT_LINE.seconds - this.saidT, HIT_LINE.inSeconds) * going.scale);
      this.said.alpha = going.alpha;
    }

    // Feathers while blinded.
    const blind = r.blindT > 0 && r.human;
    this.feathers.forEach((f, i) => {
      f.visible = blind;
      if (!blind) return;
      const a = race.time * (0.6 + i * 0.13) + i * 1.7;
      f.position.set(this.rect.width * (0.15 + ((i * 0.137 + a * 0.05) % 0.7)), this.rect.height * (0.2 + ((i * 0.21 + a * 0.12) % 0.6)));
      f.rotation = a;
      f.alpha = Math.min(1, r.blindT * 1.5);
    });
  }

  private updateMarkers(race: RaceState, players: Racer[], box: { x: number; y: number; s: number }, k: number) {
    this.map.clear();
    drawOutline(this.map, this.art.outline, box.x + box.s * 0.2, box.y + box.s * 0.2, box.s * 0.6, Math.max(1.5, 3 * k));
    for (const o of race.racers) {
      if (o.human) continue;
      const p = outlineAt(race.track, this.art.outline, o.distance);
      this.map.circle(box.x + box.s * (0.2 + p.x * 0.6), box.y + box.s * (0.2 + p.y * 0.6), Math.max(1.5, 3 * k)).fill(INK);
    }
    players.forEach((o, i) => {
      let m = this.markers[i];
      if (!m) {
        m = new Sprite(this.art.tex.get(`lf_ui_player_p${i + 1}`));
        m.anchor.set(0.5);
        this.root.addChild(m);
        this.markers[i] = m;
      }
      const p = outlineAt(race.track, this.art.outline, o.distance);
      m.position.set(box.x + box.s * (0.2 + p.x * 0.6), box.y + box.s * (0.2 + p.y * 0.6));
      m.width = m.height = 12 * k;
    });
  }
}

function drawOutline(g: Graphics, o: Outline, x: number, y: number, s: number, width: number) {
  const pts = o.points;
  const step = Math.max(1, Math.floor(pts.length / 160));
  g.moveTo(x + pts[0]!.x * s, y + pts[0]!.y * s);
  for (let i = step; i < pts.length; i += step) g.lineTo(x + pts[i]!.x * s, y + pts[i]!.y * s);
  g.closePath();
  g.stroke({ color: TRACK_LINE, width, join: 'round', cap: 'round' });
}

/** Shared minimap in the free cell of the three-player layout (canvas/Production.dc.html). */
export class SharedMinimap {
  private readonly g = new Graphics();
  private readonly markers: Sprite[] = [];
  private readonly box: { x: number; y: number; s: number };
  private readonly art: HudArt;

  constructor(parent: Container, cell: Rect, art: HudArt) {
    this.art = art;
    const s = Math.min(cell.width, cell.height) * 0.86;
    this.box = { x: cell.x + (cell.width - s) / 2, y: cell.y + (cell.height - s) / 2, s };
    const bg = new Graphics().rect(cell.x, cell.y, cell.width, cell.height).fill('#D8C9A4');
    const frame = new Sprite(art.tex.get('lf_ui_hud_minimap_frame'));
    frame.position.set(this.box.x, this.box.y);
    frame.width = frame.height = s;
    parent.addChild(bg, frame, this.g);
  }

  update(race: RaceState, players: Racer[]): void {
    const { x, y, s } = this.box;
    this.g.clear();
    drawOutline(this.g, this.art.outline, x + s * 0.2, y + s * 0.2, s * 0.6, 6);
    for (const o of race.racers) {
      if (o.human) continue;
      const p = outlineAt(race.track, this.art.outline, o.distance);
      this.g.circle(x + s * (0.2 + p.x * 0.6), y + s * (0.2 + p.y * 0.6), 4).fill(INK);
    }
    players.forEach((o, i) => {
      let m = this.markers[i];
      if (!m) {
        m = new Sprite(this.art.tex.get(`lf_ui_player_p${i + 1}`));
        m.anchor.set(0.5);
        m.width = m.height = 22;
        this.g.parent?.addChild(m);
        this.markers[i] = m;
      }
      const p = outlineAt(race.track, this.art.outline, o.distance);
      m.position.set(x + s * (0.2 + p.x * 0.6), y + s * (0.2 + p.y * 0.6));
    });
  }
}
