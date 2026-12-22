// The track card before every race (D351, play-test 21/12: "before each race you don't know which track
// it is"). On Design's results blackboard: the track's name in the menu titles' style, its outline in
// chalk with the start line, the race number of a championship and who drives what, in the players'
// colours. It stays at least MIN_SECONDS and until the race is built (on the Pi about 2 s: the card
// covers the loading), then the race takes its place; A goes on as soon as the race is ready.

import { Container, Graphics, Sprite } from 'pixi.js';
import boardJson from '../../art/ui/lf_ui_results_board.json' with { type: 'json' };
import { content } from '../core/content.ts';
import type { Track } from '../engine/track.ts';
import type { NavPress } from '../input/menu-nav.ts';
import { LOGICAL_WIDTH } from '../render/layout.ts';
import { trackOutline } from '../ui/minimap.ts';
import { PLAYER_COLORS } from '../ui/race-hud.ts';
import { nextHints, type Hint } from '../ui/hints.ts';
import { ArtSet, MenuTitle, label, type Screen } from './kit.ts';
import { loadTrack } from './race-screen.ts';

const W = LOGICAL_WIDTH;
const MIN_SECONDS = 2.5;
const BOARD = { x: 210, y: 70, w: 540 };
const C = boardJson.colors;
/** Design's postcard of the track (INT-132, D359): pinned on the barn wall left of the board, a little
 *  askew, with an ink shadow; it never covers the board. */
const POSTCARD = { cx: 111, cy: 150, w: 190, turn: (-5 * Math.PI) / 180, shadow: { dx: 5, dy: 6, alpha: 0.35 } };
const postcardId = (trackId: string) => `lf_ui_postcard_${trackId.toLowerCase()}`;

export interface TrackCardInfo {
  trackId: string;
  /** Characters of the human players, in player order. */
  humans: string[];
  /** Race number and count, in a championship. */
  race?: { n: number; of: number };
}

export class TrackCardScreen implements Screen {
  readonly root = new Container();
  private t = 0;
  private ready = false;
  private gone = false;
  private readonly onGo: () => void;

  /** `built` settles when the race is ready; `onGo` swaps it in (called once). */
  static async create(art: ArtSet, info: TrackCardInfo, built: Promise<unknown>, onGo: () => void): Promise<TrackCardScreen> {
    const card = postcardId(info.trackId);
    const postcard = art.textures.has(card) ? [[card, POSTCARD.w] as [string, number]] : [];
    await art.load([['lf_trk_garage_bg', W, 1], ['lf_ui_results_board', 640], ...postcard, ...[1, 2, 3, 4].map((n) => [`lf_ui_player_p${n}`, 30] as [string, number])]);
    return new TrackCardScreen(art, info, await loadTrack(info.trackId), built, onGo);
  }

  private constructor(art: ArtSet, info: TrackCardInfo, track: Track, built: Promise<unknown>, onGo: () => void) {
    this.onGo = onGo;
    void built.then(() => (this.ready = true), () => (this.ready = true));
    this.root.addChild(art.backdrop('lf_trk_garage_bg', 0, 0, W));
    this.root.addChild(new Graphics().rect(0, 0, W, 540).fill({ color: '#222222', alpha: 0.35 }));
    const [bw, bh] = boardJson.viewBox as [number, number];
    const k = BOARD.w / bw;
    const board = art.sprite('lf_ui_results_board', BOARD.x, BOARD.y, BOARD.w, bh * k) as Sprite;
    this.root.addChild(board);
    const card = postcardId(info.trackId);
    if (art.textures.has(card)) {
      const { cx, cy, w, turn, shadow } = POSTCARD;
      for (const ink of [true, false]) {
        const s = art.sprite(card, 0, 0, w);
        s.anchor.set(0.5);
        s.rotation = turn;
        s.position.set(cx + (ink ? shadow.dx : 0), cy + (ink ? shadow.dy : 0));
        if (ink) {
          s.tint = '#222222';
          s.alpha = shadow.alpha;
        }
        this.root.addChild(s);
      }
    }
    const name = content.tracks.find((t) => t.id === info.trackId)?.name ?? info.trackId;
    this.root.addChild(new MenuTitle('standings').words(name, W / 2, 34, 520).root);

    // The outline in chalk, in the left part of the board, with the start/finish line.
    const def = track.def;
    const linear = def.finish !== undefined;
    const o = trackOutline(track, linear);
    const box = { x: BOARD.x + 50 * k, y: BOARD.y + 60 * k, w: 330 * k, h: 400 * k };
    const size = Math.min(box.w, box.h);
    const ox = box.x + (box.w - size) / 2;
    const oy = box.y + (box.h - size) / 2;
    const pts = o.points.map((p) => ({ x: ox + p.x * size, y: oy + p.y * size }));
    const line = new Graphics();
    line.moveTo(pts[0]!.x, pts[0]!.y);
    for (const p of pts.slice(1)) line.lineTo(p.x, p.y);
    if (!linear) line.closePath();
    line.stroke({ width: 6, color: C.chalk, alpha: 0.9, join: 'round', cap: 'round' });
    this.root.addChild(line);
    // Start (and finish) where the race starts: a flag-like dot.
    const finishIdx = linear ? Math.min(pts.length - 1, def.finish ?? 0) : (def.startSegments?.[0] ?? 0);
    const f = pts[finishIdx] ?? pts[0]!;
    this.root.addChild(new Graphics().circle(f.x, f.y, 10).fill(C.winnerTime).stroke({ width: 3, color: '#222222' }));

    // Right part: race of the championship, then who drives.
    const words = content.texts.trackCard ?? {};
    let y = BOARD.y + 90 * k;
    const x = BOARD.x + 400 * k;
    if (info.race) {
      this.root.addChild(label(`${words.race ?? 'GARA'} ${info.race.n}/${info.race.of}`, x, y, { size: 28, fill: C.header, align: 'left' }));
      y += 50;
    }
    info.humans.forEach((id, i) => {
      const who = content.characters.find((c) => c.id === id)?.name.toUpperCase() ?? id;
      this.root.addChild(art.sprite(`lf_ui_player_p${i + 1}`, x, y - 15, 30));
      this.root.addChild(label(who, x + 40, y, { size: 26, fill: PLAYER_COLORS[i] ?? C.chalk, align: 'left', maxWidth: 150 * k + 40 }));
      y += 42;
    });
  }

  update(dt: number, presses: NavPress[]): void {
    this.t += dt;
    if (this.gone || !this.ready) return;
    if (this.t >= MIN_SECONDS || (this.t > 0.6 && presses.some((p) => p.nav === 'confirm'))) {
      this.gone = true;
      this.onGo();
    }
  }

  /** "A goes on" only once the race is ready. */
  hints(): Hint[] | null {
    return this.ready ? nextHints() : null;
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }
}
