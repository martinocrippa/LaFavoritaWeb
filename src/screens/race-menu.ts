// The menus inside a race (author 12/12): the pause (resume, restart, quit) and the end of a race
// (go on, race again, another track, another vehicle). Design's wooden boards of the other menus over
// the darkened race; up/down move, confirm chooses, back resumes (pause) or goes on (end).

import { Container, Graphics } from 'pixi.js';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH, stageExtra } from '../render/layout.ts';
import { content } from '../core/content.ts';
import type { NavPress } from '../input/menu-nav.ts';
import { ArtSet, MENU_ITEM_ART, MenuList } from './kit.ts';
import type { RaceMenuItem } from './race-exit.ts';

export { pauseItems, endItems, type RaceExit, type RaceMenuItem } from './race-exit.ts';


const BOARD_W = 300;
const STEP = 86;
const BOARD_W_MANY = 240;
const STEP_MANY = 66;

/** The boards' art, loaded with the race. */
export async function loadRaceMenuArt(art: ArtSet): Promise<void> {
  await art.load(MENU_ITEM_ART.map((id) => [id, BOARD_W] as [string, number]));
}

export class RaceMenu {
  readonly root = new Container();
  private readonly list: MenuList;
  private readonly items: RaceMenuItem[];
  private readonly onBack: RaceMenuItem;
  /** The press that opened the menu is in this frame's presses too: it must not choose at once. */
  private fresh = true;

  /**
   * `top`: where the first board goes (under the pause title; negative: the column centred on screen); `cx`: the column's centre (default the
   * screen's); `dim`: false when something behind already darkens the race (the results board).
   */
  constructor(art: ArtSet, items: RaceMenuItem[], onBack: RaceMenuItem, top: number, cx = LOGICAL_WIDTH / 2, dim = true) {
    this.items = items;
    this.onBack = onBack;
    const words = content.texts.raceMenu;
    if (dim) this.root.addChild(new Graphics().rect(-stageExtra(), 0, LOGICAL_WIDTH + 2 * stageExtra(), LOGICAL_HEIGHT).fill({ color: '#222222', alpha: 0.45 }));
    // Five boards (the pause of a single race) are a little smaller, to stay under the title.
    const many = items.length > 4;
    const bw = many ? BOARD_W_MANY : BOARD_W;
    const step = many ? STEP_MANY : STEP;
    const h = art.heightOf('lf_ui_menu_item_default', bw);
    const span = (items.length - 1) * step + h;
    const y = top < 0 ? (LOGICAL_HEIGHT - span) / 2 : Math.min(top, LOGICAL_HEIGHT - 12 - span);
    this.list = new MenuList(art, items.map((i) => ({ text: words[i], enabled: true })), cx - bw / 2, y, bw, step, 1, 0, 0.06);
    this.root.addChild(this.list.root);
  }

  /** The item chosen this frame, or null. */
  update(dt: number, presses: NavPress[]): RaceMenuItem | null {
    this.list.update(dt);
    if (this.fresh) {
      this.fresh = false;
      return null;
    }
    for (const p of presses) {
      if (p.nav === 'up') this.list.move(-1);
      else if (p.nav === 'down') this.list.move(1);
      else if (p.nav === 'confirm') return this.items[this.list.focus] ?? null;
      else if (p.nav === 'back') return this.onBack;
    }
    return null;
  }
}
