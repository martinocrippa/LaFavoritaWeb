// The wind over the outdoor menu backgrounds (author 11/12: "menus that move"): leaves and wisps of
// hay blowing across, and now and then a round bale rolling over the meadow (Design's lf_fx_tumble_2,
// seen from the front, D322). Built once per background and
// shared like the background itself; it lives in the 960×540 screen.

import { Container, Sprite, type Texture } from 'pixi.js';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH } from '../render/layout.ts';

const W = LOGICAL_WIDTH;
const H = LOGICAL_HEIGHT;

export const BREEZE_LEAVES = ['lf_fx_leaf_1', 'lf_fx_leaf_2', 'lf_fx_leaf_3', 'lf_fx_leaf_4', 'lf_fx_hay_wisp_1', 'lf_fx_hay_wisp_2', 'lf_fx_hay_wisp_3'];
export const BREEZE_BALE = 'lf_fx_tumble_2';
/** Width the leaves are drawn at, and the bale. */
export const BREEZE_LEAF_W = 34;
export const BREEZE_BALE_W = 64;

const LEAVES = 7;
/** A bale crosses every this many seconds (INT-114(4): about 16), rolling along this line (the meadow at
 *  the bottom). */
const BALE_EVERY = 16;
const BALE_SPEED = 120;
const BALE_GROUND = H - 22;

interface Leaf { s: Sprite; speed: number; phase: number; spin: number; y: number }

export class Breeze {
  readonly root = new Container();
  private readonly leaves: Leaf[] = [];
  private readonly bale: Sprite | null;
  private t = 0;

  /** tex: texture by id (the leaves and the bale; missing ones are left out). */
  constructor(tex: (id: string) => Texture | undefined) {
    for (let i = 0; i < LEAVES; i++) {
      const t = tex(BREEZE_LEAVES[i % BREEZE_LEAVES.length]!);
      if (!t) continue;
      const s = new Sprite(t);
      s.anchor.set(0.5);
      const w = BREEZE_LEAF_W * (0.7 + (i % 3) * 0.2);
      s.scale.set(w / t.width);
      const leaf = { s, speed: 90 + ((i * 47) % 90), phase: i * 1.9, spin: (i % 2 ? 1 : -1) * (1.5 + (i % 3)), y: 60 + ((i * 113) % 360) };
      s.position.set(((i * 173) % (W + 160)) - 80, leaf.y);
      this.leaves.push(leaf);
      this.root.addChild(s);
    }
    const b = tex(BREEZE_BALE);
    this.bale = b ? new Sprite(b) : null;
    if (this.bale) {
      this.bale.anchor.set(0.5);
      this.bale.scale.set(BREEZE_BALE_W / b!.width);
      this.bale.visible = false;
      this.root.addChild(this.bale);
    }
  }

  update(dt: number): void {
    this.t += dt;
    for (const l of this.leaves) {
      l.s.x += l.speed * dt;
      if (l.s.x > W + 40) {
        l.s.x = -40;
        l.y = 40 + Math.random() * 380;
      }
      l.s.y = l.y + Math.sin(this.t * 1.8 + l.phase) * 18;
      l.s.rotation += l.spin * dt;
    }
    if (this.bale) {
      // From the left edge to past the right one, turning as it rolls, with a little bounce.
      const since = (this.t % BALE_EVERY) - 2;
      const x = -BREEZE_BALE_W + since * BALE_SPEED;
      this.bale.visible = since >= 0 && x < W + BREEZE_BALE_W;
      const r = this.bale.height / 2;
      this.bale.position.set(x, BALE_GROUND - r - Math.abs(Math.sin(since * 5)) * 3);
      this.bale.rotation = (x + BREEZE_BALE_W) / r;
    }
  }
}
