// Remapping of the controls (master spec §6.2, COD-005/COD-016): the two keyboard layouts and the
// layout shared by every gamepad. Pick a layout, pick an action, press the new key or button. A key
// another action had swaps with it, so no action is ever left without a key; a key of the other
// keyboard player is refused (two players on one key would fight over it). Saved at once.

import { Container } from 'pixi.js';
import { content } from '../core/content.ts';
import { ACTIONS, assign, buttonName, defaultControls, keyName, keyboardConflicts, type Action, type Controls } from '../input/bindings.ts';
import type { NavPress } from '../input/menu-nav.ts';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH } from '../render/layout.ts';
import { ArtSet, MENU_ITEM_ART, MenuList, label, type MenuEntry, type Screen } from './kit.ts';

const W = LOGICAL_WIDTH;
const H = LOGICAL_HEIGHT;
const LAYOUTS = ['kb1', 'kb2', 'pad'] as const;
type Layout = (typeof LAYOUTS)[number];
/** Seconds to press the new key before the wait gives up. */
const WAIT_SECONDS = 5;

export class ControlsScreen implements Screen {
  readonly root = new Container();
  private readonly list: MenuList;
  private readonly controls: Controls;
  private readonly onChange: () => void;
  private readonly onBack: () => void;
  private readonly note;
  private layout: Layout = 'kb1';
  /** The action waiting for its new key, and for how long still. */
  private waiting: Action | null = null;
  private waitT = 0;
  /** Presses are ignored for a moment after a capture: the new key must not also move the menu. */
  private quiet = 0;
  private noteT = 0;
  private padHeld = new Set<string>();
  private readonly onKey: (e: KeyboardEvent) => void;

  static async create(art: ArtSet, controls: Controls, onChange: () => void, onBack: () => void): Promise<ControlsScreen> {
    await art.load([['lf_trk_menu_bg', W, 1], ...MENU_ITEM_ART.map((id) => [id, 300] as [string, number])]);
    return new ControlsScreen(art, controls, onChange, onBack);
  }

  private constructor(art: ArtSet, controls: Controls, onChange: () => void, onBack: () => void) {
    this.controls = controls;
    this.onChange = onChange;
    this.onBack = onBack;
    this.root.addChild(art.backdrop('lf_trk_menu_bg', 0, 0, W, H));
    const entries: MenuEntry[] = [{ text: '', enabled: true }, ...ACTIONS.map(() => ({ text: '', enabled: true })), { text: '', enabled: true }];
    const w = 300;
    const gap = 40;
    const step = art.heightOf('lf_ui_menu_item_default', w) + 6;
    this.list = new MenuList(art, entries, (W - 2 * w - gap) / 2, 40, w, step, 2, gap, 0);
    this.root.addChild(this.list.root);
    this.note = label('', W / 2, H - 34, { size: 26, fill: '#FFB21C', stroke: '#222222', strokeWidth: 8, maxWidth: W - 80 });
    this.root.addChild(this.note);
    this.relabel();
    this.onKey = (e) => {
      if (!this.waiting || this.layout === 'pad') return;
      e.preventDefault();
      this.capture(e.code);
    };
    window.addEventListener('keydown', this.onKey);
  }

  private get t(): Record<string, string> {
    return content.texts.controls;
  }

  private relabel(): void {
    const c = this.controls[this.layout];
    const keysOf = (a: Action) => (c.kind === 'keyboard' ? c.keys[a].map(keyName) : c.buttons[a].map(buttonName)).join(' ');
    this.list.setEntries((e, i) => {
      if (i === 0) e.text = `< ${this.t[this.layout]} >`;
      else if (i <= ACTIONS.length) {
        const a = ACTIONS[i - 1]!;
        e.text = `${this.t[a]}: ${this.waiting === a ? '…' : keysOf(a)}`;
        e.selected = this.waiting === a;
      } else e.text = this.t.reset ?? '';
    });
  }

  private say(text: string, seconds = 2): void {
    this.note.text = text;
    this.noteT = seconds;
  }

  private capture(code: string | number): void {
    const a = this.waiting;
    if (!a) return;
    if (this.layout !== 'pad') {
      const other = this.controls[this.layout === 'kb1' ? 'kb2' : 'kb1'];
      if (Object.values(other.keys).some((k) => k.includes(String(code)))) {
        this.say(`${keyName(String(code))}: ${this.t.taken}`);
        return;
      }
      this.controls[this.layout] = assign(this.controls[this.layout], a, String(code));
    } else this.controls.pad = assign(this.controls.pad, a, Number(code));
    this.waiting = null;
    this.quiet = 0.3;
    this.say('', 0);
    this.relabel();
    this.onChange();
  }

  /** Buttons of any pad that went down since the last frame (the one that started the wait does not count). */
  private padPresses(): number[] {
    const out: number[] = [];
    const now = new Set<string>();
    for (const gp of navigator.getGamepads?.() ?? []) {
      if (!gp) continue;
      gp.buttons.forEach((b, i) => {
        if (!(b.pressed || b.value > 0.5)) return;
        const id = `${gp.index}/${i}`;
        now.add(id);
        if (!this.padHeld.has(id)) out.push(i);
      });
    }
    this.padHeld = now;
    return out;
  }

  update(dt: number, presses: NavPress[]): void {
    this.list.update(dt);
    if (this.noteT > 0 && (this.noteT -= dt) <= 0) this.note.text = '';
    const pad = this.padPresses();
    if (this.waiting) {
      if (this.layout === 'pad' && pad.length) this.capture(pad[0]!);
      else if ((this.waitT -= dt) <= 0) {
        this.waiting = null;
        this.say('', 0);
        this.relabel();
      }
      return;
    }
    if (this.quiet > 0) {
      this.quiet -= dt;
      return;
    }
    for (const p of presses) {
      const i = this.list.focus;
      if (p.nav === 'up') this.list.move(-1);
      else if (p.nav === 'down') this.list.move(1);
      else if (i === 0 && (p.nav === 'left' || p.nav === 'right' || p.nav === 'confirm')) {
        const k = LAYOUTS.indexOf(this.layout) + (p.nav === 'left' ? -1 : 1);
        this.layout = LAYOUTS[(k + LAYOUTS.length) % LAYOUTS.length]!;
        this.relabel();
      } else if (p.nav === 'confirm' && i <= ACTIONS.length) {
        this.waiting = ACTIONS[i - 1]!;
        this.waitT = WAIT_SECONDS;
        this.say(this.layout === 'pad' ? this.t.pressButton! : this.t.pressKey!, WAIT_SECONDS);
        this.relabel();
        return;
      } else if (p.nav === 'confirm') {
        const d = defaultControls();
        this.controls[this.layout] = d[this.layout] as never;
        // Back to the defaults on one keyboard could clash with the other one: then both go back.
        if (this.layout !== 'pad' && keyboardConflicts(this.controls.kb1, this.controls.kb2).length) {
          this.controls.kb1 = d.kb1;
          this.controls.kb2 = d.kb2;
        }
        this.relabel();
        this.onChange();
      } else if (p.nav === 'back') {
        this.onBack();
        return;
      }
    }
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKey);
    this.root.destroy({ children: true });
  }
}
