// Main page, menu, password, options, mode/difficulty and track choice (M3), laid out as in
// Design's flow compositions (art/review.html, "Flusso 1–2", "Password"; positions from
// art/tools/build_review.py) with the layout data of art/ui/lf_ui_menu.json. Every word comes from
// data/texts.json (D217).

import { CanvasTextMetrics, Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import { portraitId, type Expression } from '../assets/manifest.ts';
import menuJson from '../../art/ui/lf_ui_menu.json' with { type: 'json' };
import { content, type Difficulty } from '../core/content.ts';
import { championshipOpen, openTracks, tryPassword, type ChampionshipId, type SaveData, type Settings } from '../core/progress.ts';
import type { NavPress } from '../input/menu-nav.ts';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH } from '../render/layout.ts';
import { TitleCard } from '../ui/titles.ts';
import { ArtSet, MENU_ITEM_ART, MenuList, MenuTitle, label, type MenuEntry, type Screen } from './kit.ts';
import { audio } from '../audio/audio.ts';
import { CLIPS, type AnimTrack } from '../render/anim-tracks.ts';
import { Rig } from '../render/rig.ts';
import { FONT_COMIC } from '../ui/fonts.ts';
import { popIn, popOut } from '../ui/pop.ts';

const W = LOGICAL_WIDTH;
const H = LOGICAL_HEIGHT;
const confirmed = (p: NavPress[]) => p.some((x) => x.nav === 'confirm');
const backed = (p: NavPress[]) => p.some((x) => x.nav === 'back');

/** Vertical list centred on the screen's right half, as in Design's menu (x 500, width 360). */
function menuList(art: ArtSet, entries: MenuEntry[], stagger = 0.18): MenuList {
  const w = 360;
  const h = art.heightOf('lf_ui_menu_item_default', w);
  const step = entries.length > 3 ? 108 : 120;
  const y = Math.max(16, (H - (entries.length - 1) * step - h) / 2 + 20);
  return new MenuList(art, entries, 500, y, w, step, 1, 0, stagger);
}

// ---------------------------------------------------------------- main page

/** The four-way brawl of the main page: limbs out of the dust cloud, rotated outwards (INT-030). */
const BRAWL: [piece: string, angle: number][] = [
  ['baldo_arm', 200], ['alfonso_leg', 150], ['peppino_arm', -125], ['duccio_leg', 30],
  ['peppino_leg', 100], ['baldo_leg', 60], ['duccio_wing', -20], ['pitchfork', -60],
];
const CLOUD = { cx: 480, cy: 300, rx: 100, ry: 76 };

/**
 * Faces popping out of the heap (author's playtest 11/12, D259): the four brawlers' portraits pop
 * out on the dust cloud, change expression while out, then duck back in. Slot = where the face
 * rests when out (x, y), the direction it comes out from (dx, dy) and its tilt.
 */
const FACES: { who: string; x: number; y: number; dx: number; dy: number; tilt: number; t0: number }[] = [
  { who: 'baldo', x: 405, y: 250, dx: -0.6, dy: -1, tilt: -0.25, t0: 0.2 },
  { who: 'peppino', x: 548, y: 350, dx: 1, dy: 0.3, tilt: 0.35, t0: 0.35 },
  { who: 'duccio', x: 560, y: 245, dx: 0.6, dy: -1, tilt: 0.25, t0: 3.2 },
  { who: 'alfonso', x: 420, y: 345, dx: -1, dy: 0.3, tilt: -0.35, t0: 3.35 },
];
const FACE_SIZE = 112;
/** Entrance and exit of the brawl faces (author 12/12): bounce in, shrink and fade out, squash at each
 *  new expression (shown for moodSeconds). */
const FACE_POP = { inSeconds: 0.28, overshoot: 2.2, outSeconds: 0.32, moodSeconds: 0.7, squashSeconds: 0.14, squash: 0.12 };
/** Design's faces drawn for the brawl (D317, INT-108): head out of the dust, no cut or ring needed. */
const RISSA_FACE_SIZE = 132;
const rissaFace = (who: string, ex: Expression) => `lf_fx_rissa_face_${who}_${ex}`;
const FACE_MOODS: Expression[] = ['angry', 'hit', 'effort', 'afraid', 'signature'];
/** One face's cycle: out (0.2 s), shouting and changing face, back in (0.2 s), then hidden. */
/** Two faces at a time, on a diagonal so they never cover each other; the two pairs take turns for as
 *  long as the page shows (author 11/12). With Design's faces every turn brings out other drivers. */
const FACE_CYCLE = 6;
const FACE_OUT = 2.8;
/**
 * What the brawl throws out (author 11/12, D259): the hens of Design's four colours (D247) and farm
 * things, at random moments. Id, width on screen, chance weight; hens fly away losing feathers.
 */
const THROWN: { id: string; w: number; weight: number }[] = [
  { id: 'lf_chr_hen_fly', w: 120, weight: 2 },
  { id: 'lf_chr_hen_red_fly', w: 120, weight: 1 },
  { id: 'lf_chr_hen_black_fly', w: 120, weight: 1 },
  { id: 'lf_chr_hen_buff_fly', w: 120, weight: 1 },
  { id: 'lf_wpn_apple', w: 44, weight: 2 },
  { id: 'lf_wpn_corn_icon', w: 60, weight: 2 },
  { id: 'lf_fx_debris_wood', w: 70, weight: 2 },
  { id: 'lf_wpn_repair_icon', w: 56, weight: 1 },
  { id: 'lf_wpn_barrel', w: 60, weight: 1 },
  { id: 'lf_prop_sheep_run', w: 110, weight: 1 },
  { id: 'lf_fx_quill', w: 60, weight: 1 },
];
const isHen = (id: string) => id.startsWith('lf_chr_hen');
/**
 * Every drawing Design adds as `lf_fx_thrown_<thing>` (vehicle pieces, tools: INT-056) joins the
 * throws by itself, at this width and weight; no code change needed.
 */
const THROWN_PREFIX = 'lf_fx_thrown_';
const THROWN_EXTRA = { w: 64, weight: 2 };
function thrownKinds(m: { assets: { id: string }[] }): { id: string; w: number; weight: number }[] {
  const extra = m.assets.filter((a) => a.id.startsWith(THROWN_PREFIX)).map((a) => ({ id: a.id, ...THROWN_EXTRA }));
  return [...THROWN, ...extra];
}
/** Seconds between two throws, at random in this range. */
const THROW_EVERY: [number, number] = [1.2, 3];
/** Things land on the dirt in front (y range) and stay there with a shadow; at most this many. */
const LAND_Y: [number, number] = [440, 515];
const GRAVITY = 380;
interface Thrown { s: Sprite; shadow: Graphics; hen: boolean; x: number; y: number; vx: number; vy: number; spin: number; age: number; size: number; landY: number; landed: boolean; restT: number }
const FEATHERS = ['lf_fx_feather_white', 'lf_fx_feather_light', 'lf_fx_feather_chestnut'];
/** Feathers in flight: position, speed, spin, age. */
interface Feather { s: Sprite; x: number; y: number; vx: number; vy: number; spin: number; age: number; life: number }

export class TitleScreen implements Screen {
  readonly root = new Container();
  private readonly limbs: { s: Sprite; a: number; phase: number; scale: number; next: number; out: number; target: number }[] = [];
  private readonly faces: { s: Container; face: Sprite; slot: (typeof FACES)[number]; moods: Texture[]; turn: number }[] = [];
  /** Design's brawl faces of every driver, by subject (empty when they are missing). */
  private readonly crowd = new Map<string, Texture[]>();
  private cloudScale = 1;
  private readonly cloud: Sprite;
  private readonly henFly: Sprite;
  private readonly thrown: Thrown[] = [];
  /** Shadows of the thrown things, on the ground under everything else. */
  private readonly shadows = new Container();
  private nextThrow = 0.6;
  private henShare = 0.4;
  private readonly henSplat: Sprite;
  private readonly feathers: Feather[] = [];
  private readonly press: Container;
  private readonly pressScale: number;
  private readonly logo: TitleCard;
  private t = 0;
  /** Seconds since START was pressed: the hen hits the glass, then the menu (−1 = not yet). */
  private splatT = -1;
  private readonly onStart: () => void;

  static async create(art: ArtSet, onStart: () => void): Promise<TitleScreen> {
    const m = art.textures.data;
    const faceIds = FACES.flatMap((f) => FACE_MOODS.map((ex) => portraitId(m, f.who, ex) ?? `lf_chr_${f.who}_bust`));
    const rissaIds = content.characters.flatMap((c) => FACE_MOODS.map((ex) => rissaFace(c.subject, ex))).filter((id) => art.textures.has(id));
    await art.load([
      ['lf_trk_main_bg', W, 1],
      ...BRAWL.map(([p]) => [`lf_fx_rissa_${p}`, 190] as [string, number]),
      ['lf_fx_rissa_cloud', 360],
      ['lf_chr_hen_fly', 160],
      ['lf_chr_hen_splat', 560],
      ...FEATHERS.map((id) => [id, 40] as [string, number]),
      ...thrownKinds(m).filter((x) => x.id !== 'lf_chr_hen_fly' && art.textures.has(x.id)).map((x) => [x.id, x.w] as [string, number]),
      ...[...new Set(faceIds)].filter((id) => art.textures.has(id)).map((id) => [id, FACE_SIZE] as [string, number]),
      ...rissaIds.map((id) => [id, RISSA_FACE_SIZE] as [string, number]),
    ]);
    return new TitleScreen(art, onStart);
  }

  private constructor(art: ArtSet, onStart: () => void) {
    this.onStart = onStart;
    this.root.addChild(art.backdrop('lf_trk_main_bg', 0, 0, W, H));
    this.root.addChild(this.shadows);
    for (const [i, [piece, deg]] of BRAWL.entries()) {
      const a = (deg * Math.PI) / 180;
      const s = art.sprite(`lf_fx_rissa_${piece}`, 0, 0, 190);
      // Origin of each piece on the cloud's edge (x = 20 of 300 in the drawing, mid height).
      s.anchor.set(20 / 300, 0.5);
      s.position.set(CLOUD.cx + CLOUD.rx * Math.cos(a), CLOUD.cy + CLOUD.ry * Math.sin(a));
      s.rotation = a;
      this.limbs.push({ s, a, phase: i * 1.7, scale: s.scale.x, next: Math.random() * 1.5, out: i % 2, target: i % 2 });
      this.root.addChild(s);
    }
    const m = art.textures.data;
    for (const c of content.characters) {
      const drawn = FACE_MOODS.map((ex) => rissaFace(c.subject, ex)).filter((id) => art.textures.has(id));
      if (drawn.length === FACE_MOODS.length) this.crowd.set(c.subject, drawn.map((id) => art.sprite(id, 0, 0, RISSA_FACE_SIZE).texture));
    }
    for (const slot of FACES) {
      const drawnMoods = this.crowd.get(slot.who);
      if (drawnMoods) {
        const moods = drawnMoods;
        const face = new Sprite(moods[0]);
        face.anchor.set(0.5);
        face.width = face.height = RISSA_FACE_SIZE;
        // The dust of the drawing ends square at the canvas bottom: the bottom half is cut round (no ring)
        // to blend into the round cloud; the top is left whole, so spines, ears and antlers stay (author 11/12).
        const R = RISSA_FACE_SIZE * 0.46;
        const mask = new Graphics()
          .rect(-RISSA_FACE_SIZE, -RISSA_FACE_SIZE, RISSA_FACE_SIZE * 2, RISSA_FACE_SIZE)
          .fill(0xffffff)
          .circle(0, 0, R)
          .fill(0xffffff);
        const s = new Container();
        s.addChild(face, mask);
        face.mask = mask;
        s.visible = false;
        this.faces.push({ s, face, slot, moods, turn: -1 });
        continue;
      }
      const ids = FACE_MOODS.map((ex) => portraitId(m, slot.who, ex) ?? `lf_chr_${slot.who}_bust`).filter((id) => art.textures.has(id));
      if (!ids.length) continue;
      const moods = ids.map((id) => art.sprite(id, 0, 0, FACE_SIZE).texture);
      // A round cut of the portrait with an ink ring, like a head out of a comic brawl cloud.
      const face = new Sprite(moods[0]);
      face.anchor.set(0.5, 0.46);
      face.width = face.height = FACE_SIZE;
      const r = FACE_SIZE * 0.47;
      const mask = new Graphics().circle(0, 0, r).fill(0xffffff);
      const ring = new Graphics().circle(0, 0, r).stroke({ width: 4, color: 0x222222 });
      const s = new Container();
      s.addChild(new Graphics().circle(0, 0, r).fill(0xefe3c8), face, mask, ring);
      face.mask = mask;
      s.visible = false;
      this.faces.push({ s, face, slot, moods, turn: -1 });
    }
    this.cloud = art.sprite('lf_fx_rissa_cloud', 300, 160, 360);
    this.cloud.anchor.set(0.5);
    this.cloudScale = this.cloud.scale.x;
    this.cloud.position.set(300 + 180, 160 + this.cloud.height / 2);
    this.root.addChild(this.cloud);
    // The faces pop out on the dust, in front of it.
    for (const f of this.faces) this.root.addChild(f.s);
    // Feathers above everything but the splat: they fly off the hen in flight and burst at the hit.
    for (let i = 0; i < 70; i++) {
      const f = art.sprite(FEATHERS[i % FEATHERS.length]!, 0, 0, 30 + (i % 5) * 6);
      f.anchor.set(0.5);
      f.visible = false;
      this.feathers.push({ s: f, x: 0, y: 0, vx: 0, vy: 0, spin: 0, age: 0, life: 0 });
    }
    // Things thrown by the brawl, in front of it: a pool reused at every throw.
    const kinds = thrownKinds(art.textures.data).filter((x) => art.textures.has(x.id));
    this.henShare = kinds.filter((k) => isHen(k.id)).reduce((a, k) => a + k.weight, 0) / Math.max(1, kinds.reduce((a, k) => a + k.weight, 0));
    for (const k of kinds) {
      for (let i = 0; i < 2; i++) {
        const o = art.sprite(k.id, 0, 0, k.w);
        o.anchor.set(0.5);
        o.visible = false;
        const shadow = new Graphics().ellipse(0, 0, k.w * 0.45, k.w * 0.1).fill({ color: 0x222222, alpha: 0.3 });
        shadow.visible = false;
        this.shadows.addChild(shadow);
        this.thrown.push({ s: o, shadow, hen: isHen(k.id), x: 0, y: 0, vx: 0, vy: 0, spin: 0, age: 0, size: o.scale.y, landY: 0, landed: false, restT: 0 });
        this.root.addChild(o);
      }
    }
    this.henFly = art.sprite('lf_chr_hen_fly', 0, 0, 160);
    this.henFly.anchor.set(0.5);
    this.henFly.visible = false;
    this.root.addChild(this.henFly);

    this.logo = new TitleCard(this.root, { width: W, height: H }, 1);
    this.logo.show('lf_ui_title_logo', 'La Favorita', Infinity);
    this.root.addChild(label(content.texts.subtitle, 480, 122, { size: 24, stroke: '#222222', strokeWidth: 6, maxWidth: 600 }));
    // Provisional style until Design's (INT-049): yellow-orange, thick ink outline and a printed
    // shadow, pulsing in size instead of fading (the white one was hard to read, author D224).
    const press = label(content.texts.pressStart, 480, 476, { size: 44, fill: '#FFB21C', stroke: '#222222', strokeWidth: 10, maxWidth: 560 });
    press.style.dropShadow = { color: '#222222', alpha: 1, angle: Math.PI / 2, distance: 5, blur: 0 };
    this.press = press;
    this.pressScale = press.scale.x;
    this.root.addChild(this.press);
    this.root.addChild(label(content.texts.credit, 900, 524, { size: 14, stroke: '#222222', strokeWidth: 4, align: 'right' }));
    // The hen squashed on the glass: only after START, over everything.
    this.henSplat = art.sprite('lf_chr_hen_splat', 0, 0, 560);
    this.henSplat.anchor.set(0.5);
    this.henSplat.position.set(W / 2, H / 2);
    this.henSplat.visible = false;
    this.root.addChild(this.henSplat);
    for (const f of this.feathers) this.root.addChild(f.s);
  }

  /** Throws `n` free feathers from (x, y), spread `speed` px/s. */
  private puff(x: number, y: number, n: number, speed: number): void {
    let left = n;
    for (const f of this.feathers) {
      if (left <= 0) break;
      if (f.age < f.life) continue;
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.6);
      Object.assign(f, { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.3, spin: (Math.random() - 0.5) * 8, age: 0, life: 4 + Math.random() * 3 });
      left--;
    }
  }

  /** Feathers slow down in the air, then sway and fall like leaves. */
  private updateFeathers(dt: number): void {
    for (const f of this.feathers) {
      f.age += dt;
      f.s.visible = f.age < f.life;
      if (!f.s.visible) continue;
      const drag = Math.exp(-3 * dt);
      f.vx *= drag;
      f.vy = f.vy * drag + 25 * dt;
      f.vy = Math.min(f.vy, 45);
      f.x += (f.vx + Math.sin(f.age * 2.2 + f.spin) * 35) * dt;
      f.y += f.vy * dt;
      f.s.position.set(f.x, f.y);
      f.s.rotation = Math.sin(f.age * 2.2 + f.spin) * 0.9;
      f.s.alpha = Math.min(1, (f.life - f.age) / 0.5);
    }
  }

  /** No button row: the title already says to press START. */
  hints(): null {
    return null;
  }

  update(dt: number, presses: NavPress[]): void {
    this.t += dt;
    const t = this.t;
    this.logo.update(dt);
    // The brawl: limbs jerk in and out, the cloud shakes.
    // Each limb shoots out of the dust and is pulled back in on its own random beat (author 11/12).
    for (const l of this.limbs) {
      l.next -= dt;
      if (l.next <= 0) {
        l.target = l.target ? 0 : 1;
        l.next = l.target ? 1.2 + Math.random() * 2.4 : 0.6 + Math.random() * 1.8;
      }
      l.out += Math.sign(l.target - l.out) * Math.min(Math.abs(l.target - l.out), dt * (l.target ? 5 : 3.5));
      l.s.visible = l.out > 0.02;
      const punch = l.out < 1 ? l.out : 1 + Math.sin(t * 7 + l.phase * 2) * 0.05;
      l.s.rotation = l.a + Math.sin(t * 5 + l.phase) * 0.12;
      l.s.scale.x = l.scale * punch;
    }
    this.cloud.position.set(480 + Math.sin(t * 12) * 2.5, 160 + this.cloud.height / 2 + Math.cos(t * 10) * 2);
    // The cloud swells and squeezes as it dances (author 11/12): wider when lower, and back.
    const breath = Math.sin(t * 3.1) * 0.06 + Math.sin(t * 7.3) * 0.025;
    this.cloud.scale.set(this.cloudScale * (1 + breath), this.cloudScale * (1 - breath * 0.8));
    this.updateFaces(t);
    this.press.scale.set(this.pressScale * (1 + 0.07 * Math.abs(Math.sin(t * 3.2))));
    this.updateFeathers(dt);
    if (this.splatT === -Infinity) return; // the menu is on its way

    if (this.splatT < 0) {
      this.updateThrown(dt);
      if (confirmed(presses)) {
        this.splatT = 0;
        audio.play('fire:hen');
      }
      return;
    }
    // START: the hen shoots out of the brawl straight at the player and squashes on the glass.
    this.splatT += dt;
    const s = this.splatT;
    const fly = 0.55;
    if (s < fly) {
      const p = s / fly;
      this.henFly.visible = true;
      this.henFly.position.set(480 + (W / 2 - 480) * p, 300 + (H / 2 - 300) * p - Math.sin(p * Math.PI) * 40);
      this.henFly.scale.set((0.5 + 3 * p * p) * (160 / (this.henFly.texture.width || 160)));
      this.henFly.rotation = p * 4;
      return;
    }
    if (this.henFly.visible) {
      this.henFly.visible = false;
      audio.play('hit');
      this.puff(W / 2, H / 2, 40, 380);
    }
    // Squash: wide and flat at the hit, then it twitches and slowly slides down the glass.
    const after = s - fly;
    const k = Math.min(1, after / 0.18);
    const base = 560 / (this.henSplat.texture.width || 560);
    const twitch = after > 0.25 ? Math.sin(after * 11) * 0.035 * Math.max(0, 1 - (after - 0.25) / 1.8) : 0;
    const slide = after > 0.6 ? (after - 0.6) ** 2 * 140 : 0;
    this.henSplat.visible = true;
    this.henSplat.scale.set(base * (1.25 - 0.25 * k + twitch), base * (0.7 + 0.3 * k - twitch + Math.min(0.12, slide / 1500)));
    this.henSplat.rotation = twitch * 1.5;
    this.henSplat.position.set(W / 2 + Math.sin(after * 3) * 6 * k, H / 2 + slide);
    if (after > 2.3) {
      this.splatT = -Infinity;
      this.onStart();
    }
  }

  /** Each face comes out of the cloud on its own beat, changes expression every 0.38 s, ducks back. */
  private updateFaces(t: number): void {
    const who = [...this.crowd.keys()];
    this.faces.forEach((f, i) => {
      // A new turn of this slot: with Design's faces, the next drivers of the twelve come out.
      const turn = Math.floor((t + FACE_CYCLE - f.slot.t0) / FACE_CYCLE);
      if (turn !== f.turn && who.length >= this.faces.length) {
        f.turn = turn;
        f.moods = this.crowd.get(who[(turn * this.faces.length + i) % who.length] as string) ?? f.moods;
      }
      const c = (t + FACE_CYCLE - f.slot.t0) % FACE_CYCLE;
      f.s.visible = c < FACE_OUT;
      if (!f.s.visible) return;
      const beat = c / FACE_POP.moodSeconds + f.slot.t0 * 3;
      const mood = Math.floor(beat) % f.moods.length;
      f.face.texture = f.moods[mood]!;
      // Comes out of the dust growing with a bounce and goes back shrinking and fading (author 12/12: they
      // looked like cut-out photos pasted on and off), moving outwards, shaking while it shouts.
      const going = popOut(FACE_OUT - c, FACE_POP.outSeconds);
      const pop = c < FACE_POP.inSeconds ? popIn(c, FACE_POP.inSeconds, FACE_POP.overshoot) : going.scale;
      const out = Math.min(1, c / FACE_POP.inSeconds, going.alpha);
      const back = (1 - out) * 30;
      const shake = Math.sin(t * 14 + f.slot.t0) * 1.5;
      f.s.position.set(f.slot.x - f.slot.dx * back + shake, f.slot.y - f.slot.dy * back);
      f.s.rotation = f.slot.tilt + Math.sin(t * 5 + f.slot.t0) * 0.08;
      f.s.alpha = Math.min(1, c / (FACE_POP.inSeconds * 0.5), going.alpha);
      // A squash and stretch at every change of face, as if it shouted the new one out.
      const since = (beat - Math.floor(beat)) * FACE_POP.moodSeconds;
      const squash = since < FACE_POP.squashSeconds ? Math.sin((since / FACE_POP.squashSeconds) * Math.PI) * FACE_POP.squash : 0;
      f.s.scale.set(pop * (1 + squash), pop * (1 - squash));
    });
  }

  /** At random moments the brawl throws a hen or a thing out in an arc; it spins and leaves the screen. */
  private updateThrown(dt: number): void {
    this.nextThrow -= dt;
    if (this.nextThrow <= 0) {
      this.nextThrow = THROW_EVERY[0] + Math.random() * (THROW_EVERY[1] - THROW_EVERY[0]);
      this.throwOne();
    }
    for (const o of this.thrown) {
      if (!o.s.visible) continue;
      o.age += dt;
      if (o.landed) {
        // On the ground: it stays a while, then fades away to free its place.
        o.restT += dt;
        const fade = Math.min(1, Math.max(0, (o.restT - 9) / 1));
        o.s.alpha = o.shadow.alpha = 1 - fade;
        if (fade >= 1) o.s.visible = o.shadow.visible = false;
        continue;
      }
      o.vy += GRAVITY * dt;
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      const grow = Math.min(1, 0.4 + o.age * 1.2);
      o.s.scale.set(Math.sign(o.s.scale.x || 1) * o.size * grow, o.size * grow);
      o.s.rotation += o.spin * dt;
      if (o.hen) {
        // Hens flap away and leave the screen, losing feathers.
        o.vy -= GRAVITY * 0.75 * dt;
        if (Math.random() < dt * 5) this.puff(o.x, o.y, 1, 60);
        if (o.y < -150 || o.x < -150 || o.x > W + 150) o.s.visible = false;
      } else {
        // The shadow on the ground grows as the thing comes down.
        const h = Math.max(0, o.landY - o.y);
        o.shadow.visible = true;
        o.shadow.position.set(o.x, o.landY + 10);
        o.shadow.scale.set(Math.max(0.3, 1 - h / 400));
        if (o.vy > 0 && o.y >= o.landY) {
          o.y = o.landY;
          o.landed = true;
          o.restT = 0;
          // A small bounce of dust and it lies there, flat-ish.
          o.s.rotation = (Math.random() - 0.5) * 0.6;
          this.puff(o.x, o.y + 6, 2, 50);
        }
      }
      o.s.position.set(o.x, o.y);
      if (o.x < -150 || o.x > W + 150) o.s.visible = o.shadow.visible = false;
    }
  }

  private throwOne(): void {
    const free = this.thrown.filter((o) => !o.s.visible);
    if (!free.length) return;
    // Hens more often than things (weights of THROWN): pick a kind, then a free sprite of it.
    const hens = free.filter((o) => o.hen);
    const things = free.filter((o) => !o.hen);
    const henShare = this.henShare;
    const pool = hens.length && (Math.random() < henShare || !things.length) ? hens : things;
    if (!pool.length) return;
    const o = pool[Math.floor(Math.random() * pool.length)]!;
    const dir = Math.random() < 0.5 ? -1 : 1;
    // Hens fly wide and away; things go up steeper and land on the dirt inside the screen.
    const a = (-Math.PI / 2) + dir * (o.hen ? 0.4 + Math.random() * 0.6 : 0.12 + Math.random() * 0.45);
    const v = o.hen ? 300 + Math.random() * 120 : 330 + Math.random() * 160;
    o.x = CLOUD.cx + Math.cos(a) * 60;
    o.y = 280 + Math.sin(a) * 50;
    o.vx = Math.cos(a) * v;
    o.vy = Math.sin(a) * v;
    o.spin = (o.hen ? 1 : 4) * dir * (0.5 + Math.random());
    o.age = 0;
    o.landed = false;
    o.landY = LAND_Y[0] + Math.random() * (LAND_Y[1] - LAND_Y[0]);
    if (!o.hen) {
      // Things aim at a spot of the dirt on their side, inside the screen: the throw is solved for it.
      const landX = CLOUD.cx + dir * (140 + Math.random() * 300);
      const vy0 = -(300 + Math.random() * 160);
      const T = (-vy0 + Math.sqrt(vy0 * vy0 + 2 * GRAVITY * (o.landY - o.y))) / GRAVITY;
      o.vx = (landX - o.x) / T;
      o.vy = vy0;
    }
    o.s.alpha = o.shadow.alpha = 1;
    o.shadow.visible = false;
    o.s.rotation = 0;
    o.s.scale.x = Math.abs(o.s.scale.x) * dir;
    o.s.visible = true;
    if (o.hen) {
      this.puff(o.x, o.y, 6, 140);
      audio.play('fire:hen', 0.35, dir * 0.5);
    }
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }
}

// ---------------------------------------------------------------- menu

export interface MenuActions {
  players(n: number): void;
  password(): void;
  options(): void;
  back(): void;
}

/** Menu with the tractor (Design's "Flusso 2"): players, password, options; players opens 1–4. */
/** Hen walking on the left of the menu (INT-048, Design's menu_hen clip): the white one, the mascot
 *  (INT-114(5)), 1.6 times the hens thrown in the brawl. */
const HEN_CLIP = CLIPS['menu_hen'];
const MASCOT = 'lf_chr_hen_idle';
/** The walking hen (author 11/12: bigger than the others, and doing things): size, ground line, and its
 *  gestures when it stops: peck at the ground, hop flapping, turn to look back. */
const HEN = { w: 190, ground: 0.95, peckHz: 3, peckAngle: 0.38, hopHeight: 16, hopHz: 2.2 };
type HenGesture = 'peck' | 'hop' | 'look' | 'none';
/** Step tracks (the walk cycle, half a second): held still while the hen stops to look around. */
const isStep = (tr: AnimTrack) => tr.wave === 'sine' && (tr.period ?? 9) <= 0.6;

export class MenuScreen implements Screen {
  readonly root = new Container();
  private readonly hen: Rig | null;
  private readonly henWord: Text | null;
  private henX = W * (HEN_CLIP?.path?.from ?? 0.05);
  private henDir = 1;
  /** Walking: seconds left before the next stop; stopped: seconds left of the stop (negative). */
  private henWalk = 3;
  private henStop = 0;
  private henGesture: HenGesture = 'none';
  private henGestureT = 0;
  private henSquawks = -1;
  private list: MenuList;
  private readonly art: ArtSet;
  private readonly tractor: Sprite;
  private readonly puffs: { s: Sprite; t: number }[] = [];
  private readonly puffLayer = new Container();
  private level: 'main' | 'players' = 'main';
  /** "Quanti giugadór?" over the 1–4 list (D322). */
  private readonly title = new MenuTitle('players');
  private t = 0;
  private puffT = 0;
  private readonly sources: () => number;
  private readonly actions: MenuActions;

  static async create(art: ArtSet, sources: () => number, actions: MenuActions, level: 'main' | 'players' = 'main'): Promise<MenuScreen> {
    await art.load([
      ['lf_trk_menu_bg', W, 1],
      ['lf_veh_menu_tractor', 360],
      ['lf_fx_smoke_light', 120],
      ...MENU_ITEM_ART.map((id) => [id, 360] as [string, number]),
      ...[1, 2, 3, 4].map((n) => [`lf_ui_player_p${n}`, 40] as [string, number]),
    ]);
    const hen = HEN_CLIP && art.textures.has(MASCOT) ? await Rig.build(art.textures, MASCOT, HEN.w, HEN_CLIP.tracks, 2) : null;
    return new MenuScreen(art, sources, actions, level, hen);
  }

  private constructor(art: ArtSet, sources: () => number, actions: MenuActions, level: 'main' | 'players', hen: Rig | null = null) {
    this.art = art;
    this.sources = sources;
    this.actions = actions;
    this.root.addChild(art.backdrop('lf_trk_menu_bg', 0, 0, W, H));
    this.tractor = art.sprite('lf_veh_menu_tractor', -400, 250, 360);
    this.root.addChild(this.puffLayer, this.tractor);
    this.hen = hen;
    this.henWord = null;
    if (hen) {
      this.root.addChild(hen.root);
      this.henWord = new Text({ text: content.texts.henSquawk ?? '', style: { fontFamily: FONT_COMIC, fontSize: 26, fill: '#EFEBEA', stroke: { color: '#222222', width: 5 } } });
      this.henWord.anchor.set(0.5);
      this.henWord.visible = false;
      this.root.addChild(this.henWord);
    }
    this.level = level;
    this.list = this.build();
    this.root.addChild(this.list.root, this.title.root);
    this.title.root.visible = level === 'players';
  }

  private build(): MenuList {
    const t = content.texts;
    if (this.level === 'main') {
      return menuList(this.art, [
        { text: t.players, enabled: true },
        { text: t.password, enabled: true },
        { text: t.options, enabled: true },
      ], this.t < 1 ? 0.25 : 0.08);
    }
    // 3 and 4 players need a gamepad each beyond the two keyboard layouts.
    const free = this.sources();
    return menuList(this.art, [1, 2, 3, 4].map((n) => ({ text: String(n), enabled: n <= free, icon: `lf_ui_player_p${n}` })), 0.08);
  }

  private swap(level: 'main' | 'players'): void {
    this.level = level;
    this.list.root.destroy({ children: true });
    this.list = this.build();
    this.root.addChildAt(this.list.root, this.root.getChildIndex(this.title.root));
    this.title.root.visible = level === 'players';
  }

  update(dt: number, presses: NavPress[]): void {
    this.t += dt;
    // The tractor drives in, then idles with small bumps; the smoke brings the boards in.
    const arrive = Math.min(1, this.t / 1.1);
    this.tractor.x = -400 + 440 * (1 - (1 - arrive) ** 3);
    this.tractor.y = 250 + Math.sin(this.t * 31) * 1.2;
    this.puffT -= dt;
    if (this.puffT <= 0) {
      this.puffT = 0.35;
      const s = this.art.sprite('lf_fx_smoke_light', 0, 0, 60);
      s.anchor.set(0.5);
      this.puffLayer.addChild(s);
      this.puffs.push({ s, t: 0 });
    }
    for (const p of this.puffs) {
      p.t += dt;
      // Out of the exhaust (about x 0.62, y 0.2 of the tractor), drifting up and to the right.
      p.s.position.set(this.tractor.x + 360 * 0.62 + p.t * 140, this.tractor.y + 40 - p.t * 70);
      p.s.scale.set((60 + p.t * 90) / (p.s.texture.width || 60));
      p.s.alpha = Math.max(0, 0.9 - p.t * 0.5);
    }
    while (this.puffs[0] && this.puffs[0].t > 1.8) this.puffs.shift()!.s.destroy();

    this.stepHen(dt);

    if (this.t < 1.1) {
      this.list.update(0);
      return;
    }
    this.list.update(dt);
    for (const p of presses) {
      if (p.nav === 'up') this.list.move(-1);
      else if (p.nav === 'down') this.list.move(1);
      else if (p.nav === 'back') {
        if (this.level === 'players') this.swap('main');
        else return this.actions.back();
      } else if (p.nav === 'confirm' && this.list.ready) {
        const i = this.list.focus;
        if (this.level === 'players') return this.actions.players(i + 1);
        if (i === 0) this.swap('players');
        else if (i === 1) return this.actions.password();
        else return this.actions.options();
      }
    }
  }

  /**
   * The hen walks back and forth on the left (path of menu_hen), stops now and then to look around,
   * pecks and flaps as the clip says; with the flap it squawks, with its word next to the beak.
   */
  private stepHen(dt: number): void {
    const hen = this.hen;
    const path = HEN_CLIP?.path;
    if (!hen || !path) return;
    const rand = (r: number[]) => (r[0] ?? 1) + Math.random() * ((r[1] ?? r[0] ?? 1) - (r[0] ?? 1));
    const walking = this.henStop <= 0;
    if (walking) {
      this.henX += this.henDir * path.speed * dt;
      const a = W * path.from;
      const b = W * path.to;
      if (this.henX > b || this.henX < a) {
        this.henX = Math.max(a, Math.min(b, this.henX));
        if (path.flipAtEnds) this.henDir = -this.henDir as 1 | -1;
      }
      this.henWalk -= dt;
      if (this.henWalk <= 0) {
        this.henStop = rand(path.pause);
        const pick: HenGesture[] = ['peck', 'peck', 'hop', 'look', 'none'];
        this.henGesture = pick[Math.floor(Math.random() * pick.length)] ?? 'none';
        this.henGestureT = 0;
      }
    } else {
      this.henGestureT += dt;
      this.henStop -= dt;
      if (this.henStop <= 0) this.henWalk = rand(path.pauseEvery);
    }
    hen.update(dt, walking ? undefined : isStep);
    const h = hen.heightAt(HEN.w);
    // The drawing looks right: flipped when it walks to the left.
    const look = !walking && this.henGesture === 'look' && this.henGestureT > 0.4 && this.henGestureT < 1.6;
    const dir = look ? -this.henDir : this.henDir;
    hen.root.scale.x = Math.abs(hen.root.scale.x) * dir;
    // Gestures while it stands: pecks tip it forward around its feet, a hop lifts it.
    const g = walking ? 'none' : this.henGesture;
    const peck = g === 'peck' ? Math.max(0, Math.sin(this.henGestureT * HEN.peckHz * Math.PI * 2)) : 0;
    const hop = g === 'hop' && this.henGestureT < 1.4 ? Math.abs(Math.sin(this.henGestureT * HEN.hopHz * Math.PI)) * HEN.hopHeight : 0;
    const angle = dir * peck * HEN.peckAngle;
    const px = (dir * HEN.w) / 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    hen.root.rotation = angle;
    hen.root.position.set(this.henX - px + (px - (px * cos - h * sin)), H * HEN.ground - h + (h - (px * sin + h * cos)) - hop);
    // Squawk with the wing flap (same period as the clip's wing pulse).
    const flap = HEN_CLIP?.tracks.find((t) => t.target === 'wing-near')?.every ?? 6.5;
    const clock = hen.clockOf('wing-near');
    const n = Math.floor(clock / flap);
    if (this.henSquawks < 0) this.henSquawks = n;
    if (n !== this.henSquawks) {
      this.henSquawks = n;
      audio.play('fire:hen', 0.3, -0.6);
      if (this.henWord) this.henWord.visible = !!this.henWord.text;
    }
    if (this.henWord) {
      const since = clock - this.henSquawks * flap;
      this.henWord.visible &&= since < 0.9;
      const beak = HEN_CLIP?.anchors?.['lf_chr_hen_idle']?.['beak-tip'] ?? [0.82, 0.39];
      this.henWord.position.set(this.henX + this.henDir * (HEN.w * ((beak[0] ?? 0.8) - 0.5) + 30), H * HEN.ground - h * (1 - (beak[1] ?? 0.4)) - 20);
      this.henWord.scale.set(Math.min(1, since / 0.15));
    }
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }
}

// ---------------------------------------------------------------- password

const PW = menuJson.password;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Six letters chosen with up/down, A moves on and checks at the last box (spec §4.2). */
export class PasswordScreen implements Screen {
  readonly root = new Container();
  private readonly card = new Container();
  private readonly letters: number[] = [0, 0, 0, 0, 0, 0];
  private readonly texts: ReturnType<typeof label>[] = [];
  private readonly focus: Sprite;
  private slot = 0;
  private shake = 0;
  private okT = -1;
  private readonly k: number;
  private readonly save: SaveData;
  private readonly onDone: (changed: boolean) => void;

  static async create(art: ArtSet, save: SaveData, onDone: (changed: boolean) => void): Promise<PasswordScreen> {
    await art.load([['lf_trk_menu_bg', W, 1], [PW.asset, 560], [PW.focus.asset, 68]]);
    return new PasswordScreen(art, save, onDone);
  }

  private constructor(art: ArtSet, save: SaveData, onDone: (changed: boolean) => void) {
    this.save = save;
    this.onDone = onDone;
    this.root.addChild(art.backdrop('lf_trk_menu_bg', 0, 0, W, H));
    const pw = 560;
    const k = (this.k = pw / PW.viewBox[2]!);
    this.card.position.set(200, 120);
    this.card.addChild(art.sprite(PW.asset, 0, 0, pw));
    this.card.addChild(label(content.texts.password, PW.title.cx * k, PW.title.cy * k, { size: PW.title.size * k, fill: PW.title.color }));
    // Letters sitting on the slot's line (INT-114(7)): the baseline at Design's y, centred on the slot.
    (PW.slots as [number, number, number, number][]).forEach(([x, , w], i) => {
      const t = label('A', ((PW.slotCentersX as number[])[i] ?? x + w / 2) * k, 0, { size: PW.letter.size * k, fill: PW.letter.color });
      const ascent = CanvasTextMetrics.measureFont(t.style.fontStyle + ' ' + t.style.fontWeight + ' ' + t.style.fontSize + 'px "' + t.style.fontFamily + '"').ascent;
      t.anchor.set(0.5, 0);
      t.y = PW.letter.baseline * k - ascent;
      this.texts.push(t);
      this.card.addChild(t);
    });
    this.focus = art.sprite(PW.focus.asset, 0, 0, 68 * k);
    this.card.addChild(this.focus);
    this.root.addChild(this.card);
    this.place();
  }

  private place(): void {
    const [x, y] = (PW.slots as number[][])[this.slot] as [number, number];
    this.focus.position.set((x + PW.focus.offset[0]!) * this.k, (y + PW.focus.offset[1]!) * this.k);
    this.texts.forEach((t, i) => (t.text = LETTERS[this.letters[i] ?? 0] ?? 'A'));
  }

  update(dt: number, presses: NavPress[]): void {
    if (this.okT >= 0) {
      // Right word: the letters turn green, then back to the menu.
      this.okT += dt;
      if (this.okT > 1.1) this.onDone(true);
      return;
    }
    this.shake = Math.max(0, this.shake - dt);
    this.card.x = 200 + (this.shake > 0 ? Math.sin(this.shake * 60) * 10 * (this.shake / 0.45) : 0);
    for (const p of presses) {
      const n = LETTERS.length;
      if (p.nav === 'up') this.letters[this.slot] = ((this.letters[this.slot] ?? 0) + 1) % n;
      else if (p.nav === 'down') this.letters[this.slot] = ((this.letters[this.slot] ?? 0) + n - 1) % n;
      else if (p.nav === 'right') this.slot = Math.min(5, this.slot + 1);
      else if (p.nav === 'left') this.slot = Math.max(0, this.slot - 1);
      else if (p.nav === 'back') {
        if (this.slot === 0) return this.onDone(false);
        this.slot--;
      } else if (p.nav === 'confirm') {
        if (this.slot < 5) this.slot++;
        else {
          const word = this.letters.map((i) => LETTERS[i]).join('');
          if (tryPassword(this.save, word)) {
            this.okT = 0;
            for (const t of this.texts) t.style.fill = '#3F7A3A';
          } else this.shake = 0.45;
        }
      }
      this.place();
    }
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }
}

// ---------------------------------------------------------------- options

/** Options (UI spec "Opzioni"): full screen for now; audio and control remapping come with them. */
export class OptionsScreen implements Screen {
  readonly root = new Container();
  private readonly list: MenuList;
  private readonly onBack: () => void;
  private readonly onKey: (e: KeyboardEvent | PointerEvent) => void;
  private readonly settings: Settings;
  private readonly onChange: () => void;
  private readonly onControls: () => void;

  static async create(art: ArtSet, settings: Settings, onChange: () => void, onBack: () => void, onControls: () => void, focus = 0): Promise<OptionsScreen> {
    await art.load([['lf_trk_menu_bg', W, 1], ...MENU_ITEM_ART.map((id) => [id, 360] as [string, number])]);
    return new OptionsScreen(art, settings, onChange, onBack, onControls, focus);
  }

  private constructor(art: ArtSet, settings: Settings, onChange: () => void, onBack: () => void, onControls: () => void, focus: number) {
    this.onBack = onBack;
    this.onControls = onControls;
    this.settings = settings;
    this.onChange = onChange;
    this.root.addChild(art.backdrop('lf_trk_menu_bg', 0, 0, W, H));
    this.list = menuList(art, [
      { text: content.texts.fullscreen, enabled: !!document.fullscreenEnabled, selected: !!document.fullscreenElement },
      { text: '', enabled: true },
      { text: '', enabled: true },
      { text: content.texts.voices ?? 'VÓS', enabled: true, selected: settings.voices },
      { text: content.texts.keys, enabled: true },
    ], 0);
    while (this.list.focus < focus && this.list.move(1));
    this.relabel();
    this.root.addChild(this.list.root);
    // Browsers allow full screen only from a key or pointer event, not from the game loop.
    this.onKey = (e) => {
      // A click on the game, or the OK of the touch buttons (not their arrows).
      const button = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-k]') : null;
      const isConfirm = e instanceof KeyboardEvent ? ['Enter', 'NumpadEnter', 'Space', 'KeyK', 'KeyQ', 'KeyX'].includes(e.code) : !button || button.dataset.k === 'confirm';
      if (!isConfirm || this.list.focus !== 0 || !this.list.entry?.enabled) return;
      const done = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
      done.catch(() => {}).finally(() => this.list.setEntries((x, i) => i === 0 && (x.selected = !!document.fullscreenElement)));
    };
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('pointerdown', this.onKey);
  }

  /** Volumes as 0–10 next to their names. */
  private relabel(): void {
    const v = (x: number) => String(Math.round(x * 10));
    this.list.setEntries((e, i) => {
      if (i === 1) e.text = `${content.texts.music} ${v(this.settings.music)}`;
      if (i === 2) e.text = `${content.texts.sfx} ${v(this.settings.sfx)}`;
    });
  }

  update(dt: number, presses: NavPress[]): void {
    this.list.update(dt);
    for (const p of presses) {
      if (p.nav === 'up') this.list.move(-1);
      else if (p.nav === 'down') this.list.move(1);
      else if (p.nav === 'confirm' && this.list.focus === 4) return this.onControls();
      else if ((p.nav === 'left' || p.nav === 'right' || p.nav === 'confirm') && this.list.focus === 3) {
        // The drivers' spoken lines, on or off (D354).
        this.settings.voices = p.nav === 'left' ? false : p.nav === 'right' ? true : !this.settings.voices;
        audio.voicesOn = this.settings.voices;
        this.list.setEntries((x, i) => i === 3 && (x.selected = this.settings.voices));
        this.onChange();
      }
      else if ((p.nav === 'left' || p.nav === 'right' || p.nav === 'confirm') && (this.list.focus === 1 || this.list.focus === 2)) {
        const key = this.list.focus === 1 ? 'music' : 'sfx';
        // Left/right step by one; confirm goes round from 10 back to 0.
        const now = Math.round(this.settings[key] * 10);
        const next = p.nav === 'left' ? Math.max(0, now - 1) : p.nav === 'right' ? Math.min(10, now + 1) : (now + 1) % 11;
        this.settings[key] = next / 10;
        audio.setVolumes(this.settings.music, this.settings.sfx);
        this.relabel();
        this.onChange();
      }
    }
    if (backed(presses)) this.onBack();
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('pointerdown', this.onKey);
    this.root.destroy({ children: true });
  }
}

// ---------------------------------------------------------------- mode and difficulty

export type Mode = 'single' | ChampionshipId;

export interface ModeChoice {
  mode: Mode;
  difficulty: Difficulty;
  /** Resume the championship in progress instead of starting a new one. */
  resume: boolean;
}

/**
 * Single race or championship (spec §3.1; the medium one after winning the mini), then the
 * difficulty. The championship in progress for the same drivers shows as selected and resumes
 * where it was left (spec §4.3).
 */
export class ModeScreen implements Screen {
  readonly root = new Container();
  private list: MenuList;
  private readonly title = new MenuTitle('mode');
  private readonly art: ArtSet;
  private mode: Mode | null = null;
  private readonly save: SaveData;
  private readonly humans: string[];
  private readonly onChoose: (c: ModeChoice) => void;
  private readonly onBack: () => void;

  static async create(art: ArtSet, save: SaveData, humans: string[], onChoose: (c: ModeChoice) => void, onBack: () => void): Promise<ModeScreen> {
    await art.load([['lf_trk_menu_bg', W, 1], ...MENU_ITEM_ART.map((id) => [id, 360] as [string, number])]);
    return new ModeScreen(art, save, humans, onChoose, onBack);
  }

  private constructor(art: ArtSet, save: SaveData, humans: string[], onChoose: (c: ModeChoice) => void, onBack: () => void) {
    this.art = art;
    this.save = save;
    this.humans = humans;
    this.onChoose = onChoose;
    this.onBack = onBack;
    this.root.addChild(art.backdrop('lf_trk_menu_bg', 0, 0, W, H));
    this.root.addChild(this.title.root);
    this.list = this.modes();
    this.root.addChild(this.list.root);
  }

  private resumable(id: Mode): boolean {
    const c = this.save.current;
    return !!c && c.id === id && c.humans.join() === this.humans.join();
  }

  private modes(): MenuList {
    const m = content.texts.modes;
    const ids: Mode[] = ['single', 'mini', 'medium', 'full'];
    return menuList(this.art, ids.map((id) => ({
      text: m[id],
      enabled: id === 'single' || championshipOpen(this.save, id),
      selected: this.resumable(id),
    })), 0.06);
  }

  private difficulties(): MenuList {
    return menuList(this.art, content.rules.difficulties.map((d) => ({ text: content.texts.difficulties[d.id], enabled: true })), 0.06);
  }

  private swap(list: MenuList): void {
    this.list.root.destroy({ children: true });
    this.list = list;
    this.root.addChild(list.root);
    this.title.set(this.mode === null ? 'mode' : 'difficulty');
  }

  update(dt: number, presses: NavPress[]): void {
    this.list.update(dt);
    for (const p of presses) {
      if (p.nav === 'up') this.list.move(-1);
      else if (p.nav === 'down') this.list.move(1);
      else if (p.nav === 'back') {
        if (this.mode === null) return this.onBack();
        this.mode = null;
        this.swap(this.modes());
      } else if (p.nav === 'confirm') {
        if (this.mode === null) {
          const mode = (['single', 'mini', 'medium', 'full'] as Mode[])[this.list.focus] as Mode;
          if (this.resumable(mode)) {
            const d = content.rules.difficulties.find((x) => x.id === this.save.current?.difficulty) as Difficulty;
            return this.onChoose({ mode, difficulty: d, resume: true });
          }
          this.mode = mode;
          this.swap(this.difficulties());
        } else {
          return this.onChoose({ mode: this.mode, difficulty: content.rules.difficulties[this.list.focus] as Difficulty, resume: false });
        }
      }
    }
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }
}

// ---------------------------------------------------------------- track

/** Single-race track: the open groups (spec §4.1), two columns of six. Tracks not built yet are greyed. */
export class TrackScreen implements Screen {
  readonly root = new Container();
  private readonly list: MenuList;
  private readonly ids = content.tracks.map((t) => t.id);
  private readonly onChoose: (track: string) => void;
  private readonly onBack: () => void;

  static async create(art: ArtSet, save: SaveData, built: (id: string) => boolean, onChoose: (track: string) => void, onBack: () => void): Promise<TrackScreen> {
    await art.load([['lf_trk_menu_bg', W, 1], ...MENU_ITEM_ART.map((id) => [id, 300] as [string, number])]);
    return new TrackScreen(art, save, built, onChoose, onBack);
  }

  private constructor(art: ArtSet, save: SaveData, built: (id: string) => boolean, onChoose: (track: string) => void, onBack: () => void) {
    this.onChoose = onChoose;
    this.onBack = onBack;
    this.root.addChild(art.backdrop('lf_trk_menu_bg', 0, 0, W, H));
    this.root.addChild(new Graphics().rect(0, 0, W, H).fill({ color: '#222222', alpha: 0.25 }));
    const open = new Set(openTracks(save));
    const entries = content.tracks.map((t) => ({ text: t.name.toUpperCase(), enabled: open.has(t.id) && built(t.id) }));
    const w = 300;
    const step = 78;
    const h = art.heightOf('lf_ui_menu_item_default', w);
    this.root.addChild(new MenuTitle('track').root);
    // Smaller words on the boards (author 11/12): the long names no longer squeeze to the edges.
    this.list = new MenuList(art, entries, (W - 2 * w - 40) / 2, 70 + (H - 70 - 5 * step - h) / 2, w, step, 2, 40, 0.03, 0.72);
    this.root.addChild(this.list.root);
  }

  update(dt: number, presses: NavPress[]): void {
    this.list.update(dt);
    for (const p of presses) {
      if (p.nav === 'up') this.list.move(-1);
      else if (p.nav === 'down') this.list.move(1);
      else if (p.nav === 'back') return this.onBack();
      else if (p.nav === 'confirm') return this.onChoose(this.ids[this.list.focus] as string);
    }
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }
}
