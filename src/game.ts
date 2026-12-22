// The game flow (UI spec "Flusso", master spec §5.1): main page → menu (players, password,
// options) → garage → mode and difficulty → track or championship → race → results → table /
// podium → back to the menu. One screen at a time on the logical 960×540 stage; the next one loads
// its art before it replaces the current one. Progress is saved after every change (spec §4.3),
// never during a race.

import { offlineFill, showLoading } from './screens/loading.ts';
import type { Container, Renderer } from 'pixi.js';
import { content, type Difficulty } from './core/content.ts';
import {
  addChampionshipRace, championshipOrder, championshipOver, endChampionship, raceField, raceResults, startChampionship, updateRecords,
  type ChampionshipRun, type SaveData,
} from './core/progress.ts';
import { Rng } from './core/rng.ts';
import type { RaceState } from './core/race.ts';
import { loadSave, writeSave } from './core/save-store.ts';
import type { InputManager } from './input/input.ts';
import { NavTracker, deviceOf, type SourceId } from './input/menu-nav.ts';
import type { TextureStore } from './render/textures.ts';
import { ArtSet, type Screen } from './screens/kit.ts';
import { GarageScreen, type PlayerPick } from './screens/garage.ts';
import { MenuScreen, ModeScreen, OptionsScreen, PasswordScreen, TitleScreen, TrackScreen, type ModeChoice } from './screens/menus.ts';
import { PodiumScreen, StandingsScreen, raceAwards } from './screens/podium.ts';
import { audio, musicFor } from './audio/audio.ts';
import { HINT_ART, HintBar, defaultHints } from './ui/hints.ts';
import { ControlsScreen } from './screens/controls.ts';
import { setWideContent } from './render/layout.ts';
import { RaceScreen, trackBuilt, type RaceSetupOptions } from './screens/race-screen.ts';
import { TrackCardScreen } from './screens/track-card.ts';
import type { RaceExit } from './screens/race-menu.ts';

export class Game {
  private readonly stage: Container;
  private readonly renderer: Renderer;
  private readonly store: TextureStore;
  private readonly input: InputManager;
  private readonly art: ArtSet;
  private readonly nav = new NavTracker();
  readonly save: SaveData;
  private current: Screen | null = null;
  private loading = 0;
  private readonly hintBar: HintBar;
  private hintArt = false;
  /** The players of this session, from the garage. */
  private picks: PlayerPick[] = [];
  private players = 1;
  /** Development only: the race on screen, for the console and the automated checks. */
  debug: unknown = null;

  constructor(stage: Container, renderer: Renderer, store: TextureStore, input: InputManager) {
    this.stage = stage;
    this.renderer = renderer;
    this.store = store;
    this.input = input;
    this.art = new ArtSet(store);
    // The button row over every screen (D347); its icons are small and load once.
    this.hintBar = new HintBar(this.art);
    stage.addChild(this.hintBar.root);
    void this.art.load(HINT_ART).then(() => (this.hintArt = true));
    this.save = loadSave();
    audio.setVolumes(this.save.settings.music, this.save.settings.sfx);
    audio.voicesOn = this.save.settings.voices;
  }

  private persist(): void {
    writeSave(this.save);
  }

  /** Builds the next screen, then swaps it in (a newer request wins over a slower older one). */
  private go(make: () => Promise<Screen>): void {
    const token = ++this.loading;
    offlineFill(false);
    // The waiting screen when building takes more than a moment (menus are quick; a race is not, on the Pi).
    const slow = setTimeout(() => showLoading(true), 300);
    const done = () => {
      clearTimeout(slow);
      if (token === this.loading) {
        showLoading(false);
        offlineFill(true);
      }
    };
    make()
      .finally(done)
      .then((screen) => {
        if (token !== this.loading) {
          this.art.release(screen.root);
          return screen.destroy();
        }
        if (this.current) {
          // A shared background still in the old screen is taken out first (the new one may have it already).
          this.art.release(this.current.root);
          this.current.destroy();
        }
        this.current = screen;
        // A race fills a window wider than 16:9; the menus once Design's backgrounds are wide (INT-123).
        setWideContent(screen instanceof RaceScreen || this.art.wideBackdrops);
        this.stage.addChildAt(screen.root, 0);
        this.nav.reset();
        // The music of the moment (audio spec): the same piece goes on from one menu to the next.
        audio.music(
          screen instanceof RaceScreen ? screen.music
          : musicFor({ kind: screen instanceof TitleScreen ? 'title' : screen instanceof GarageScreen ? 'garage' : 'menu' }),
        );
      })
      .catch((err: unknown) => console.error(err));
  }

  update(dt: number): void {
    // Touch buttons: driving controls in a race, arrows and OK elsewhere (the results board too).
    const racing = this.current instanceof RaceScreen && !this.current.race.over;
    this.input.touch?.setMode(racing ? ((this.current as RaceScreen).autoAccelerate ? 'raceAuto' : 'race') : 'menu');
    const presses = this.nav.update(this.input.navStates(this.save.settings.controls.kb1, this.save.settings.controls.kb2), dt);
    // Menu clicks; in a race the arrows steer, so they stay silent there.
    if (!(this.current instanceof RaceScreen)) {
      const p = presses[0]?.nav;
      if (p) audio.play(p === 'confirm' ? 'ui:confirm' : p === 'back' ? 'ui:back' : 'ui:move');
    }
    this.current?.update(dt, presses);
    this.art.tick(dt);
    const hints = this.current ? (this.current.hints ? this.current.hints() : defaultHints()) : null;
    this.hintBar.set(hints, this.input.touch?.active ? 'none' : this.input.padCount() > 0 && this.hintArt ? 'pad' : 'keys');
  }

  // ------------------------------------------------------------ menus

  /** Sources that can drive a player: the two keyboard layouts and each connected pad. */
  private sourceCount(): number {
    return 2 + this.input.padCount();
  }

  title(): void {
    this.go(() => TitleScreen.create(this.art, () => this.menu()));
  }

  menu(level: 'main' | 'players' = 'main'): void {
    this.go(() =>
      MenuScreen.create(this.art, () => this.sourceCount(), {
        players: (n) => this.garage(n),
        password: () => this.go(() => PasswordScreen.create(this.art, this.save, (changed) => {
          if (changed) this.persist();
          this.menu();
        })),
        options: () => this.options(),
        back: () => this.title(),
      }, level),
    );
  }

  /** Options; `focus` 3 comes back from the controls onto their entry. */
  private options(focus = 0): void {
    this.go(() =>
      OptionsScreen.create(this.art, this.save.settings, () => this.persist(), () => this.menu(), () =>
        this.go(() => ControlsScreen.create(this.art, this.save.settings.controls, () => this.persist(), () => this.options(3))), focus),
    );
  }

  garage(players: number): void {
    this.players = players;
    this.go(() =>
      GarageScreen.create(this.art, players, (picks) => {
        this.picks = picks;
        // Each player drives with the device that confirmed their driver.
        this.input.devices.length = 0;
        this.input.devices.push(...picks.map((p) => deviceOf(p.source, this.save.settings.controls.kb1, this.save.settings.controls.kb2, this.save.settings.controls.pad)));
        this.mode();
      }, () => this.menu('players')),
    );
  }

  private humans(): string[] {
    return this.picks.map((p) => p.character);
  }

  mode(): void {
    this.go(() => ModeScreen.create(this.art, this.save, this.humans(), (c) => this.choose(c), () => this.garage(this.players)));
  }

  private choose(c: ModeChoice): void {
    if (c.mode === 'single') {
      this.go(() => TrackScreen.create(this.art, this.save, trackBuilt, (track) => this.singleRace(track, c.difficulty), () => this.mode()));
      return;
    }
    const run = c.resume && this.save.current ? this.save.current : startChampionship(this.save, c.mode, c.difficulty, this.humans(), seedNow(), trackBuilt);
    this.persist();
    this.championshipRace(run);
  }

  // ------------------------------------------------------------ races

  /**
   * A race: first the track card (D351) while the race builds behind it, then the race. `card` false
   * (races started from the address, for the automated checks) goes straight to the race.
   */
  private race(opts: RaceSetupOptions, done: (race: RaceState, exit: RaceExit) => void, card = true): void {
    const build = async () => {
      const screen = await RaceScreen.create(this.renderer, this.store, this.art, this.input, opts, done);
      if (import.meta.env.DEV) this.debug = screen.debug;
      return screen;
    };
    if (!card) return this.go(build);
    const built = build();
    built.catch((err: unknown) => {
      console.error(err);
      this.menu();
    });
    const info = {
      trackId: opts.trackId,
      humans: opts.field.slice(0, opts.humans),
      race: opts.championship && this.save.current ? { n: this.save.current.next + 1, of: this.save.current.tracks.length } : undefined,
    };
    this.go(() => TrackCardScreen.create(this.art, info, built, () => this.go(() => built)));
  }

  singleRace(track: string, difficulty: Difficulty): void {
    const seed = seedNow();
    const field = raceField(this.humans(), difficulty.racers, new Rng(seed));
    this.race({ trackId: track, field, humans: this.picks.length, difficulty, seed }, (race, exit) => {
      // A race left from the pause has no result.
      if (race.over) {
        updateRecords(this.save, race, track);
        this.persist();
      }
      // End-of-race and pause menus (author 12/12).
      if (exit === 'retry') return this.singleRace(track, difficulty);
      if (exit === 'track') return this.go(() => TrackScreen.create(this.art, this.save, trackBuilt, (t) => this.singleRace(t, difficulty), () => this.mode()));
      if (exit === 'vehicle') return this.garage(this.players);
      if (exit === 'quit') return this.menu();
      const top = raceResults(race).slice(0, 3).map((r) => r.character);
      this.go(() => PodiumScreen.create(this.art, track, top, raceAwards(race), () => this.menu(), this.humans()));
    });
  }

  private championshipRace(run: ChampionshipRun): void {
    const difficulty = content.rules.difficulties.find((d) => d.id === run.difficulty) as Difficulty;
    const track = run.tracks[run.next] as string;
    // The same field for the whole championship; each race its own seed.
    this.race({ trackId: track, field: run.field, humans: run.humans.length, difficulty, seed: run.seed + run.next * 7919, championship: true }, (race, exit) => {
      // From the pause: the same race again, or the main menu (the championship stays saved to resume).
      if (exit === 'retry') return this.championshipRace(run);
      if (exit === 'quit') return this.menu();
      const results = raceResults(race);
      addChampionshipRace(run, results);
      updateRecords(this.save, race, track);
      const last = new Map(results.map((r) => [r.character, r.points]));
      if (!championshipOver(run)) {
        this.persist();
        this.go(() => StandingsScreen.create(this.art, run, last, false, () => this.championshipRace(run)));
        return;
      }
      const { playerWon } = endChampionship(this.save, run);
      this.persist();
      const top = championshipOrder(run).slice(0, 3);
      const podium = () => this.go(() => PodiumScreen.create(this.art, track, top, [], () => this.menu(), run.humans));
      // Lost: the table with "game over", then the podium of the winners anyway.
      this.go(() => StandingsScreen.create(this.art, run, last, !playerWon, podium));
    });
  }

  /** Straight into a race from the URL (tests, the Pi gate): no menus, players on the default devices. */
  directRace(opts: RaceSetupOptions, sources: SourceId[]): void {
    this.input.devices.length = 0;
    this.input.devices.push(...sources.map((s) => deviceOf(s, this.save.settings.controls.kb1, this.save.settings.controls.kb2, this.save.settings.controls.pad)));
    this.race(opts, (race, exit) => {
      if (exit === 'retry') return this.directRace(opts, sources);
      if (exit !== 'next') return this.title();
      const top = raceResults(race).slice(0, 3).map((r) => r.character);
      this.go(() => PodiumScreen.create(this.art, opts.trackId, top, raceAwards(race), () => this.title(), opts.field.slice(0, opts.humans)));
    }, false);
  }
}

function seedNow(): number {
  return (Date.now() % 2 ** 31) || 1;
}
