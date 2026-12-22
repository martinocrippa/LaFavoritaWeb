// La Favorita 1.0 — entry point. Boots into the main page and the menus (M3, src/game.ts).
// URL parameters go straight into a race, for tests and the Raspberry Pi gate (COD-015):
//   ?players=1..4   human players (split screen)      ?racers=2..12     racers (default: difficulty)
//   ?track=T02      track id                          ?seed=N           race seed
//   ?diff=newbie|normal|hard|crazy                    ?perf=1           frame-time overlay
//   ?auto=1         humans driven by the AI (unattended runs)
//   ?skip=N         simulate N seconds before showing the race (checks mid-race)
//   ?scale=0.5      draws at this share of the window and enlarges it (the Raspberry Pi: 1080p was too slow)
//   ?live=1         rasterises all the art in the browser instead of the baked files (?baked=1: baked in dev)

// Pixi without eval: required by the strict Content-Security-Policy in index.html.
import 'pixi.js/unsafe-eval';
import { Application, Container, Graphics } from 'pixi.js';
import { loadFonts } from './ui/fonts.ts';
import { content, validateContent, type Difficulty } from './core/content.ts';
import { InputManager } from './input/input.ts';
import { TouchPad } from './input/touch.ts';
import { TextureStore } from './render/textures.ts';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH, fitScreen, onWideContent, setStageExtra, stageExtra, wideContentShown } from './render/layout.ts';
import { Game } from './game.ts';
import { audio } from './audio/audio.ts';

const RACE_PARAMS = ['players', 'racers', 'track', 'seed', 'diff', 'auto', 'skip', 'perf'];

function param(name: string, fallback: number, min: number, max: number): number {
  const v = Number(new URLSearchParams(location.search).get(name));
  return Number.isFinite(v) && v >= min && v <= max && v !== 0 ? Math.floor(v) : fallback;
}

// Offline (not in dev): the service worker stores the core at once and the rest in the background between
// screens (offlineFill in game.ts; tools/vite-plugin-offline.ts, D345), so a phone over 4G does not download
// the whole game while loading its first race.
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});

async function boot(): Promise<void> {
  const problems = validateContent(content);
  if (problems.length) throw new Error('content: ' + problems.join('; '));

  await loadFonts();
  const app = new Application();
  await app.init({ width: LOGICAL_WIDTH, height: LOGICAL_HEIGHT, background: '#222222', antialias: false, preference: 'webgl', powerPreference: 'high-performance' });
  document.body.appendChild(app.canvas);

  const screen = new Container();
  app.stage.addChild(screen);
  // Nothing outside the stage: menu leaves and thrown objects flew over the dark bands (author 13/12).
  // The stage is the 16:9 frame plus what a wider window shows on its sides (INT-123).
  const frame = new Graphics().rect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT).fill(0xffffff);
  screen.addChild(frame);
  screen.mask = frame;
  // Pixel art: drawn smaller and enlarged without smoothing it looks the same, at a fraction of the work.
  const k = Math.max(0.25, Math.min(1, Number(new URLSearchParams(location.search).get('scale')) || 1));
  if (k < 1) app.canvas.style.imageRendering = 'pixelated';
  const resize = () => {
    // The layout size of the page (on the iPhone innerWidth/innerHeight still had the old orientation
    // when the turn's resize came: the game stayed cut, with grey boxes, author 13/12).
    const cw = document.documentElement.clientWidth || window.innerWidth;
    const ch = document.documentElement.clientHeight || window.innerHeight;
    const w = Math.round(cw * k);
    const h = Math.round(ch * k);
    app.renderer.resize(w, h);
    app.canvas.style.width = `${cw}px`;
    app.canvas.style.height = `${ch}px`;
    const f = fitScreen(w, h);
    screen.scale.set(f.scale);
    screen.position.set(f.x, f.y);
    setStageExtra(f.extra);
    mask();
  };
  const mask = () => {
    const e = wideContentShown() ? stageExtra() : 0;
    frame.clear().rect(-e, 0, LOGICAL_WIDTH + 2 * e, LOGICAL_HEIGHT).fill(0xffffff);
  };
  onWideContent(mask);
  window.addEventListener('resize', resize);
  window.visualViewport?.addEventListener('resize', resize);
  // Safari settles the new size a moment after turning: measure again a few times.
  window.addEventListener('orientationchange', () => [100, 350, 800].forEach((ms) => setTimeout(resize, ms)));
  resize();
  // No zoom on phones (Safari ignores user-scalable=no): pinch and double tap do nothing.
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  let lastTap = 0;
  document.addEventListener('touchend', (e) => {
    if (e.timeStamp - lastTap < 350) e.preventDefault();
    lastTap = e.timeStamp;
  }, { passive: false });

  // The published game uses the art baked by the build (COD-014); ?live=1 rasterises it all, ?baked=1 tries the
  // baked files in development (after a build).
  const q = new URLSearchParams(location.search);
  const store = await TextureStore.load(import.meta.env.BASE_URL, q.get('live') !== '1' && (import.meta.env.PROD || q.get('baked') === '1'));
  const input = new InputManager();
  input.onPadPress = () => audio.wake();
  input.touch = new TouchPad({ ...content.texts.controls, ...content.texts.touch }, (id) => store.urlOf(id));
  const game = new Game(screen, app.renderer, store, input);
  // Development only: game and race state for the console and the automated checks.
  if (import.meta.env.DEV) {
    Object.defineProperty(window, 'lf', { configurable: true, get: () => game.debug });
    (window as unknown as { game: Game }).game = game;
    // The bake check (tools/bake.ts) reads what was asked for and not baked.
    (window as unknown as { lfStore: TextureStore }).lfStore = store;
  }

  if (RACE_PARAMS.some((p) => q.has(p))) {
    const players = param('players', 1, 1, 4);
    const difficulty: Difficulty = content.rules.difficulties.find((d) => d.id === q.get('diff')) ?? (content.rules.difficulties[1] as Difficulty);
    const racers = param('racers', difficulty.racers, Math.max(2, players), 12);
    game.directRace(
      {
        trackId: q.get('track') ?? 'T02',
        field: content.characters.slice(0, racers).map((c) => c.id),
        humans: players,
        difficulty,
        seed: param('seed', 1, 1, 2 ** 31),
        skip: param('skip', 0, 1, 600),
        auto: q.get('auto') === '1',
        showPerf: q.get('perf') === '1',
      },
      ['kb1', 'kb2', 'pad0', 'pad1'].slice(0, players),
    );
  } else game.title();
  // The waiting screen stays until the first screen is on the stage (Game.go hides it): on the Pi that art takes
  // about a minute, and removing it earlier left a blank grey canvas for all that time.

  let last = performance.now();
  app.ticker.add(() => {
    const now = performance.now();
    const elapsed = Math.min(0.25, (now - last) / 1000);
    last = now;
    game.update(elapsed);
  });
}

boot().catch((err: unknown) => {
  console.error(err);
  const el = document.getElementById('boot');
  if (el) el.innerHTML = '';
  if (el) el.append(Object.assign(document.createElement('span'), { textContent: `Errore di avvio: ${err instanceof Error ? err.message : String(err)}` }));
});
