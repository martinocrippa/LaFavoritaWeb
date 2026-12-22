// Shared pieces of the menu screens (M3): Design's art placed as in its review compositions
// (art/tools/build_review.py: `it(id, x, y, w)` = top-left corner and width on the 960×540
// screen, height from the drawing's aspect), functional texts in Barlow Condensed 700 italic
// (D218), and the wooden menu list of art/ui/lf_ui_menu.json.

import type { Hint } from '../ui/hints.ts';
import { Container, Sprite, Text, type Texture } from 'pixi.js';
import menuJson from '../../art/ui/lf_ui_menu.json' with { type: 'json' };
import titlesJson from '../../art/ui/lf_ui_titles.json' with { type: 'json' };
import type { TextureStore } from '../render/textures.ts';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH } from '../render/layout.ts';
import { Rig } from '../render/rig.ts';
import { CLIPS, trackValue } from '../render/anim-tracks.ts';
import { BREEZE_BALE, BREEZE_BALE_W, BREEZE_LEAF_W, BREEZE_LEAVES, Breeze } from './breeze.ts';

/** Backgrounds that move (Design, D313/INT-103): drawing id → its clip in lf_anim.json. */
const BACKDROP_CLIP: Record<string, string> = { lf_trk_menu_bg: 'menu_bg', lf_trk_main_bg: 'menu_bg', lf_trk_garage_bg: 'garage_bg' };
/** Backgrounds with the wind over them (author 11/12; garage too, INT-114(4)): leaves, hay and a rolling bale. */
// Not the garage: inside a closed barn leaves and a rolling bale crossing the room made no sense (Design and
// author 14/12); there the wind is only what passes outside the door, in Design's drawing.
const BREEZY = new Set(['lf_trk_menu_bg', 'lf_trk_main_bg']);
import { FONT_TITLE, FONT_UI } from '../ui/fonts.ts';
import { content } from '../core/content.ts';
import type { NavPress } from '../input/menu-nav.ts';

/** Small art is rasterised at twice the logical size (sharp on a 1920×1080 output); backgrounds at 1×. */
export const UI_RES = 2;

export interface Screen {
  readonly root: Container;
  update(dt: number, presses: NavPress[]): void;
  destroy(): void;
  /** The button row it wants at the bottom (D347): absent = "A choose · B back", null = none. */
  hints?(): Hint[] | null;
}

/** Loads the art a screen needs before it shows: id → texture at width w (and height h if given). */
export class ArtSet {
  private readonly tex = new Map<string, Texture>();
  private readonly store: TextureStore;
  /** Animated backgrounds, built once and shared by the screens that show them (D313). */
  private readonly rigs = new Map<string, Rig>();
  private readonly building = new Map<string, Promise<void>>();
  /** The wind over each outdoor background, shared like the background. */
  private readonly breezes = new Map<string, Breeze>();

  constructor(store: TextureStore) {
    this.store = store;
  }

  /** The texture store behind the set (rigs read the SVG text from it). */
  get textures(): TextureStore {
    return this.store;
  }

  /**
   * A full-screen background (drawn 960 wide) that Design made wider than 16:9 (INT-123: the centre is the
   * 16:9 picture, the sides show on wider windows): its width and left edge at the frame's height.
   */
  private wide(id: string, w: number, h?: number): { w: number; x: number } | null {
    const e = this.store.entry(id);
    if (!e || w !== LOGICAL_WIDTH || (h !== undefined && h !== LOGICAL_HEIGHT) || e.width / e.height < (LOGICAL_WIDTH / LOGICAL_HEIGHT) * 1.02) return null;
    const ww = (LOGICAL_HEIGHT * e.width) / e.height;
    return { w: ww, x: (LOGICAL_WIDTH - ww) / 2 };
  }

  /** Design's menu backgrounds are wider than 16:9 (INT-123): the menus fill a wide window too. */
  get wideBackdrops(): boolean {
    return !!this.wide('lf_trk_menu_bg', LOGICAL_WIDTH);
  }

  /** Width of `id` drawn `h` high. */
  widthOf(id: string, h: number): number {
    const e = this.store.entry(id);
    return e ? (h * e.width) / e.height : h;
  }

  /** Height of `id` drawn `w` wide. */
  heightOf(id: string, w: number): number {
    const e = this.store.entry(id);
    return e ? (w * e.height) / e.width : w;
  }

  async load(list: [id: string, w: number, res?: number][]): Promise<this> {
    await Promise.all(
      list.map(async ([id, w0, res = UI_RES]) => {
        const w = this.wide(id, w0)?.w ?? w0;
        const clip = CLIPS[BACKDROP_CLIP[id] ?? ''];
        if (clip) {
          let b = this.building.get(id);
          if (!b) {
            b = Rig.build(this.store, id, w, clip.tracks, Math.max(1, res)).then((r) => void this.rigs.set(id, r));
            this.building.set(id, b);
          }
          await b;
        }
        const h = this.heightOf(id, w);
        this.tex.set(id, await this.store.rasterize(id, w * res, h * res, { crisp: false, filter: 'linear' }));
        if (BREEZY.has(id) && !this.breezes.has(id)) {
          await this.load([...BREEZE_LEAVES.map((l) => [l, BREEZE_LEAF_W] as [string, number]), [BREEZE_BALE, BREEZE_BALE_W]]);
          if (!this.breezes.has(id)) this.breezes.set(id, new Breeze((t) => this.tex.get(t)));
        }
      }),
    );
    return this;
  }

  /**
   * A background at (x, y), `w` wide (and `h` high if given): Design's moving version when it has a
   * clip (menu, main page, garage and podium, D313), else the still drawing.
   */
  backdrop(id: string, x: number, y: number, w: number, h?: number): Container {
    const wide = x === 0 && y === 0 ? this.wide(id, w, h) : null;
    if (wide) {
      x = wide.x;
      w = wide.w;
      h = LOGICAL_HEIGHT;
    }
    const rig = this.rigs.get(id);
    const back = rig ? rig.root : this.sprite(id, x, y, w, h);
    if (rig) {
      rig.root.scale.set(w / rig.width, (h ?? this.heightOf(id, w)) / rig.height);
      rig.root.position.set(x, y);
    }
    const breeze = this.breezes.get(id);
    if (!breeze) return back;
    const both = new Container();
    both.addChild(back, breeze.root);
    return both;
  }

  /** Where `backdrop(id, 0, 0, w)` puts the background, and its moving version if it has one. */
  placed(id: string, w: number): { x: number; y: number; w: number; h: number; rig: Rig | null } {
    const wide = this.wide(id, w);
    const rig = this.rigs.get(id) ?? null;
    return wide ? { x: wide.x, y: 0, w: wide.w, h: LOGICAL_HEIGHT, rig } : { x: 0, y: 0, w, h: this.heightOf(id, w), rig };
  }

  /** Moves the backgrounds shown on screen. */
  tick(dt: number): void {
    for (const r of this.rigs.values()) if (r.root.parent) r.update(dt);
    for (const b of this.breezes.values()) if (b.root.parent) b.update(dt);
  }

  /** Takes the shared backgrounds out of a screen about to be destroyed (they live on for the next). */
  release(root: Container): void {
    for (const shared of [...[...this.rigs.values()].map((r) => r.root), ...[...this.breezes.values()].map((b) => b.root)]) {
      for (let p = shared.parent; p; p = p.parent) {
        if (p === root) {
          shared.parent?.removeChild(shared);
          break;
        }
      }
    }
  }

  /** A sprite of `id` with its top-left corner at (x, y), `w` wide. */
  sprite(id: string, x: number, y: number, w: number, h?: number): Sprite {
    const s = new Sprite(this.tex.get(id));
    s.width = w;
    s.height = h ?? this.heightOf(id, w);
    s.position.set(x, y);
    return s;
  }
}

export interface LabelStyle {
  size: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  align?: 'left' | 'center' | 'right';
  maxWidth?: number;
}

/** Functional text: Barlow Condensed 700 italic (D218), centred vertically on (x, y). */
export function label(text: string, x: number, y: number, st: LabelStyle): Text {
  const t = new Text({
    text,
    resolution: UI_RES,
    style: {
      fontFamily: FONT_UI,
      fontWeight: '700',
      fontStyle: 'italic',
      fontSize: Math.round(st.size),
      fill: st.fill ?? '#F4EEE2',
      ...(st.stroke ? { stroke: { color: st.stroke, width: st.strokeWidth ?? 6, join: 'round' as const } } : {}),
    },
  });
  t.anchor.set(st.align === 'left' ? 0 : st.align === 'right' ? 1 : 0.5, 0.5);
  t.position.set(x, y);
  if (st.maxWidth && t.width > st.maxWidth) t.scale.set(st.maxWidth / t.width);
  return t;
}

/** Screens with a title (author 11/12), and where it stands (Design's lf_ui_title_menu, D321). */
export type MenuTitleKind = 'players' | 'mode' | 'difficulty' | 'track' | 'standings';
const TITLE = titlesJson.titles.lf_ui_title_menu;

/**
 * Title over a menu in the logo's style (D321, author: "the font of the first Favorita, not the sign"):
 * Leckerli One red with a cream outline over a solid ink shadow, centred where Design puts it. Words
 * from data/texts.json menuTitles (D322: not all capitals).
 */
export class MenuTitle {
  readonly root = new Container();
  private readonly shadow: Text;
  private readonly text: Text;

  constructor(kind: MenuTitleKind) {
    const style = { fontFamily: FONT_TITLE, fontSize: TITLE.size, fill: TITLE.fill, stroke: { color: TITLE.stroke, width: TITLE.strokeWidth, join: 'round' as const } };
    const sh = TITLE.shadow;
    this.shadow = new Text({ text: '', resolution: 2, style: { ...style, fill: sh.color, stroke: { color: sh.color, width: TITLE.strokeWidth, join: 'round' as const } } });
    this.text = new Text({ text: '', resolution: 2, style });
    this.shadow.anchor.set(0.5);
    this.text.anchor.set(0.5);
    this.shadow.position.set(sh.dx, sh.dy);
    this.shadow.alpha = sh.alpha;
    this.root.addChild(this.shadow, this.text);
    this.set(kind);
  }

  set(kind: MenuTitleKind): void {
    const at = TITLE.screen.positions[kind];
    const words = content.texts.menuTitles?.[kind] ?? '';
    this.text.text = words;
    this.shadow.text = words;
    this.root.scale.set(1);
    this.root.position.set(at.cx, at.cy);
    if (this.text.width > at.maxWidth) this.root.scale.set(at.maxWidth / this.text.width);
  }

  /** Any words in the same style, centred at (cx, cy), at most maxWidth wide (the track card, D351). */
  words(text: string, cx: number, cy: number, maxWidth: number): this {
    this.text.text = text;
    this.shadow.text = text;
    this.root.scale.set(1);
    this.root.position.set(cx, cy);
    if (this.text.width > maxWidth) this.root.scale.set(maxWidth / this.text.width);
    return this;
  }
}

export const MENU_ITEM_ART = menuJson.menu_item.assets;
const ITEM = menuJson.menu_item;
const [VB_X, VB_Y, VB_W] = ITEM.viewBox as [number, number, number, number];

export interface MenuEntry {
  text: string;
  enabled: boolean;
  /** Shown with the "selected" board (an option that is on, the championship in progress). */
  selected?: boolean;
  /** Optional art drawn on the label's left (player markers). */
  icon?: string;
}

/**
 * Vertical list of wooden boards. The focused one has the pink edge and arrow, and swings ±4 px
 * in 0.6 s (Design's note: focus readable without colour). Up/down move, skipping disabled
 * entries; the caller handles confirm and back.
 */
export class MenuList {
  readonly root = new Container();
  focus = 0;
  private readonly boards: Container[] = [];
  /** Half the size of a board: the boards sway around their centre. */
  private readonly half: { x: number; y: number };
  private readonly entries: MenuEntry[];
  private readonly art: ArtSet;
  private readonly w: number;
  private t = 0;
  /** Seconds before each board shows (they come in one at a time). */
  private readonly delays: number[];
  /** Size of the words on the boards against Design's (author 11/12: smaller on the track boards). */
  private readonly textScale: number;

  constructor(art: ArtSet, entries: MenuEntry[], x: number, y: number, w: number, step: number, columns = 1, columnGap = 0, stagger = 0, textScale = 1) {
    this.art = art;
    this.textScale = textScale;
    this.entries = entries;
    this.w = w;
    const perColumn = Math.ceil(entries.length / columns);
    this.delays = entries.map((_, i) => i * stagger);
    this.half = { x: w / 2, y: art.heightOf('lf_ui_menu_item_default', w) / 2 };
    entries.forEach((_, i) => {
      const c = new Container();
      c.position.set(x + Math.floor(i / perColumn) * (w + columnGap) + this.half.x, y + (i % perColumn) * step + this.half.y);
      this.boards.push(c);
      this.root.addChild(c);
    });
    this.focus = Math.max(0, entries.findIndex((e) => e.enabled));
    this.redraw();
  }

  get entry(): MenuEntry | undefined {
    return this.entries[this.focus];
  }

  private redraw(): void {
    const k = this.w / VB_W;
    this.boards.forEach((c, i) => {
      for (const ch of c.removeChildren()) ch.destroy();
      const e = this.entries[i] as MenuEntry;
      const state = !e.enabled ? 'disabled' : i === this.focus ? 'focus' : e.selected ? 'selected' : 'default';
      c.addChild(this.art.sprite(`lf_ui_menu_item_${state}`, 0, 0, this.w));
      const cx = (ITEM.label.cx - VB_X) * k;
      const cy = (ITEM.label.cy - VB_Y) * k;
      const room = ITEM.label.maxWidth * k;
      if (e.icon) {
        const s = this.art.sprite(e.icon, 0, 0, 34 * k * 1.6);
        s.position.set(cx - room / 2, cy - s.height / 2);
        c.addChild(s);
      }
      c.addChild(label(e.text, cx, cy, { size: ITEM.label.size * k * this.textScale, fill: e.enabled ? ITEM.label.color : ITEM.label.disabledColor, maxWidth: room }));
    });
  }

  /** Handles up/down; returns true when the focus moved. */
  move(dir: 1 | -1): boolean {
    const n = this.entries.length;
    for (let i = 1; i <= n; i++) {
      const j = (this.focus + dir * i + n * n) % n;
      if (this.entries[j]?.enabled) {
        if (j === this.focus) return false;
        this.focus = j;
        this.redraw();
        return true;
      }
    }
    return false;
  }

  setEntries(update: (e: MenuEntry, i: number) => void): void {
    this.entries.forEach(update);
    if (!this.entries[this.focus]?.enabled) this.move(1);
    this.redraw();
  }

  update(dt: number): void {
    this.t += dt;
    this.boards.forEach((c, i) => {
      const since = this.t - (this.delays[i] ?? 0);
      c.visible = since >= 0;
      c.alpha = Math.min(1, Math.max(0, since / 0.25));
      // Swing of the focused board: ±4 px every 0.6 s. The others tremble a little (author 11/12), with
      // Design's menu_items clip (D319): each a phase of index × 0.17 further on.
      const focused = i === this.focus;
      const swing = focused ? -4 * Math.sin((this.t / 0.6) * Math.PI * 2) : 0;
      c.pivot.set(this.half.x + swing, this.half.y - (focused ? 0 : this.wobble('ty', i)));
      c.rotation = focused ? 0 : (this.wobble('rot', i) * Math.PI) / 180;
    });
  }

  /** Value of the menu_items track for `prop` on board i (D319); 0 without the clip. */
  private wobble(prop: string, i: number): number {
    const tr = CLIPS.menu_items?.tracks.find((t) => t.prop === prop);
    return tr ? trackValue({ ...tr, phase: (tr.phase ?? 0) + i * 0.17 }, this.t) : 0;
  }

  /** True once every board has appeared. */
  get ready(): boolean {
    return this.t >= (this.delays[this.delays.length - 1] ?? 0);
  }
}
