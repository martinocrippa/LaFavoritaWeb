// End of a race or championship (spec §5.1 step 9, §5.3): the championship table between races, and
// the podium of Design's "Podio e premi" / "Flusso 13" composition: the track's landscape, bales
// and crates with the first three (the winner in the victory pose), the trophy, the ribbon with the
// podium cry and the symbolic awards, each with the name of who earned it.

import { Container, Graphics, Sprite, Text } from 'pixi.js';
import titlesJson from '../../art/ui/lf_ui_titles.json' with { type: 'json' };
import boardJson from '../../art/ui/lf_ui_results_board.json' with { type: 'json' };
import { content, lineOf } from '../core/content.ts';
import { audio } from '../audio/audio.ts';
import { championshipOrder, type ChampionshipRun } from '../core/progress.ts';
import type { RaceState, RacerStats } from '../core/race.ts';
import type { NavPress } from '../input/menu-nav.ts';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH } from '../render/layout.ts';
import { FONT_BUBBLE, FONT_TITLE } from '../ui/fonts.ts';
import { PLAYER_COLORS } from '../ui/race-hud.ts';
import renderJson from '../../data/render.json' with { type: 'json' };
import { showBoard, type BoardRow } from '../ui/results.ts';
import { TitleCard } from '../ui/titles.ts';
import { nextHints, type Hint } from '../ui/hints.ts';
import { ArtSet, MenuTitle, label, type Screen } from './kit.ts';
import { Rig } from '../render/rig.ts';
import { CLIPS } from '../render/anim-tracks.ts';

const W = LOGICAL_WIDTH;
const H = LOGICAL_HEIGHT;
const nameOf = (id: string) => content.characters.find((c) => c.id === id)?.name.toUpperCase() ?? id;

// ---------------------------------------------------------------- championship table

/** Rows of the championship table: position, driver, total points, points of the last race. */
export function standingsRows(run: ChampionshipRun, lastRace: Map<string, number>): BoardRow[] {
  const c = boardJson.colors;
  return championshipOrder(run).map((id, i) => {
    const player = run.humans.indexOf(id);
    const who = player >= 0 ? (PLAYER_COLORS[player] ?? c.chalk) : c.chalk;
    const last = lastRace.get(id) ?? 0;
    return {
      pos: [String(i + 1), who],
      name: [nameOf(id), who],
      time: [String(run.table[id]?.points ?? 0), i === 0 ? c.winnerTime : c.chalk],
      combat: [last > 0 ? `+${last}` : '', c.gap],
    };
  });
}

/** The table after a race; at the end of a championship lost by the players, "game over" on top. */
export class StandingsScreen implements Screen {
  readonly root = new Container();
  private readonly over: TitleCard | null = null;
  private t = 0;
  private readonly onNext: () => void;

  static async create(art: ArtSet, run: ChampionshipRun, lastRace: Map<string, number>, lost: boolean, onNext: () => void): Promise<StandingsScreen> {
    await art.load([['lf_trk_garage_bg', W, 1], ['lf_ui_results_board', 640]]);
    return new StandingsScreen(art, run, lastRace, lost, onNext);
  }

  private constructor(art: ArtSet, run: ChampionshipRun, lastRace: Map<string, number>, lost: boolean, onNext: () => void) {
    this.onNext = onNext;
    this.root.addChild(art.backdrop('lf_trk_garage_bg', 0, 0, W));
    const h = content.texts.results;
    const tex = (art.sprite('lf_ui_results_board', 0, 0, 640) as Sprite).texture;
    // Under the title "Classifega" (INT-114(6), D321): the board at Design's place.
    showBoard(this.root, tex, { pos: h.pos, name: h.name, time: content.texts.standings.points, combat: content.texts.standings.race }, standingsRows(run, lastRace), { x: 190, y: 76, w: 580 });
    this.root.addChild(new MenuTitle('standings').root);
    // Race number of the championship, small, under the board.
    this.root.addChild(label(`${Math.min(run.next, run.tracks.length)}/${run.tracks.length}`, W / 2, H - 6, { size: 14, stroke: '#222222', strokeWidth: 4 }));
    if (lost) {
      this.over = new TitleCard(this.root, { width: W, height: H }, 1);
      this.over.show('lf_ui_title_gameover', content.texts.gameOver, Infinity);
    }
  }

  update(dt: number, presses: NavPress[]): void {
    this.t += dt;
    this.over?.update(dt);
    if (this.t > 0.6 && presses.some((p) => p.nav === 'confirm')) this.onNext();
  }

  hints(): Hint[] {
    return nextHints();
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }
}

// ---------------------------------------------------------------- podium

type Award = 'attack' | 'explosion' | 'overtake' | 'damage' | 'rollover';
/** Rosettes at the sides (D321): from 22,250 on the left and 892,250 on the right, 46 wide, one under the other. */
const AWARDS: { id: Award; stat: keyof RacerStats; x: number; y: number }[] = [
  { id: 'attack', stat: 'attacks', x: 22, y: 250 },
  { id: 'explosion', stat: 'explosions', x: 22, y: 330 },
  { id: 'overtake', stat: 'overtakes', x: 892, y: 250 },
  { id: 'damage', stat: 'damageTaken', x: 892, y: 330 },
  { id: 'rollover', stat: 'flips', x: 892, y: 410 },
];
const AWARD_W = 46;

/** Symbolic awards of a race (spec §5.3): who did most of each; nobody when nobody did it. */
export function raceAwards(race: RaceState): { id: Award; character: string }[] {
  const out: { id: Award; character: string }[] = [];
  for (const a of AWARDS) {
    let best: { v: number; id: string } | null = null;
    for (const r of race.racers) {
      const v = r.stats[a.stat];
      if (v > 0 && (!best || v > best.v)) best = { v, id: r.character.id };
    }
    if (best) out.push({ id: a.id, character: best.id });
  }
  return out;
}

const RIBBON = titlesJson.titles.lf_ui_ribbon_podium;
const DRIVER_CLIP = CLIPS['garage_idle'];

/** Places on the podium (INT-108(2), Design's "Podio rivisto"): x, y, width at scale 1 of the drawing. */
const PODIUM = { x: 180, y: 170, w: 600 };
const SPOTS = [
  { pose: 'victory', x: 403, y: 59, w: 150 },
  { pose: 'victory', x: 233, y: 172, w: 130 },
  { pose: 'stand', x: 583, y: 204, w: 125 },
] as const;
/** The title ribbon (canvas 220 high), this high and centred: its width follows the drawing, so the
 *  canvas widened with the ropes to the poles (INT-126) keeps the ribbon and the words as before. */
const RIBBON_H = (400 / 900) * 220;
/** Lower edge of the ribbon with the title: nobody's head goes higher. */
const RIBBON_BOTTOM = 96;
const TROPHY = { x: 540, y: 228, w: 70 };
/** The winner hops (INT-114(8)): this high, once every this many seconds. */
const HOP = { px: 6, every: 1.2 };
/** Wind (D321: lighter): leaves and wisps of hay from left to right, 60–120 px/s, ±12 px every 1.5 s,
 *  turning 90–180°/s, four at a time. */
const WIND = ['lf_fx_leaf_1', 'lf_fx_leaf_2', 'lf_fx_leaf_3', 'lf_fx_leaf_4', 'lf_fx_hay_wisp_1', 'lf_fx_hay_wisp_2', 'lf_fx_hay_wisp_3'];
const GUSTS = 4;
/** The cloud of confetti under the ribbon (D321), falling at 40 px/s. */
const CONFETTI = { x: 300, y: 40, w: 360, speed: 40 };
/** The players' shout over the winner (INT-114(8)) shows this long; the line of a player off the podium
 *  stays for the whole podium (INT-126). */
const SHOUT_SECONDS = 1.8;
/** Finish arch standing on the ground behind the fence (INT-126): x, y, width. */
const ARCH = { x: 40, y: 45, w: 880 };
/** Player off the podium (INT-126): the face cut round inside Design's medal (inner radius 0.35 of its
 *  width). Above it Design's bubble with the tip in the middle (INT-127), the tip on the medal's top:
 *  the medal stands far enough from the edge for the bubble, centred on it, to stay on screen. */
const MEDAL_ID = 'lf_ui_portrait_medal';
const MEDAL = { x: 66, y: 396, w: 110, inner: 0.35 };
const LOSE_BUBBLE = { id: 'lf_ui_bubble_down', w: 230, ...(renderJson.bubbles.lf_ui_bubble_down as { tip: number[]; box: number[] }) };

interface Gust { s: Sprite; speed: number; phase: number; spin: number; y: number }
type Character = (typeof content.characters)[number];

export class PodiumScreen implements Screen {
  readonly root = new Container();
  private readonly drivers: { holder: Container; rig: Rig; bottom: number; place: number }[] = [];
  private readonly confetti: Sprite[] = [];
  private readonly gusts: Gust[] = [];
  /** "IAAA!" over the winning player, or "OH NO!" by the player who missed the podium. */
  private readonly shout: Container | null = null;
  /** True when the shout is "IAAA!" over the winner, in the place of the winner's line. */
  private readonly shoutOverWinner: boolean = false;
  /** The winner's line, after the shout. */
  private readonly line: Container | null = null;
  /** Spoken lines (D354), said once when their bubble first shows. */
  private sayWin: (() => void) | null = null;
  private sayLose: (() => void) | null = null;
  private t = 0;
  private readonly onNext: () => void;

  /** top: character ids, first to third; humans: the players' characters (none: no shout). */
  static async create(art: ArtSet, track: string, top: string[], awards: { id: Award; character: string }[], onNext: () => void, humans: string[] = []): Promise<PodiumScreen> {
    const t = track.toLowerCase();
    const who = top.map((id) => content.characters.find((c) => c.id === id));
    // A player first: "IAAA!" over them. No player on the podium: "OH NO!" by the first of them.
    const winner = humans.includes(top[0] ?? '');
    const loser = !winner && humans.length > 0 && !humans.some((h) => top.includes(h)) ? content.characters.find((c) => c.id === humans[0]) : undefined;
    // The track's own landscape when Design has drawn it; otherwise the countryside of the main page.
    const own = art.textures.has(`lf_trk_${t}_sky`);
    await art.load([
      ...(own
        ? ([
            [`lf_trk_${t}_sky`, 1920, 0.5],
            [`lf_trk_${t}_bg_far`, 1920, 0.5],
            [`lf_trk_${t}_bg_mid`, 1920, 0.5],
            [`lf_trk_${t}_bg_near`, 1920, 0.5],
          ] as [string, number, number][])
        : ([['lf_trk_main_bg', W, 1]] as [string, number, number][])),
      ['lf_prop_finish_arch', ARCH.w],
      ['lf_prop_fence', 170],
      ['lf_prop_bale', 100],
      ['lf_prop_strawpile', 140],
      ['lf_ui_podium', PODIUM.w],
      ['lf_ui_ribbon_podium', art.widthOf('lf_ui_ribbon_podium', RIBBON_H) * 1.1],
      ['lf_ui_trophy', TROPHY.w],
      ['lf_ui_bubble', 220],
      ['lf_fx_confetti', CONFETTI.w],
      ...WIND.map((id) => [id, 40] as [string, number]),
      ...awards.map((w) => [`lf_ui_award_${w.id}`, AWARD_W] as [string, number]),
      ...(loser
        ? ([
            [`lf_chr_${loser.subject}_portrait_afraid`, 2.5 * MEDAL.inner * MEDAL.w],
            [MEDAL_ID, MEDAL.w],
            [LOSE_BUBBLE.id, LOSE_BUBBLE.w],
          ] as [string, number][])
        : []),
    ]);
    // The three move like in the garage (garage_idle), each at their own size and standing on their step.
    const rigs = await Promise.all(
      who.map((c, i) => {
        if (!c) return null;
        const spot = SPOTS[i]!;
        const id = `lf_chr_${c.subject}_${spot.pose}`;
        const bottom = spot.y + art.heightOf(id, spot.w);
        // The tallest (Baldo) would put the head under the ribbon: never above its lower edge.
        const w = spot.w * c.scale * Math.min(1, (bottom - RIBBON_BOTTOM) / art.heightOf(id, spot.w * c.scale));
        return Rig.build(art.textures, id, w, DRIVER_CLIP?.tracks ?? [], 2).then((rig) => ({ rig, w, bottom, place: i }));
      }),
    );
    return new PodiumScreen(art, own ? t : null, rigs, awards, onNext, who[0] ? lineOf(who[0], 'win') : '', winner, loser, who[0]?.subject ?? '');
  }

  /** t: track whose landscape to show, null for the main page's countryside. */
  private constructor(
    art: ArtSet,
    t: string | null,
    rigs: ({ rig: Rig; w: number; bottom: number; place: number } | null)[],
    awards: { id: Award; character: string }[],
    onNext: () => void,
    winLine: string,
    winner: boolean,
    loser: Character | undefined,
    winSubject = '',
  ) {
    this.onNext = onNext;
    // Landscape close behind the podium (author 11/12: it looked far away and the rest pasted on).
    this.root.addChild(new Graphics().rect(0, 0, W, H).fill('#D8C9A4'));
    if (t) {
      this.root.addChild(art.sprite(`lf_trk_${t}_sky`, 0, 0, 1920, 540));
      for (const [layer, x, y, w, h] of [['far', -420, 10, 2100, 360], ['mid', -640, 50, 2300, 380], ['near', -900, 100, 2600, 400]] as const) {
        this.root.addChild(art.sprite(`lf_trk_${t}_bg_${layer}`, x, y, w, h));
      }
      this.root.addChild(new Graphics().rect(0, 440, W, H - 440).fill('#D8C9A4'));
    } else this.root.addChild(art.backdrop('lf_trk_main_bg', 0, 0, W, H));
    // The prize-giving, lighter (D321, author: "filled too much, a bit less"): the finish arch, the fence
    // the whole way behind, a bale at each side.
    this.root.addChild(art.sprite('lf_prop_finish_arch', ARCH.x, ARCH.y, ARCH.w));
    for (let i = 0; i < 7; i++) this.root.addChild(art.sprite('lf_prop_fence', -30 + i * 150, 372, 170));
    this.root.addChild(art.sprite('lf_prop_bale', 30, 352, 100), art.sprite('lf_prop_bale', 830, 352, 100));
    this.root.addChild(new Graphics().ellipse(W / 2, 512, 330, 22).fill({ color: 0x222222, alpha: 0.18 }));
    this.root.addChild(art.sprite('lf_ui_podium', PODIUM.x, PODIUM.y, PODIUM.w));
    for (const d of rigs) {
      if (!d) continue;
      const holder = new Container();
      d.rig.root.position.set(-d.w / 2, -d.rig.heightAt(d.w));
      holder.addChild(d.rig.root);
      holder.position.set(SPOTS[d.place]!.x + SPOTS[d.place]!.w / 2, d.bottom);
      this.drivers.push({ holder, rig: d.rig, bottom: d.bottom, place: d.place });
    }
    // Second behind first, third in front (the drawing).
    for (const i of [1, 0, 2]) {
      const d = this.drivers.find((x) => x.place === i);
      if (d) this.root.addChild(d.holder);
    }
    this.root.addChild(art.sprite('lf_ui_trophy', TROPHY.x, TROPHY.y, TROPHY.w));

    // The cloud of confetti, two sheets one above the other, falling from under the ribbon.
    for (let i = 0; i < 2; i++) {
      const c = art.sprite('lf_fx_confetti', CONFETTI.x, CONFETTI.y, CONFETTI.w);
      this.confetti.push(c);
      this.root.addChild(c);
    }

    // The winner's line (Character Book, D229), in the bubble beside them; after the shout, if any.
    const bubble = (x: number, y: number, w: number, text: string, size: number): Container => {
      const c = new Container();
      const b = art.sprite('lf_ui_bubble', x, y, w);
      const line = new Text({
        text,
        resolution: 2,
        style: { fontFamily: FONT_BUBBLE, fontSize: size, fill: '#222222', align: 'center', wordWrap: true, wordWrapWidth: w * 0.8, lineHeight: size },
      });
      line.anchor.set(0.5);
      line.position.set(x + w * 0.51, y + b.height * 0.42);
      line.scale.set(Math.min(1, (b.height * 0.52) / line.height, (w * 0.8) / line.width));
      c.addChild(b, line);
      return c;
    };
    if (rigs[0] && winLine) {
      this.sayWin = () => audio.line(winSubject, 'win', winLine, 0.3);
      this.line = bubble(548, 84, 200, winLine, 20);
      this.root.addChild(this.line);
    }

    const RW = art.widthOf('lf_ui_ribbon_podium', RIBBON_H);
    const RX = W / 2 - RW / 2;
    const ribbon = art.sprite('lf_ui_ribbon_podium', RX, 6, RW);
    this.root.addChild(ribbon);
    const [bx, by, bw] = RIBBON.box as [number, number, number];
    const k = RIBBON_H / 220;
    const title = new Text({
      text: content.texts.podium,
      resolution: 2,
      style: { fontFamily: FONT_TITLE, fontSize: Math.round(RIBBON.size * k), fill: RIBBON.fill, stroke: { color: RIBBON.stroke, width: RIBBON.strokeWidth * k, join: 'round' } },
    });
    title.anchor.set(0.5);
    title.position.set(RX + RW * bx, 6 + ribbon.height * by);
    if (title.width > RW * bw) title.scale.set((RW * bw) / title.width);
    this.root.addChild(title);

    // Foreground: the straw pile on the right (D321).
    this.root.addChild(art.sprite('lf_prop_strawpile', 820, 440, 140));

    for (const w of awards) {
      const pos = AWARDS.find((x) => x.id === w.id)!;
      this.root.addChild(art.sprite(`lf_ui_award_${w.id}`, pos.x, pos.y, AWARD_W));
      this.root.addChild(label(nameOf(w.character), pos.x + AWARD_W / 2, pos.y + 66, { size: 12, stroke: '#222222', strokeWidth: 4, maxWidth: 70 }));
    }

    // The wind: a few leaves and wisps of hay crossing the scene.
    for (let i = 0; i < GUSTS; i++) {
      const s = art.sprite(WIND[(i * 2) % WIND.length]!, 0, 0, 26 + (i % 3) * 6);
      s.anchor.set(0.5);
      const g = { s, speed: 60 + ((i * 37) % 61), phase: i * 0.27, spin: ((i % 2 ? 1 : -1) * (90 + ((i * 29) % 91)) * Math.PI) / 180, y: 110 + ((i * 97) % 300) };
      s.position.set(((i * 263) % (W + 100)) - 50, g.y);
      this.gusts.push(g);
      this.root.addChild(s);
    }

    // The players' shout (author 11/12, INT-114(8)): "IAAA!" over the winning player, "OH NO!" by the
    // player who missed the podium, their frightened face beside it.
    const words = content.texts.podiumShout;
    const first = this.drivers.find((d) => d.place === 0);
    if (winner && words?.win && first) {
      this.shout = bubble(first.holder.x - 20, 60, 150, words.win, 34);
      this.shoutOverWinner = true;
    } else if (loser && words?.lose) {
      const c = new Container();
      const face = `lf_chr_${loser.subject}_portrait_afraid`;
      // The driver's own line when they have one (INT-125), else the shout.
      const line = lineOf(loser, 'lose');
      if (line) this.sayLose = () => audio.line(loser.subject, 'lose', line, -0.5);
      const r = MEDAL.inner * MEDAL.w;
      const cx = MEDAL.x + MEDAL.w / 2;
      const cy = MEDAL.y + MEDAL.w / 2;
      const portrait = art.sprite(face, cx - 1.25 * r, cy - 1.2 * r, 2.5 * r);
      const round = new Graphics().circle(cx, cy, r).fill(0xffffff);
      portrait.mask = round;
      c.addChild(art.sprite(MEDAL_ID, MEDAL.x, MEDAL.y, MEDAL.w), portrait, round);
      // The bubble's tip on the top of the medal, the words in Design's box.
      const [tx, ty] = LOSE_BUBBLE.tip as [number, number];
      const [bx, by, bw, bh] = LOSE_BUBBLE.box as [number, number, number, number];
      const b = art.sprite(LOSE_BUBBLE.id, 0, 0, LOSE_BUBBLE.w);
      b.position.set(cx - tx * b.width, MEDAL.y + 2 - ty * b.height);
      const size = line ? 20 : 32;
      const words2 = new Text({
        text: line || words.lose,
        resolution: 2,
        style: { fontFamily: FONT_BUBBLE, fontSize: size, fill: '#222222', align: 'center', wordWrap: true, wordWrapWidth: b.width * bw, lineHeight: size },
      });
      words2.anchor.set(0.5);
      words2.position.set(b.x + (bx + bw / 2) * b.width, b.y + (by + bh / 2) * b.height);
      words2.scale.set(Math.min(1, (b.height * bh) / words2.height, (b.width * bw) / words2.width));
      c.addChild(b, words2);
      this.shout = c;
    }
    if (this.shout) {
      this.shout.visible = false;
      this.root.addChild(this.shout);
    }
    // Confetti and leaves stay inside the picture.
    const frame = new Graphics().rect(0, 0, W, H).fill(0xffffff);
    this.root.addChild(frame);
    this.root.mask = frame;
    this.place(0);
  }

  private place(dt: number): void {
    const t = this.t;
    for (const d of this.drivers) {
      d.rig.update(dt);
      if (d.place === 0) d.holder.y = d.bottom - Math.abs(Math.sin((Math.PI * t) / HOP.every)) * HOP.px;
    }
    for (const [i, c] of this.confetti.entries()) {
      const fall = (t * CONFETTI.speed + i * c.height) % (c.height * 2);
      c.y = CONFETTI.y + fall - c.height;
    }
    for (const g of this.gusts) {
      g.s.x += g.speed * dt;
      if (g.s.x > W + 40) g.s.x = -40;
      g.s.y = g.y + Math.sin((2 * Math.PI * t) / 1.5 + g.phase * 2 * Math.PI) * 12;
      g.s.rotation += g.spin * dt;
    }
    // The shout pops in after half a second and stays SHOUT_SECONDS (the winner's line comes after it);
    // the line of a player off the podium stays to the end (INT-126).
    if (this.shout) {
      const since = t - 0.5;
      this.shout.visible = since >= 0 && (!this.shoutOverWinner || since < SHOUT_SECONDS);
      const pop = Math.min(1, Math.max(0, since * 5));
      this.shout.alpha = pop;
    }
    // The winner's line gives way to "IAAA!" while it shows (same place); "OH NO!" stands elsewhere.
    if (this.line) this.line.visible = !(this.shoutOverWinner && this.shout?.visible);
    if (this.line?.visible && this.sayWin) {
      this.sayWin();
      this.sayWin = null;
    }
    if (this.shout?.visible && !this.shoutOverWinner && this.sayLose) {
      this.sayLose();
      this.sayLose = null;
    }
  }

  update(dt: number, presses: NavPress[]): void {
    this.t += dt;
    this.place(dt);
    if (this.t > 0.8 && presses.some((p) => p.nav === 'confirm')) this.onNext();
  }

  hints(): Hint[] {
    return nextHints();
  }

  destroy(): void {
    for (const d of this.drivers) d.rig.destroy();
    this.root.destroy({ children: true });
  }
}
