// The bake page (COD-014): opened by tools/bake.ts in a headless browser on the dev server. It goes through
// what the game draws (every screen, the twelve drivers in the garage and on the podium, every track with
// all twelve racers as players) with the real code and a recording texture store, so the baked files are
// exactly what the game would rasterise. tools/bake.ts then takes them out as PNG files.

import { content } from '../../src/core/content.ts';
import { loadSave } from '../../src/core/save-store.ts';
import type { Racer } from '../../src/core/race.ts';
import type { Frame, RigSpec } from '../../src/render/baked.ts';
import { loadRaceTextures } from '../../src/render/race-view.ts';
import { TextureStore } from '../../src/render/textures.ts';
import { ControlsScreen } from '../../src/screens/controls.ts';
import { GarageScreen } from '../../src/screens/garage.ts';
import { ArtSet, type Screen } from '../../src/screens/kit.ts';
import { MenuScreen, ModeScreen, OptionsScreen, PasswordScreen, TitleScreen, TrackScreen } from '../../src/screens/menus.ts';
import { PodiumScreen, StandingsScreen } from '../../src/screens/podium.ts';
import { loadRaceMenuArt } from '../../src/screens/race-menu.ts';
import { loadTrack, trackBuilt } from '../../src/screens/race-screen.ts';
import { TrackCardScreen } from '../../src/screens/track-card.ts';
import { loadHudArt } from '../../src/ui/race-hud.ts';
import { loadFonts } from '../../src/ui/fonts.ts';

/** Largest page of packed rig layers (the Pi's GPU takes 4096; half keeps uploads small). */
const PAGE = 2048;
/** Empty pixels around each layer in a page: linear sampling must not pick up the neighbour. */
const GAP = 2;

const tex = new Map<string, HTMLCanvasElement>();
const rigs = new Map<string, { spec: RigSpec; canvases: HTMLCanvasElement[] }>();
const log: string[] = [];
const state = { done: false, error: '' };

function say(msg: string): void {
  log.push(msg);
  console.log(`[bake] ${msg}`);
}

/** Shelf packing: layers sorted by height, in rows, a new page when one is full. */
function pack(canvases: HTMLCanvasElement[]): { pages: HTMLCanvasElement[]; frames: Frame[] } {
  const order = canvases.map((_, i) => i).sort((a, b) => canvases[b]!.height - canvases[a]!.height);
  const places: { page: number; x: number; y: number }[] = [];
  const sizes: { w: number; h: number }[] = [];
  let page = -1;
  let x = 0, y = 0, rowH = 0;
  const newPage = () => {
    page++;
    sizes.push({ w: 0, h: 0 });
    x = 0;
    y = 0;
    rowH = 0;
  };
  newPage();
  for (const i of order) {
    const c = canvases[i]!;
    const w = c.width + GAP, h = c.height + GAP;
    if (x > 0 && x + w > PAGE) {
      x = 0;
      y += rowH;
      rowH = 0;
    }
    if (y > 0 && y + h > PAGE) newPage();
    places[i] = { page, x, y };
    const s = sizes[page]!;
    s.w = Math.max(s.w, x + c.width);
    s.h = Math.max(s.h, y + c.height);
    x += w;
    rowH = Math.max(rowH, h);
  }
  const pages = sizes.map((s) => Object.assign(document.createElement('canvas'), { width: Math.max(1, s.w), height: Math.max(1, s.h) }));
  const frames: Frame[] = canvases.map((c, i) => {
    const p = places[i]!;
    pages[p.page]!.getContext('2d')!.drawImage(c, p.x, p.y);
    return [p.page, p.x, p.y, c.width, c.height];
  });
  return { pages, frames };
}

const png = (c: HTMLCanvasElement) => c.toDataURL('image/png');

/** Runs a screen's loading; what fails after its art is loaded does not matter here. */
async function screen(name: string, make: () => Promise<Screen>): Promise<void> {
  try {
    (await make()).destroy();
  } catch (e) {
    say(`${name}: ${e instanceof Error ? e.message : String(e)} (art loaded before the error is kept)`);
  }
}

async function bake(): Promise<void> {
  await loadFonts();
  const store = await TextureStore.load('/');
  store.recorder = {
    tex: (key, canvas) => void tex.set(key, canvas),
    rig: (key, spec, canvases) => void rigs.set(key, { spec, canvases }),
  };
  const art = new ArtSet(store);
  const save = loadSave();
  const noop = () => {};
  const chars = content.characters;
  const tracks = content.tracks.map((t) => t.id).filter(trackBuilt);

  say('menus');
  await screen('title', () => TitleScreen.create(art, noop));
  await screen('menu', () => MenuScreen.create(art, () => 1, {} as never));
  await screen('options', () => OptionsScreen.create(art, save.settings, noop, noop, noop));
  await screen('controls', () => ControlsScreen.create(art, save.settings.controls, noop, noop));
  await screen('password', () => PasswordScreen.create(art, save, noop));
  await screen('mode', () => ModeScreen.create(art, save, [chars[0]!.id], noop, noop));
  await screen('track', () => TrackScreen.create(art, save, trackBuilt, noop, noop));
  await screen('standings', () => StandingsScreen.create(art, { tracks, results: [], humans: [] } as never, new Map(), false, noop));

  say('garage');
  const garage = await GarageScreen.create(art, 1, noop, noop);
  const show = (garage as unknown as { show(i: number, dir: number): Promise<void> }).show.bind(garage);
  for (let i = 1; i < chars.length; i++) await show(i, 1);
  garage.destroy();

  // Every driver in every place of the podium, every track's landscape, every award, every driver's lost face.
  const awards = (['attack', 'explosion', 'overtake', 'damage', 'rollover'] as const).map((id, i) => ({ id, character: chars[i]!.id }));
  for (let j = 0; j < Math.max(tracks.length, chars.length); j++) {
    const pick = (k: number) => chars[(j + k) % chars.length]!.id;
    const track = tracks[j % tracks.length]!;
    say(`podium ${track}`);
    await screen(`podium ${track}`, () => PodiumScreen.create(art, track, [pick(0), pick(1), pick(2)], awards, noop, [pick(3)]));
  }

  // Every track with all the drivers as players: every view, every tread phase, every face of the HUD.
  const racers = chars.map((character) => ({ human: true, character })) as unknown as Racer[];
  const subjects = chars.map((c) => c.subject);
  await loadRaceMenuArt(art);
  for (const id of tracks) {
    say(`race ${id}`);
    // The track card before the race, with the track's postcard (D351, D360).
    await screen(`card ${id}`, () => TrackCardScreen.create(art, { trackId: id, humans: [chars[0]!.id] }, Promise.resolve(), noop));
    const track = await loadTrack(id);
    const t = await loadRaceTextures(store, track, racers);
    await t.loadLater();
    const linear = content.tracks.find((x) => x.id === id)?.kind === 'linear';
    await loadHudArt(store, track, subjects, linear);
    for (const r of t.skyRigs) r.destroy();
  }
  if (store.missing.length) say(`placeholders (missing art): ${[...new Set(store.missing)].join(', ')}`);
  say(`recorded ${tex.size} textures, ${rigs.size} rigs`);
}

(window as unknown as { __bake: unknown }).__bake = {
  state,
  log,
  list: () => ({ tex: [...tex.keys()], rigs: [...rigs.keys()] }),
  tex: (key: string) => png(tex.get(key)!),
  rig: (key: string) => {
    const r = rigs.get(key)!;
    const { pages, frames } = pack(r.canvases);
    return { spec: r.spec, frames, pages: pages.map(png) };
  },
};

bake().then(
  () => void (state.done = true),
  (e: unknown) => {
    state.error = e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e);
    state.done = true;
  },
);
