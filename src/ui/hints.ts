// The button row at the bottom of every screen (D347, play-test 21/12: "it is not clear which button
// does what"). One row for the whole game, drawn by Game over the screen: each screen says which
// buttons it answers (Screen.hints), the default is "A choose · B back". With a gamepad it shows
// Design's button icons; without, the keyboard's keys; on a touch screen nothing (the OK button is there).

import { Container, Graphics } from 'pixi.js';
import { content } from '../core/content.ts';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH } from '../render/layout.ts';
import { label, type ArtSet } from '../screens/kit.ts';

export type HintKey = 'a' | 'b' | 'lr';
export interface Hint {
  key: HintKey;
  text: string;
}
export type HintMode = 'pad' | 'keys' | 'none';

const words = () => content.texts.hints ?? {};

/** The row most screens show: A confirms, B goes back. */
export function defaultHints(): Hint[] {
  return [
    { key: 'a', text: words().choose ?? 'Ciapa' },
    { key: 'b', text: words().back ?? 'Indré' },
  ];
}

/** Only "A goes on" (results, standings, podium). */
export function nextHints(): Hint[] {
  return [{ key: 'a', text: words().next ?? 'Inanz' }];
}

const ICON = 24;
const Y = LOGICAL_HEIGHT - 17;
const SIZE = 17;

const ICONS: Record<HintKey, string[]> = { a: ['lf_ui_btn_a'], b: ['lf_ui_btn_b'], lr: ['lf_ui_btn_left', 'lf_ui_btn_right'] };
export const HINT_ART: [string, number][] = [...new Set(Object.values(ICONS).flat())].map((id) => [id, ICON]);

export class HintBar {
  readonly root = new Container();
  private shown = '';

  private readonly art: ArtSet;

  constructor(art: ArtSet) {
    this.art = art;
  }

  /** Shows `hints` (null: none) for the input in use; rebuilt only when something changes. */
  set(hints: Hint[] | null, mode: HintMode): void {
    const key = mode === 'none' || !hints?.length ? '' : `${mode}|${hints.map((h) => `${h.key}:${h.text}`).join('|')}`;
    if (key === this.shown) return;
    this.shown = key;
    for (const c of this.root.removeChildren()) c.destroy({ children: true });
    if (!key || !hints) return;
    const row = new Container();
    let x = 0;
    for (const h of hints) {
      if (x > 0) x += 22;
      if (mode === 'pad') {
        for (const id of ICONS[h.key]) {
          row.addChild(this.art.sprite(id, x, Y - ICON / 2, ICON, ICON));
          x += ICON + 2;
        }
      } else {
        const k = h.key === 'a' ? (words().keyConfirm ?? 'INVIO') : h.key === 'b' ? (words().keyBack ?? 'ESC') : '← →';
        const t = label(k, 0, Y, { size: SIZE - 2, fill: '#222222', align: 'left' });
        const w = t.width + 12;
        row.addChild(new Graphics().roundRect(x, Y - 11, w, 22, 6).fill('#F4EEE2'));
        t.x = x + 6;
        row.addChild(t);
        x += w + 2;
      }
      const t = label(h.text, x + 4, Y, { size: SIZE, stroke: '#222222', strokeWidth: 4, align: 'left' });
      row.addChild(t);
      x += 4 + t.width;
    }
    const pad = 12;
    this.root.addChild(new Graphics().roundRect(-pad, Y - 15, x + 2 * pad, 30, 15).fill({ color: '#222222', alpha: 0.55 }), row);
    this.root.x = Math.round((LOGICAL_WIDTH - x) / 2);
  }
}
