// Garage (spec §5.1 step 3, §11.7; Design's "Flusso 3" and "Schermata garage"): the players pick
// their driver one after the other. Left/right changes driver (vehicle at 3/4 idling, driver standing
// beside it), A confirms. The device that confirms becomes that player's controller in the race
// (pad assignment): every next player has to use a device not taken yet. A pair can be taken once
// per race (spec §6). Art of each driver loads when shown, to keep texture memory low on the Pi.
// Vehicle and driver move by parts (INT-047): Design's groups and tracks in art/anim/lf_anim.json
// (garage_vehicle_idle, garage_idle); the shadows stay on the ground. The exhaust puffs smoke and,
// now and then, an engine word; the picked driver says their line (Character Book, D229).

import { Container, Sprite, Text } from 'pixi.js';
import { content, lineOf } from '../core/content.ts';
import type { NavPress, SourceId } from '../input/menu-nav.ts';
import { CLIPS, type AnimEvent } from '../render/anim-tracks.ts';
import { LOGICAL_WIDTH } from '../render/layout.ts';
import { audio } from '../audio/audio.ts';
import { defaultHints, type Hint } from '../ui/hints.ts';
import { PLAYER_COLORS } from '../ui/race-hud.ts';
import { popIn, popOut } from '../ui/pop.ts';
import { Rig } from '../render/rig.ts';
import { rollTread } from '../render/textures.ts';
import renderJson from '../../data/render.json' with { type: 'json' };
import { FONT_BUBBLE, FONT_COMIC } from '../ui/fonts.ts';
import { ArtSet, label, type Screen } from './kit.ts';

const VEH = { x: 80, y: 110, w: 540 };
const DRIVER = { x: 600, y: 170, w: 210 };
const BUBBLE = { x: 700, y: 84, w: 250 };
const VEHICLE_CLIP = CLIPS['garage_vehicle_idle'];
const DRIVER_CLIP = CLIPS['garage_idle'];
/** Seconds the picked driver's line stays in the bubble (INT-114(9): at least 2.5 s); after the first
 *  second a confirm goes on at once. */
const LINE_SECONDS = 2.5;
const BACKDROP = 'lf_trk_garage_bg';
const DOOR_CLIP = CLIPS['garage_bg'];
/**
 * The hen outside the barn door (Design D331, INT-124): every 24 s of the rig's clock it flies in clumsily
 * and hangs in the sky, flapping, from 16 to 20 s (left of the drivers' bubble, free with every driver);
 * then it says "Cocodè!" (texts.json henSquawk, as the menu hen) with its sound. It looks left: the word
 * goes above and to the left of the beak (`ahead` px left, `lift` px up), away from the bubble.
 */
const DOOR_HEN = { group: 'door-hen', beak: 'door-hen-beak', round: 24, squawks: [16.5, 18.5], wordSeconds: 1.3, inSeconds: 0.2, outSeconds: 0.3, size: 20, ahead: 4, lift: 4, gain: 0.25, pan: 0.2 };

interface Puff {
  o: Sprite | Text;
  t: number;
  life: number;
  x: number;
  y: number;
  dx: number;
  rise: number;
  s0: number;
  s1: number;
  fade: boolean;
  pop: number;
  /** Degrees turned over the whole life (the hay falling through the door tumbles). */
  spin?: number;
}

export interface PlayerPick {
  character: string;
  source: SourceId;
}

export class GarageScreen implements Screen {
  readonly root = new Container();
  private readonly art: ArtSet;
  private readonly players: number;
  private readonly picks: PlayerPick[] = [];
  private readonly stage = new Container();
  private readonly name: Text;
  private readonly marker = new Container();
  /** Whose turn it is, in their colour, beside the marker (D352; only with two players or more). */
  private readonly turn: Text;
  /** Seconds left of "you have already chosen" after a press of a player who already picked. */
  private warnT = 0;
  private readonly bubble: Container;
  private readonly line: Text;
  private readonly puffs = new Container();
  private live: Puff[] = [];
  /** What comes in through the barn door (garage_bg events): lives on when the driver changes. */
  private readonly door = new Container();
  private doorLive: Puff[] = [];
  private doorAt = -1;
  private readonly henWord: Text;
  /** Seconds since the hen's last "Cocodè!" (negative: none on screen). */
  private henT = -1;
  private henClock = -1;
  /** Next time of each group of events (events with the same rhythm go off together). */
  private timers = new Map<string, number>();
  private index = 0;
  private veh: Rig | null = null;
  /** The same vehicle with the tread a phase further on: shown in turn, the wheels roll (D269). */
  private rolls: Rig[] = [];
  private driver: Rig | null = null;
  private vehId = '';
  private t = 0;
  private slide = 0;
  private bubbleT = 0;
  private bubbleH = 0;
  /** Seconds since the shown driver started talking (the bubble pops in after the slide). */
  private sayT = -1;
  /** The line the shown driver said when it slid in (the pick says the other one). */
  private shownLine = '';
  private token = 0;
  private readonly onDone: (picks: PlayerPick[]) => void;
  private readonly onBack: () => void;

  static async create(art: ArtSet, players: number, onDone: (picks: PlayerPick[]) => void, onBack: () => void): Promise<GarageScreen> {
    await art.load([
      ['lf_trk_garage_bg', LOGICAL_WIDTH, 1],
      ['lf_ui_banner', 250],
      ['lf_ui_bubble', 250],
      ...[...(VEHICLE_CLIP?.events ?? []), ...(DOOR_CLIP?.events ?? [])].filter((e) => e.asset).map((e) => [e.asset!, 90] as [string, number]),
      ...[1, 2, 3, 4].map((n) => [`lf_ui_player_p${n}`, 44] as [string, number]),
    ]);
    const g = new GarageScreen(art, players, onDone, onBack);
    await g.show(0, 0);
    return g;
  }

  private constructor(art: ArtSet, players: number, onDone: (picks: PlayerPick[]) => void, onBack: () => void) {
    this.art = art;
    this.players = players;
    this.onDone = onDone;
    this.onBack = onBack;
    this.root.addChild(art.backdrop(BACKDROP, 0, 0, LOGICAL_WIDTH));
    this.henWord = new Text({
      text: content.texts.henSquawk ?? '',
      resolution: 2,
      style: { fontFamily: FONT_COMIC, fontSize: DOOR_HEN.size, fill: '#EFEBEA', stroke: { color: '#222222', width: 4, join: 'round' } },
    });
    this.henWord.anchor.set(1, 1);
    this.henWord.visible = false;
    this.root.addChild(this.door, this.henWord);
    this.root.addChild(this.stage);
    const banner = art.sprite('lf_ui_banner', 20, 20, 250);
    this.root.addChild(banner);
    // Centre of the red board inside the drawing (x 4–384, y 4–154 of 400×170: the rest is its
    // shadow), a little to the left for the italic slant (author 11/12).
    this.name = label('', 20 + 250 * (194 / 400) - 3, 20 + banner.height * (79 / 170), { size: 44, stroke: '#222222', strokeWidth: 6, maxWidth: 210 });
    this.root.addChild(this.name);
    this.root.addChild(this.marker);
    this.bubble = new Container();
    const b = art.sprite('lf_ui_bubble', BUBBLE.x, BUBBLE.y, BUBBLE.w);
    this.line = new Text({
      text: '',
      resolution: 2,
      style: { fontFamily: FONT_BUBBLE, fontSize: 23, fill: '#222222', align: 'center', wordWrap: true, wordWrapWidth: BUBBLE.w * 0.8, lineHeight: 24 },
    });
    this.line.anchor.set(0.5);
    // Centre of the bubble's body (INT-114(9)).
    this.line.position.set(BUBBLE.x + BUBBLE.w / 2, BUBBLE.y + b.height * 0.424);
    this.bubbleH = b.height;
    this.bubble.addChild(b, this.line);
    this.bubble.visible = false;
    this.root.addChild(this.bubble);
    this.turn = label('', 335, 72, { size: 26, stroke: '#222222', strokeWidth: 6, align: 'left', maxWidth: 380 });
    this.root.addChild(this.turn);
    this.showMarker();
  }

  /** "Tóca al Pilòta 2" in the colour of the player whose turn it is; after a press of one who already chose, why nothing happens. */
  private showTurn(): void {
    const n = this.picks.length + 1;
    const words = content.texts.garageTurn ?? {};
    this.turn.visible = this.players > 1 && n <= this.players;
    const who = (words.turn ?? 'Tóca al Pilòta {n}').replace('{n}', String(n));
    this.turn.text = this.warnT > 0 ? `${words.done ?? 'T’hee già ciapàa!'} ${who}` : who;
    this.turn.style.fill = PLAYER_COLORS[n - 1] ?? '#F4EEE2';
  }

  private taken(i: number): boolean {
    const id = content.characters[i]?.id;
    return this.picks.some((p) => p.character === id);
  }

  private showMarker(): void {
    for (const c of this.marker.removeChildren()) c.destroy();
    this.marker.addChild(this.art.sprite(`lf_ui_player_p${this.picks.length + 1}`, 282, 50, 44));
    this.showTurn();
  }

  /** Shows driver i, sliding in from the side it comes from. */
  private async show(i: number, dir: number): Promise<void> {
    this.index = i;
    const token = ++this.token;
    const ch = content.characters[i];
    if (!ch) return;
    this.name.text = ch.name.toUpperCase();
    if (this.name.width > 210) this.name.scale.set(210 / (this.name.width / this.name.scale.x));
    else this.name.scale.set(1);
    const veh = `lf_veh_${ch.subject}_3q`;
    const stand = `lf_chr_${ch.subject}_stand`;
    const phases = renderJson.drive.rollPhases;
    const [v, d, ...rolls] = await Promise.all([
      Rig.build(this.art.textures, veh, VEH.w, VEHICLE_CLIP?.tracks ?? [], 1),
      Rig.build(this.art.textures, stand, DRIVER.w, DRIVER_CLIP?.tracks ?? [], 2),
      ...Array.from({ length: phases - 1 }, (_, k) =>
        Rig.build(this.art.textures, veh, VEH.w, VEHICLE_CLIP?.tracks ?? [], 1, (svg) => rollTread(svg, (k + 1) / phases), `roll${k + 1}/${phases}`),
      ),
    ]);
    if (token !== this.token) {
      for (const r of [v, d, ...rolls]) r.destroy();
      return;
    }
    this.veh?.destroy();
    for (const r of this.rolls) r.destroy();
    this.rolls = rolls;
    this.driver?.destroy();
    this.stage.removeChildren();
    for (const p of this.live) p.o.destroy();
    this.live = [];
    this.veh = v;
    this.driver = d;
    this.vehId = veh;
    v.root.position.set(VEH.x, VEH.y);
    for (const r of rolls) {
      r.root.position.set(VEH.x, VEH.y);
      r.root.visible = false;
    }
    d.root.position.set(DRIVER.x, DRIVER.y);
    this.stage.addChild(v.root, ...rolls.map((r) => r.root), d.root, this.puffs);
    this.slide = dir;
    // Every driver talks while shown (author 11/12: the animals' bubbles were missing), one of their two lines.
    this.shownLine = lineOf(ch, 'garage');
    this.say(this.shownLine);
    audio.line(ch.subject, 'garage', this.shownLine, 0.2);
    this.sayT = 0;
  }

  /** Puts a line in the bubble; long lines shrink to stay inside. */
  private say(text: string): void {
    this.line.scale.set(1);
    this.line.text = text;
    const fit = Math.min(1, (this.bubbleH * 0.62) / this.line.height, (BUBBLE.w * 0.8) / this.line.width);
    this.line.scale.set(fit);
  }

  /** Smoke puffs and engine words at the exhaust (garage_vehicle_idle events). */
  private stepPuffs(dt: number): void {
    const clip = VEHICLE_CLIP;
    const anchors = clip?.anchors?.[this.vehId];
    if (clip?.events && anchors && this.veh) {
      const groups = new Map<string, AnimEvent[]>();
      for (const e of clip.events) {
        const key = `${e.every}/${e.jitter ?? 0}`;
        groups.set(key, [...(groups.get(key) ?? []), e]);
      }
      for (const [key, evs] of groups) {
        const first = evs[0]!;
        const next = this.timers.get(key) ?? this.t + first.every * Math.random();
        if (this.t >= next) {
          for (const e of evs) this.spawn(e, anchors);
          this.timers.set(key, this.t + first.every + (Math.random() * 2 - 1) * (first.jitter ?? 0));
        } else this.timers.set(key, next);
      }
    }
    this.live = this.advance(this.live, dt);
  }

  /** Moves puffs along their life; returns the ones still alive. */
  private advance(list: Puff[], dt: number): Puff[] {
    return list.filter((p) => {
      p.t += dt;
      const k = p.t / p.life;
      if (k >= 1) {
        p.o.destroy();
        return false;
      }
      const grow = p.pop > 0 ? Math.min(1, p.t / p.pop) : 1;
      const s = (p.s0 + (p.s1 - p.s0) * k) * grow;
      p.o.scale.set(p.o instanceof Text ? s : s / p.o.texture.width);
      p.o.position.set(p.x + p.dx * k, p.y - p.rise * k);
      p.o.alpha = p.fade ? 1 - k * k : 1;
      if (p.spin) p.o.angle = p.spin * k;
      return true;
    });
  }

  /** The barn door (D331): hay that comes in and falls on the floor, the hen that stops and squawks. */
  private stepDoor(dt: number): void {
    const box = this.art.placed(BACKDROP, LOGICAL_WIDTH);
    const anchors = DOOR_CLIP?.anchors?.[BACKDROP] ?? {};
    const between = (r: number[] | undefined) => (r ? (r[0] ?? 0) + Math.random() * ((r[1] ?? 0) - (r[0] ?? 0)) : 0);
    for (const e of DOOR_CLIP?.events ?? []) {
      const a = anchors[e.at];
      if (e.type !== 'fx' || !e.asset || !a) continue;
      if (this.doorAt < 0) this.doorAt = this.t + e.every * Math.random();
      if (this.t < this.doorAt) continue;
      this.doorAt = this.t + e.every + (Math.random() * 2 - 1) * (e.jitter ?? 0);
      const o = this.art.sprite(e.asset, 0, 0, 90);
      o.anchor.set(0.5);
      const size = Array.isArray(e.size) ? e.size : [e.size ?? 40, e.size ?? 40];
      this.door.addChild(o);
      this.doorLive.push({
        o, t: 0, life: e.life, x: box.x + (a[0] ?? 0) * box.w, y: box.y + (a[1] ?? 0) * box.h,
        dx: between(e.drift), rise: e.rise ?? 0, s0: size[0] ?? 40, s1: size[1] ?? 40, fade: !!e.fade, pop: 0, spin: between(e.rot),
      });
    }
    this.doorLive = this.advance(this.doorLive, dt);
    const rig = box.rig;
    const beak = anchors[DOOR_HEN.beak];
    if (!rig || !beak) return;
    // The flight is a `saw` track, which runs on the rig's own clock (clockOf adds the group's offset, used by pulses only).
    const clock = rig.time % DOOR_HEN.round;
    if (this.henClock >= 0 && DOOR_HEN.squawks.some((s) => this.henClock < s && clock >= s)) {
      this.henT = 0;
      audio.play('fire:hen', DOOR_HEN.gain, DOOR_HEN.pan);
    }
    this.henClock = clock;
    if (this.henT < 0) return;
    this.henT += dt;
    const left = DOOR_HEN.wordSeconds - this.henT;
    this.henWord.visible = left > 0 && !!this.henWord.text;
    if (!this.henWord.visible) {
      this.henT = -1;
      return;
    }
    const [tx, ty] = rig.shiftOf(DOOR_HEN.group);
    this.henWord.position.set(box.x + ((beak[0] ?? 0) + tx / rig.width) * box.w, box.y + ((beak[1] ?? 0) + ty / rig.height) * box.h - DOOR_HEN.lift);
    this.henWord.x -= DOOR_HEN.ahead;
    const out = popOut(left, DOOR_HEN.outSeconds);
    this.henWord.scale.set(popIn(this.henT, DOOR_HEN.inSeconds) * out.scale);
    this.henWord.alpha = out.alpha;
  }

  private spawn(e: AnimEvent, anchors: Record<string, number[]>): void {
    const a = anchors[e.at];
    if (!a || !this.veh) return;
    const x = VEH.x + (a[0] ?? 0) * VEH.w;
    const y = VEH.y + (a[1] ?? 0) * this.veh.heightAt(VEH.w);
    const between = (r: number[] | undefined) => (r ? (r[0] ?? 0) + Math.random() * ((r[1] ?? 0) - (r[0] ?? 0)) : 0);
    if (e.type === 'fx' && e.asset) {
      const o = this.art.sprite(e.asset, 0, 0, 90);
      o.anchor.set(0.5);
      const size = Array.isArray(e.size) ? e.size : [e.size ?? 40, e.size ?? 40];
      this.puffs.addChild(o);
      this.live.push({ o, t: 0, life: e.life, x, y, dx: between(e.drift), rise: e.rise ?? 0, s0: size[0] ?? 40, s1: size[1] ?? 40, fade: !!e.fade, pop: 0 });
    } else if (e.type === 'text') {
      const words = VEHICLE_CLIP?.sounds?.[this.vehId] ?? VEHICLE_CLIP?.sounds?.['default'] ?? [];
      const word = words[Math.floor(Math.random() * words.length)];
      if (!word) return;
      const o = new Text({
        text: word,
        resolution: 2,
        style: { fontFamily: FONT_COMIC, fontSize: typeof e.size === 'number' ? e.size : 26, fill: e.color ?? '#EFEBEA', stroke: { color: e.stroke ?? '#222222', width: 5, join: 'round' } },
      });
      o.anchor.set(0.5);
      o.angle = between(e.rot);
      this.puffs.addChild(o);
      const off = e.offset ?? [0, 0];
      this.live.push({ o, t: 0, life: e.life, x: x + (off[0] ?? 0), y: y + (off[1] ?? 0), dx: 0, rise: 8, s0: 1, s1: 1.08, fade: !!e.fade, pop: e.pop ?? 0 });
    }
  }

  private step(dir: 1 | -1): void {
    const n = content.characters.length;
    for (let k = 1; k <= n; k++) {
      const j = (this.index + dir * k + n * n) % n;
      if (!this.taken(j)) {
        void this.show(j, dir);
        return;
      }
    }
  }

  update(dt: number, presses: NavPress[]): void {
    this.t += dt;
    if (this.warnT > 0 && (this.warnT -= dt) <= 0) this.showTurn();
    // Idle: the engine shakes the vehicle, the driver breathes; a new driver slides in.
    this.slide *= Math.max(0, 1 - dt * 10);
    this.stage.x = this.slide * 120;
    this.veh?.update(dt);
    // The wheels turn slowly, as if the engine pushed them on rollers.
    const phase = Math.floor(this.t * renderJson.drive.garageRollHz) % (this.rolls.length + 1);
    if (this.veh) this.veh.root.visible = phase === 0;
    this.rolls.forEach((r, k) => {
      r.update(dt);
      r.root.visible = phase === k + 1;
    });
    this.driver?.update(dt);
    this.stepPuffs(dt);
    this.stepDoor(dt);
    if (this.sayT >= 0) {
      this.sayT += dt;
      const k = Math.min(1, Math.max(0, (this.sayT - 0.25) / 0.15));
      this.bubble.visible = k > 0;
      const pop = k * (1 + 0.15 * Math.sin(k * Math.PI));
      this.bubble.pivot.set(BUBBLE.x + BUBBLE.w * 0.2, BUBBLE.y + this.bubbleH);
      this.bubble.position.copyFrom(this.bubble.pivot);
      this.bubble.scale.set(pop);
    }

    if (this.bubbleT > 0) {
      this.bubbleT -= dt;
      this.bubble.visible = true;
      if (LINE_SECONDS - this.bubbleT > 1 && presses.some((p) => p.nav === 'confirm')) this.bubbleT = 0;
      if (this.bubbleT > 0) return;
      if (this.picks.length === this.players) return this.onDone(this.picks.slice());
      this.showMarker();
      if (this.taken(this.index)) this.step(1);
      return;
    }
    const used = new Set(this.picks.map((p) => p.source));
    for (const p of presses) {
      // Back works from any device: the previous player can take their choice back.
      if (p.nav === 'back') {
        if (this.picks.length === 0) return this.onBack();
        this.picks.pop();
        this.showMarker();
        return;
      }
      // A player who already chose presses again: say why nothing happens (D352).
      if (used.has(p.source)) {
        this.warnT = 1.8;
        this.showTurn();
        continue;
      }
      if (p.nav === 'left') this.step(-1);
      else if (p.nav === 'right') this.step(1);
      else if (p.nav === 'confirm' && this.veh) {
        const ch = content.characters[this.index]!;
        this.picks.push({ character: ch.id, source: p.source });
        // Picked: the driver says their other line, with a pop, and makes their noise.
        const other = ch.lines.garage.find((l) => l !== this.shownLine) ?? this.shownLine;
        this.say(other);
        if (!audio.line(ch.subject, 'garage', other, 0.2)) audio.voice(ch.subject, 1, 0.2);
        this.sayT = 0.25;
        this.bubbleT = LINE_SECONDS;
        return;
      }
    }
  }

  /** ← → change driver, A choose, B back (D347: the row replaces the three loose icons). */
  hints(): Hint[] {
    return [{ key: 'lr', text: content.texts.hints?.change ?? 'Cambia' }, ...defaultHints()];
  }

  destroy(): void {
    this.token++;
    this.veh?.destroy();
    for (const r of this.rolls) r.destroy();
    this.rolls = [];
    this.driver?.destroy();
    this.veh = this.driver = null;
    this.root.destroy({ children: true });
  }
}
