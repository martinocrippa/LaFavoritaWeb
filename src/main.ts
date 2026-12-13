// La Favorita 1.0 — entry point. Boots into the main page and the menus (M3, src/game.ts).
// URL parameters go straight into a race, for tests and the Raspberry Pi gate (COD-015):
//   ?players=1..4   human players (split screen)      ?racers=2..12     racers (default: difficulty)
//   ?track=T02      track id                          ?seed=N           race seed
//   ?diff=newbie|normal|hard|crazy                    ?perf=1           frame-time overlay
//   ?auto=1         humans driven by the AI (unattended runs)
//   ?skip=N         simulate N seconds before showing the race (checks mid-race)
//   ?scale=0.5      draws at this share of the window and enlarges it (the Raspberry Pi: 1080p was too slow)

// Pixi without eval: required by the strict Content-Security-Policy in index.html.
import 'pixi.js/unsafe-eval';
import { Application, Container, Graphics } from 'pixi.js';
import { loadFonts } from './ui/fonts.ts';
import { content, validateContent, type Difficulty } from './core/content.ts';
import { InputManager } from './input/input.ts';
import { TouchPad } from './input/touch.ts';
import { TextureStore } from './render/textures.ts';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH, fitScreen } from './render/layout.ts';
import { Game } from './game.ts';

const RACE_PARAMS = ['players', 'racers', 'track', 'seed', 'diff', 'auto', 'skip', 'perf'];

function param(name: string, fallback: number, min: number, max: number): number {
  const v = Number(new URLSearchParams(location.search).get(name));
  return Number.isFinite(v) && v >= min && v <= max && v !== 0 ? Math.floor(v) : fallback;
}

// Offline: the service worker keeps the whole game cached after the first visit (not in dev).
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
  // Nothing outside the 16:9 frame: menu leaves and thrown objects flew over the dark bands (author 13/12).
  const frame = new Graphics().rect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT).fill(0xffffff);
  screen.addChild(frame);
  screen.mask = frame;
  // Pixel art: drawn smaller and enlarged without smoothing it looks the same, at a fraction of the work.
  const k = Math.max(0.25, Math.min(1, Number(new URLSearchParams(location.search).get('scale')) || 1));
  if (k < 1) app.canvas.style.imageRendering = 'pixelated';
  const resize = () => {
    const w = Math.round(window.innerWidth * k);
    const h = Math.round(window.innerHeight * k);
    app.renderer.resize(w, h);
    app.canvas.style.width = `${window.innerWidth}px`;
    app.canvas.style.height = `${window.innerHeight}px`;
    const f = fitScreen(w, h);
    screen.scale.set(f.scale);
    screen.position.set(f.x, f.y);
  };
  window.addEventListener('resize', resize);
  resize();

  const store = await TextureStore.load(import.meta.env.BASE_URL);
  const input = new InputManager();
  input.touch = new TouchPad({ ...content.texts.controls, ...content.texts.touch }, (id) => store.urlOf(id));
  const game = new Game(screen, app.renderer, store, input);
  // Development only: game and race state for the console and the automated checks.
  if (import.meta.env.DEV) {
    Object.defineProperty(window, 'lf', { configurable: true, get: () => game.debug });
    (window as unknown as { game: Game }).game = game;
  }

  const q = new URLSearchParams(location.search);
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
