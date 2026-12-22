// The race as a screen of the game flow: fixed-step simulation, split views, HUD, effects, pause,
// then the win/lose title and the results board; a confirm press after the board ends the screen.
// (Until M2 this lived in main.ts and the game booted straight into it.)

import { defaultHints, type Hint } from '../ui/hints.ts';
import { Container, Text, type Renderer } from 'pixi.js';
import { content, type Difficulty } from '../core/content.ts';
import { FixedStep } from '../core/fixed-step.ts';
import { aiInput, createRace, drainEvents, stepRace, type RaceState } from '../core/race.ts';
import { buildTrack, validateTrack, type Track, type TrackDef } from '../engine/track.ts';
import type { InputManager } from '../input/input.ts';
import type { NavPress } from '../input/menu-nav.ts';
import { TextureStore } from '../render/textures.ts';
import { RaceView, loadRaceTextures } from '../render/race-view.ts';
import { FxWorld } from '../render/fx.ts';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH, splitLayout, stageExtra } from '../render/layout.ts';
import { RaceHud, SharedMinimap, loadHudArt } from '../ui/race-hud.ts';
import { showResults } from '../ui/results.ts';
import { TitleCard } from '../ui/titles.ts';
import { FONT_UI } from '../ui/fonts.ts';
import type { ArtSet, Screen } from './kit.ts';
import { RaceMenu, pauseItems, endItems, loadRaceMenuArt, type RaceExit } from './race-menu.ts';
import { audio, musicFor } from '../audio/audio.ts';

const trackFiles = import.meta.glob<TrackDef>('../../data/tracks/*.json', { import: 'default' });

/** Tracks with their geometry in data/tracks (the others come with M4). */
export function trackBuilt(id: string): boolean {
  return `../../data/tracks/${id}.json` in trackFiles;
}

export async function loadTrack(id: string): Promise<Track> {
  const loader = trackFiles[`../../data/tracks/${id}.json`];
  if (!loader) throw new Error(`track ${id} not found`);
  const track = buildTrack(await loader());
  const problems = validateTrack(track);
  if (problems.length) console.warn(problems);
  return track;
}

/** Top of the first board of the pause menu (under the pause title) and of the end menu. */
const PAUSE_MENU_TOP = 190;
/** The pause title moves up over its menu (960×540 units). */
const PAUSE_TITLE_CY = 110;
/**
 * End of a race (author 14/12: the board had no buttons, the choices came only after a confirm nobody
 * knew about): the board on the left, the choices beside it at once.
 */
const END_BOARD = { x: 20, y: 34, w: 580 };
const END_MENU_CX = 784;

export interface RaceSetupOptions {
  trackId: string;
  /** Character ids, the human players first. */
  field: string[];
  humans: number;
  difficulty: Difficulty;
  seed: number;
  /** Seconds simulated before showing (checks mid-race, ?skip=). */
  skip?: number;
  /** Humans driven by the AI (unattended runs, ?auto=1). */
  auto?: boolean;
  showPerf?: boolean;
  /** A championship race: at the end it only goes on (no retry or change of track or vehicle). */
  championship?: boolean;
}

export class RaceScreen implements Screen {
  readonly root = new Container();
  readonly race: RaceState;
  private readonly renderer: Renderer;
  private readonly input: InputManager;
  private readonly opts: RaceSetupOptions;
  private readonly views: RaceView[];
  private readonly huds: RaceHud[];
  private readonly shared: SharedMinimap | null;
  private readonly fx = new FxWorld();
  private readonly clock = new FixedStep();
  private readonly pauseTitle: TitleCard;
  private readonly perf: Text;
  private readonly hudArt: Awaited<ReturnType<typeof loadHudArt>>;
  private readonly store: TextureStore;
  private paused = false;
  // The button that started the race may still be held: it must be released before it pauses.
  private pauseHeld = true;
  private results: Container | null = null;
  private overFor = 0;
  private readonly stats = { frames: 0, sim: 0, draw: 0, acc: 0, worstMs: 0 };
  private readonly onDone: (race: RaceState, exit: RaceExit) => void;
  private readonly art: ArtSet;
  /** The pause or end-of-race menu, when open (author 12/12), under the pause title. */
  private menu: RaceMenu | null = null;
  private readonly menuLayer = new Container();
  private done = false;
  /** Whole seconds left on the countdown last frame, for its beeps. */
  private beat = -1;

  static async create(renderer: Renderer, store: TextureStore, art: ArtSet, input: InputManager, opts: RaceSetupOptions, onDone: (race: RaceState, exit: RaceExit) => void): Promise<RaceScreen> {
    const track = await loadTrack(opts.trackId);
    const byId = new Map(content.characters.map((c) => [c.id, c]));
    const race = createRace({ track, characters: opts.field.map((id) => byId.get(id)!).filter(Boolean), humans: opts.humans, seed: opts.seed, difficulty: opts.difficulty });
    for (let i = 0; i < (opts.skip ?? 0) * 60; i++) stepRace(race, [], 1 / 60);
    drainEvents(race);
    const info = content.tracks.find((t) => t.id === opts.trackId);
    const [textures, hudArt] = await Promise.all([
      loadRaceTextures(store, track, race.racers),
      loadHudArt(store, track, race.racers.filter((r) => r.human).map((r) => r.character.subject), info?.kind === 'linear'),
      loadRaceMenuArt(art),
    ]);
    if (store.missing.length) console.info('placeholders for missing art:', [...new Set(store.missing)].join(', '));
    // The players' drivers' spoken lines (D354) load with the race: in a race a line must be heard at once.
    audio.preloadLines(race.racers.filter((r) => r.human).map((r) => r.character.subject));
    const screen = new RaceScreen(renderer, store, art, input, opts, race, textures, hudArt, onDone);
    // Effects, shots and the computer's turn views are rasterised while the start lights count down.
    void textures.loadLater();
    return screen;
  }

  private constructor(
    renderer: Renderer,
    store: TextureStore,
    art: ArtSet,
    input: InputManager,
    opts: RaceSetupOptions,
    race: RaceState,
    textures: Awaited<ReturnType<typeof loadRaceTextures>>,
    hudArt: Awaited<ReturnType<typeof loadHudArt>>,
    onDone: (race: RaceState, exit: RaceExit) => void,
  ) {
    this.art = art;
    this.renderer = renderer;
    this.store = store;
    this.input = input;
    this.opts = opts;
    this.race = race;
    this.hudArt = hudArt;
    this.onDone = onDone;
    const players = opts.humans;
    // On a window wider than 16:9 the views take the sides too (INT-123): more countryside, the road in
    // its proportions, the HUD in the corners of the screen.
    const extra = stageExtra();
    const wideW = LOGICAL_WIDTH + 2 * extra;
    const shift = <T extends { x: number; width: number } | null>(r: T): T => (r ? { ...r, x: r.x - extra } : r);
    const wide = splitLayout(players, wideW);
    const layout = { views: wide.views.map(shift), minimapCell: shift(wide.minimapCell) };
    this.views = layout.views.map((rect, i) => new RaceView(rect, i, textures, (rect.width * LOGICAL_WIDTH) / wideW));
    this.huds = this.views.map((v, i) => new RaceHud(v.hud, v.rect, hudArt, { player: i, compact: players > 1, fuel: opts.difficulty.fuel, minimap: !layout.minimapCell, color: race.racers[i]?.character.color ?? '#A4232E', touch: players === 1 && !!input.touch?.active }));
    for (const v of this.views) this.root.addChild(v.display);
    for (const v of this.views) this.root.addChild(v.hud);
    this.shared = layout.minimapCell ? new SharedMinimap(this.root, layout.minimapCell, hudArt) : null;
    this.root.addChild(this.menuLayer);
    // Pause in the style of the big titles (D218, INT-042).
    this.pauseTitle = new TitleCard(this.root, { width: LOGICAL_WIDTH, height: LOGICAL_HEIGHT }, 1);
    this.perf = new Text({ text: '', style: { fontFamily: FONT_UI, fontWeight: '700', fontSize: 16, fill: '#F4EEE2', stroke: { color: '#222222', width: 4 } } });
    this.perf.position.set(6, LOGICAL_HEIGHT - 22);
    this.perf.visible = !!opts.showPerf;
    this.beat = race.countdown > 0 ? Math.ceil(race.countdown) + 1 : 0;
    this.root.addChild(this.perf);
  }

  /** Newbie: the throttle is automatic (the touch buttons hide it). */
  get autoAccelerate(): boolean {
    return this.opts.difficulty.autoAccelerate;
  }

  /** The piece of music of this race's track (data/tracks.json). */
  get music(): string {
    return musicFor({ kind: 'race', track: content.tracks.find((t) => t.id === this.opts.trackId)?.music ?? '' });
  }

  /** Development only: race state and views for inspection from the console and automated checks. */
  get debug(): unknown {
    return { race: this.race, views: this.views, huds: this.huds };
  }

  update(elapsed: number, presses: NavPress[]): void {
    const race = this.race;
    const humans = race.racers.filter((r) => r.human);
    const t0 = performance.now();

    // Pause on the press of any player's pause button, with its menu (author 12/12): resume, restart,
    // quit. The pause button resumes too, unless it is also the menu's confirm (Enter, Start).
    const pressed = humans.some((_, i) => this.input.read(i, false).pause);
    const toggled = pressed && !this.pauseHeld && !race.over;
    this.pauseHeld = pressed;
    if (!this.paused && toggled) {
      this.paused = true;
      this.openMenu(new RaceMenu(this.art, pauseItems(!!this.opts.championship), 'resume', PAUSE_MENU_TOP));
    } else if (this.paused) {
      const pick = this.menu?.update(elapsed, presses) ?? null;
      if (pick === 'resume' || (!pick && toggled && !presses.length)) {
        this.paused = false;
        this.openMenu(null);
      } else if (pick) return this.end(pick);
    }
    if (this.paused) this.pauseTitle.show('lf_ui_title_pause', content.texts.pause, Infinity, PAUSE_TITLE_CY);
    else this.pauseTitle.hide();
    this.pauseTitle.update(elapsed);

    // Simulated seconds this frame: titles and effects follow the race, not the wall clock (on a slow
    // machine the fixed step falls behind real time and they would run ahead of the countdown).
    let simulated = 0;
    if (!this.paused) {
      this.clock.advance(elapsed, (dt) => {
        const inputs = humans.map((r, i) => (this.opts.auto ? aiInput(race, r) : this.input.read(i, this.opts.difficulty.autoAccelerate)));
        stepRace(race, inputs, dt);
        simulated += dt;
      });
    }
    const events = drainEvents(race);
    this.fx.feed(race, events);
    this.fx.step(race, simulated);
    audio.race(race, events, this.paused || this.overFor > 2);
    const beat = Math.ceil(race.countdown);
    if (beat !== this.beat && this.beat >= 0) audio.play(beat > 0 ? 'countdown' : 'go');
    this.beat = beat;
    const t1 = performance.now();
    this.views.forEach((v, i) => {
      v.render(this.renderer, race, this.fx);
      this.huds[i]!.update(race, i, events, humans, race.over ? elapsed : simulated);
    });
    this.shared?.update(race, humans);
    // The win/lose title shows first, then the results board; confirm opens the end menu (author 12/12:
    // go on, race again, another track, another vehicle; a championship only goes on).
    if (race.over && this.overFor === 0) {
      const winner = race.racers.find((o) => o.human && o.place === 1);
      audio.music(musicFor({ kind: 'raceOver', humanWon: !!winner }));
      if (winner) audio.voice(winner.character.subject);
    }
    if (race.over) this.overFor += elapsed;
    if (this.overFor > 2.2 && !this.results) {
      this.results = showResults(this.root, race, this.hudArt, END_BOARD);
      // The HUD (with the win/lose title) makes room; the choices go over the board's shade.
      for (const v of this.views) v.hud.visible = false;
      this.root.addChild(this.menuLayer);
      const items = endItems(!!this.opts.championship);
      this.openMenu(new RaceMenu(this.art, items, 'next', -1, END_MENU_CX, false));
    }
    if (this.menu && !this.paused) {
      // A moment before the choices answer: a press still held from the race must not pick one.
      const pick = this.menu.update(elapsed, this.overFor > 3 || !race.over ? presses : []);
      if (pick && pick !== 'resume') return this.end(pick);
    }
    const t2 = performance.now();
    this.measure(elapsed, t1 - t0, t2 - t1);
  }

  /** The button row (D347): only when a menu is open (pause, end of the race), never while racing. */
  hints(): Hint[] | null {
    return this.menu ? defaultHints() : null;
  }

  /** Shows `menu` (or none), closing the one open. */
  private openMenu(menu: RaceMenu | null): void {
    if (this.menu) this.menu.root.destroy({ children: true });
    this.menu = menu;
    if (menu) this.menuLayer.addChild(menu.root);
  }

  /** Leaves the race screen once, the way chosen. */
  private end(exit: RaceExit): void {
    if (this.done) return;
    this.done = true;
    this.onDone(this.race, exit);
  }

  private measure(elapsed: number, sim: number, draw: number): void {
    const s = this.stats;
    s.frames++;
    s.sim += sim;
    s.draw += draw;
    s.acc += elapsed;
    s.worstMs = Math.max(s.worstMs, elapsed * 1000);
    if (s.acc < 1) return;
    const n = s.frames;
    this.perf.text = `${n} FPS · sim ${(s.sim / n).toFixed(1)} ms · draw ${(s.draw / n).toFixed(1)} ms · worst ${s.worstMs.toFixed(0)} ms · ${this.opts.humans}P ${this.race.racers.length} racers ${this.opts.difficulty.id} · tex ${Math.round(this.store.bytes / 1024)} KB`;
    if (this.opts.showPerf) console.log(this.perf.text);
    Object.assign(s, { frames: 0, sim: 0, draw: 0, acc: 0, worstMs: 0 });
  }

  destroy(): void {
    audio.stopEngines();
    // The views own their render targets: free them, not only the display objects.
    for (const v of this.views) v.destroy();
    this.root.destroy({ children: true });
  }
}
