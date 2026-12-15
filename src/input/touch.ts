// Touch controls (master spec §6.2: smartphone and tablet, one player, landscape). Buttons drawn by
// the page over the game, shown from the first touch on: arrows, OK and back in the menus; steering,
// throttle (hidden in Newbie, where it is automatic), brake, the two weapon buttons and pause in a
// race. A thumb can slide from one button to the next (left to right while steering). Design's
// drawings (lf_ui_touch_<name> and _pressed, INT-054) where they exist, else a provisional circle.

import type { PlayerInput } from './bindings.ts';
import type { NavState } from './menu-nav.ts';

export type TouchMode = 'menu' | 'race' | 'raceAuto';

/** Side of the area a finger can hit, in vmin, whatever the drawing's size (INT-114(1)). */
const TOUCH_AREA = 12;
/**
 * Steering in a race: the whole lower left of the screen steers, split halfway between the two arrows
 * (author's phone test 15/12: a thumb held on a small arrow slid off it and the tractor stopped turning).
 * Height in vmin from the bottom; the drawn arrows stay where and as big as Design drew them.
 */
const STEER_ZONE_HEIGHT = 45;
/** No system gesture on the buttons: no loupe or callout on a long press, no double-tap zoom, no selection. */
const NO_GESTURE = 'touch-action:none;-webkit-touch-callout:none;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent';

interface ButtonSpec {
  key: string;
  text: string;
  /** Position in % of the screen from the left/right and bottom/top edges, and size in vmin. */
  side: 'left' | 'right';
  x: number;
  bottom?: number;
  top?: number;
  size: number;
  /** Design's drawing (lf_ui_touch_<art>, with _pressed). */
  art?: string;
}

const MENU: ButtonSpec[] = [
  { key: 'left', text: '◀', side: 'left', x: 2, bottom: 5, size: 8.5, art: 'menu_left' },
  { key: 'right', text: '▶', side: 'left', x: 15, bottom: 5, size: 8.5, art: 'menu_right' },
  { key: 'up', text: '▲', side: 'left', x: 8.5, bottom: 18, size: 8.5, art: 'menu_up' },
  { key: 'down', text: '▼', side: 'left', x: 8.5, bottom: 1.5, size: 8, art: 'menu_down' },
  { key: 'confirm', text: 'OK', side: 'right', x: 3, bottom: 5, size: 9, art: 'menu_ok' },
  { key: 'back', text: '↩', side: 'right', x: 14, bottom: 3, size: 7, art: 'menu_back' },
];

/** Race layout proposed by Design (D311, INT-054); in Newbie the brake takes the throttle's place. */
function raceButtons(t: Record<string, string>, auto: boolean): ButtonSpec[] {
  return [
    { key: 'left', text: '◀', side: 'left', x: 1.5, bottom: 3, size: 9, art: 'left' },
    { key: 'right', text: '▶', side: 'left', x: 10, bottom: 3, size: 9, art: 'right' },
    ...(auto ? [] : [{ key: 'accelerate', text: t.accelerate ?? 'GAS', side: 'right' as const, x: 1.5, bottom: 3, size: 9, art: 'gas' }]),
    { key: 'brake', text: t.brake ?? 'FRENO', side: 'right', x: auto ? 1.5 : 10, bottom: 3, size: 8.5, art: 'brake' },
    { key: 'fireFront', text: t.fire ?? '▲', side: 'right', x: 2, bottom: 15, size: 7.5, art: 'fire' },
    { key: 'fireBack', text: t.back ?? '▼', side: 'right', x: 9.5, bottom: 13.5, size: 7, art: 'fire_back' },
    { key: 'pause', text: 'II', side: 'left', x: 56, top: 1.5, size: 5, art: 'pause' },
  ];
}

/** Opacity of Design's drawn buttons over the game (D311). */
const ART_ALPHA = 0.8;

export class TouchPad {
  readonly enabled: boolean;
  private on = false;
  private mode: TouchMode | null = null;
  private readonly root: HTMLDivElement | null = null;
  /** Pointer id → button key under it. */
  private readonly pointers = new Map<number, string>();
  /** Buttons touched since the last menu read: a tap shorter than a frame still counts. */
  private readonly taps = new Set<string>();
  private readonly labels: Record<string, string>;
  private readonly artUrl: (id: string) => string | null;
  /** Drawn buttons: element, normal and pressed image. */
  private readonly drawn: { el: HTMLElement; key: string; up: string; down: string }[] = [];

  constructor(labels: Record<string, string>, artUrl: (id: string) => string | null = () => null) {
    this.labels = labels;
    this.artUrl = artUrl;
    this.enabled = typeof document !== 'undefined';
    if (!this.enabled) return;
    const root = document.createElement('div');
    root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:5;user-select:none;-webkit-user-select:none;touch-action:none;display:none';
    document.body.appendChild(root);
    this.root = root;
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' && !this.on) {
        this.on = true;
        root.style.display = 'block';
      }
    }, { capture: true });
    root.addEventListener('pointerdown', (e) => this.track(e), { passive: false });
    root.addEventListener('pointermove', (e) => this.pointers.has(e.pointerId) && this.track(e), { passive: false });
    const lift = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      this.paint();
    };
    root.addEventListener('pointerup', lift);
    root.addEventListener('pointercancel', lift);
    // A held button is a long press for the phone: Safari would open the loupe or select, Android the
    // long-press menu, and either takes the finger away (pointercancel). Pointer events still arrive.
    const hold = (e: Event) => {
      if ((e.target as Element | null)?.closest?.('[data-k]')) e.preventDefault();
    };
    for (const type of ['touchstart', 'touchmove', 'touchend', 'contextmenu', 'selectstart']) root.addEventListener(type, hold, { passive: false });
    window.addEventListener('blur', () => this.pointers.clear());
  }

  private track(e: PointerEvent): void {
    e.preventDefault();
    // Without this the first button would keep the finger even after it slides onto the next one.
    const target = e.target as Element;
    if (target.hasPointerCapture?.(e.pointerId)) target.releasePointerCapture(e.pointerId);
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-k]');
    if (el && this.root?.contains(el)) {
      if (e.type === 'pointerdown' || this.pointers.get(e.pointerId) !== el.dataset.k) this.taps.add(el.dataset.k!);
      this.pointers.set(e.pointerId, el.dataset.k!);
    }
    else this.pointers.set(e.pointerId, '');
    this.paint();
  }

  /** Pressed drawing on the buttons under a finger, normal on the others. */
  private paint(): void {
    for (const d of this.drawn) {
      const url = this.held(d.key) ? d.down : d.up;
      if (d.el.dataset.url !== url) {
        d.el.dataset.url = url;
        d.el.style.backgroundImage = `url("${url}")`;
      }
    }
  }

  /** Lays out the buttons for the menus or a race (no change if already so). */
  setMode(mode: TouchMode): void {
    if (!this.root || mode === this.mode) return;
    this.mode = mode;
    this.pointers.clear();
    this.root.replaceChildren();
    this.drawn.length = 0;
    const specs = mode === 'menu' ? MENU : raceButtons(this.labels, mode === 'raceAuto');
    if (mode !== 'menu') {
      // The steering zones, under the drawn arrows (same keys): from the left edge to halfway between the
      // arrows' centres, and as wide again to the right of it.
      const l = specs.find((b) => b.key === 'left');
      const r = specs.find((b) => b.key === 'right');
      if (l && r) {
        const mid = `calc(${(l.x + r.x) / 2}% + ${(l.size + r.size) / 4}vmin)`;
        for (const [key, left] of [['left', '0px'], ['right', mid]] as const) {
          const zone = document.createElement('div');
          zone.dataset.k = key;
          zone.style.cssText = `position:absolute;left:${left};bottom:0;width:${mid};height:${STEER_ZONE_HEIGHT}vmin;pointer-events:auto;${NO_GESTURE}`;
          this.root.appendChild(zone);
        }
      }
    }
    for (const b of specs) {
      const el = document.createElement('div');
      el.dataset.k = b.key;
      el.textContent = b.text;
      const pos = `${b.side}:${b.x}%;${b.bottom !== undefined ? `bottom:${b.bottom}%` : `top:${b.top}%`}`;
      const up = b.art ? this.artUrl(`lf_ui_touch_${b.art}`) : null;
      if (up) {
        const down = this.artUrl(`lf_ui_touch_${b.art}_pressed`) ?? up;
        // The pressed drawing is fetched now, so the first touch does not flash an empty button.
        new Image().src = down;
        el.textContent = '';
        // The drawing at its size, the finger's area still TOUCH_AREA wide around it (INT-114(1)).
        const pad = Math.max(0, (TOUCH_AREA - b.size) / 2);
        const at = `${b.side}:calc(${b.x}% - ${pad}vmin);${b.bottom !== undefined ? `bottom:calc(${b.bottom}% - ${pad}vmin)` : `top:calc(${b.top}% - ${pad}vmin)`}`;
        el.style.cssText = `position:absolute;${at};width:${b.size + 2 * pad}vmin;height:${b.size + 2 * pad}vmin;pointer-events:auto;
          background:center/${b.size}vmin ${b.size}vmin no-repeat;opacity:${ART_ALPHA};${NO_GESTURE}`;
        this.drawn.push({ el, key: b.key, up, down });
        this.root.appendChild(el);
        continue;
      }
      el.style.cssText = `position:absolute;${pos};width:${b.size}vmin;height:${b.size}vmin;border-radius:50%;pointer-events:auto;
        display:grid;place-items:center;background:rgba(34,34,34,.38);border:.6vmin solid rgba(244,238,226,.75);color:#F4EEE2;
        font:italic 700 ${Math.max(2.2, b.size / 4.2)}vmin 'Barlow Condensed',sans-serif;text-align:center;line-height:1;${NO_GESTURE}`;
      this.root.appendChild(el);
    }
    this.paint();
  }

  private held(k: string): boolean {
    for (const v of this.pointers.values()) if (v === k) return true;
    return false;
  }

  /** True once the player has touched the screen: the touch source exists only then. */
  get active(): boolean {
    return this.on;
  }

  nav(): NavState {
    const h = (k: string) => this.mode === 'menu' && (this.held(k) || this.taps.has(k));
    const out = { up: h('up'), down: h('down'), left: h('left'), right: h('right'), confirm: h('confirm'), back: h('back') };
    this.taps.clear();
    return out;
  }

  player(): PlayerInput {
    const h = (k: string) => this.mode !== 'menu' && this.held(k);
    return {
      steer: (h('right') ? 1 : 0) - (h('left') ? 1 : 0),
      accelerate: this.mode === 'raceAuto' ? !h('brake') : h('accelerate'),
      brake: h('brake'),
      fireFront: h('fireFront'),
      fireBack: h('fireBack'),
      pause: h('pause'),
    };
  }
}
