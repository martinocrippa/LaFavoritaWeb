// Big race titles, text only (INT-037, D209: backgrounds looked like stickers peeled off the scene):
// Leckerli One in cream with an ink outline over a wider coloured outline and a light shadow, as in
// art/ui/lf_ui_titles.json (font, sizes, colours, screen position on the 960×540 logical screen);
// the words come from data/texts.json (D204). Animation from Design's note: snap in
// (scale 0 → 1.15 → 1 in 0.35 s), hold, out in 0.25 s.

import { Container, Text } from 'pixi.js';
import titlesJson from '../../art/ui/lf_ui_titles.json' with { type: 'json' };
import { content } from '../core/content.ts';
import { FONT_COMIC, FONT_TITLE } from './fonts.ts';

interface TitleSpec {
  font: string;
  size: number;
  fill: string;
  stroke: string | null;
  strokeWidth: number;
  outer?: string | null;
  outerWidth?: number;
  shadow?: { dx: number; dy: number; color: string; alpha: number } | null;
  lineScale?: number[];
  screen?: { cx: number; cy: number; maxWidth: number };
}

export type TitleId =
  | 'lf_ui_title_go'
  | 'lf_ui_title_finish'
  | 'lf_ui_title_win'
  | 'lf_ui_title_podium_2'
  | 'lf_ui_title_podium_3'
  | 'lf_ui_title_lose'
  | 'lf_ui_title_pause'
  | 'lf_ui_title_gameover'
  | 'lf_ui_title_logo';
const SPECS = titlesJson.titles as unknown as Record<TitleId, TitleSpec>;

/** Texts rendered at twice the logical size: sharp on a 1920×1080 output. */
const RES = 2;
const POP = 0.35;
const OUT = 0.25;

/** Scale of the snap-in/out animation at time t of a title shown for `hold` seconds. */
export function titleScale(t: number, hold: number): number {
  if (t < 0) return 0;
  if (t < POP * 0.7) return (t / (POP * 0.7)) * 1.15;
  if (t < POP) return 1.15 - ((t - POP * 0.7) / (POP * 0.3)) * 0.15;
  if (t < POP + hold) return 1;
  const o = (t - POP - hold) / OUT;
  return o >= 1 ? 0 : 1 - o;
}

export class TitleCard {
  private readonly root = new Container();
  private readonly words = new Container();
  private readonly k: number;
  private readonly width: number;
  private readonly height: number;
  private key = '';
  private t = 0;
  private hold = 0;

  /**
   * view: width and height of the view in logical pixels; k: logical-to-view scale (smaller in split
   * screen). Design's screen positions are for a 960×540 view and scale with it.
   */
  constructor(parent: Container, view: { width: number; height: number }, k: number) {
    this.k = k;
    this.width = view.width;
    this.height = view.height;
    this.root.addChild(this.words);
    this.root.visible = false;
    parent.addChild(this.root);
  }

  /**
   * Shows `text` in the style of title `id` for `hold` seconds (Infinity: until hidden); showing the
   * same thing again does nothing.
   */
  show(id: TitleId, text: string, hold: number, cy?: number): void {
    const key = `${id}|${text}|${cy ?? ''}`;
    if (key === this.key) return;
    this.key = key;
    this.t = 0;
    this.hold = hold;
    const spec = SPECS[id];
    // `cy` moves the title up or down (the pause title over its menu), in 960×540 units.
    const screen = { ...(spec.screen ?? { cx: 480, cy: 200, maxWidth: 820 }), ...(cy !== undefined ? { cy } : {}) };
    const k = this.k;
    this.root.position.set(this.width * (screen.cx / 960), this.height * (screen.cy / 540));
    for (const c of this.words.removeChildren()) c.destroy({ children: true });

    const lines = content.texts.lines[text] ?? [text];
    const scales = spec.lineScale ?? [];
    const family = spec.font === 'Permanent Marker' ? FONT_COMIC : FONT_TITLE;
    // One line = shadow, wide coloured outline, then the cream text with its ink outline.
    const line = (s: string, size: number) => {
      const c = new Container();
      const pass = (fill: string, stroke: string | null | undefined, width: number) =>
        new Text({
          text: s,
          resolution: RES,
          style: {
            fontFamily: family,
            fontSize: Math.round(size),
            fill,
            ...(stroke && width > 0 ? { stroke: { color: stroke, width, join: 'round' as const } } : {}),
            padding: Math.ceil(width),
          },
        });
      const outerW = (spec.outerWidth ?? 0) * k * (size / (spec.size * k));
      const inkW = spec.strokeWidth * k * (size / (spec.size * k));
      const parts: Text[] = [];
      if (spec.shadow) {
        const sh = pass(spec.shadow.color, spec.shadow.color, Math.max(outerW, inkW));
        sh.alpha = spec.shadow.alpha;
        sh.position.set(spec.shadow.dx * k, spec.shadow.dy * k);
        parts.push(sh);
      }
      if (spec.outer && outerW > 0) parts.push(pass(spec.outer, spec.outer, outerW));
      parts.push(pass(spec.fill, spec.stroke, inkW));
      for (const p of parts) {
        p.anchor.set(0.5, 0);
        c.addChild(p);
      }
      return c;
    };
    const built = lines.map((s, i) => line(s, spec.size * k * (lines.length > 1 ? (scales[i] ?? 1) : 1)));
    // Shrink to Design's maximum width.
    const widest = Math.max(...built.map((c) => c.width));
    const fit = Math.min(1, Math.min(screen.maxWidth * k, this.width * 0.95) / widest);
    const heights = built.map((c) => c.height * 0.8 * fit);
    let y = -heights.reduce((a, h) => a + h, 0) / 2;
    built.forEach((c, i) => {
      c.scale.set(fit);
      c.position.set(0, y);
      y += heights[i] ?? 0;
      this.words.addChild(c);
    });
    this.root.visible = true;
  }

  hide(): void {
    this.key = '';
    this.root.visible = false;
  }

  update(dt: number): void {
    if (!this.root.visible) return;
    this.t += dt;
    const s = titleScale(this.t, this.hold);
    this.root.scale.set(s);
    if (s <= 0 && this.t > POP) this.root.visible = false;
  }
}
