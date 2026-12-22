// Every gamepad seen through the standard layout (pure module). The rest of the game (menus, race,
// garage, options) reads buttons by their standard index: 0 A, 1 B, 2 X, 3 Y, 4 L1, 5 R1, 6 L2, 7 R2,
// 8 SELECT, 9 START, 12-15 d-pad. Pads the browser already maps ("standard") pass through; the others
// (the cheap NES/SNES USB pads of the Raspberry Pi: SELECT 8 and START 9 like RetroPie's, A on 1 and
// B on 2) are translated here, once, so A always confirms and B always goes back (play-test 21/12).

/** Raw gamepad as the Gamepad API gives it (only what is read). */
export interface RawPad {
  id: string;
  index: number;
  mapping: string;
  buttons: readonly { pressed: boolean; value: number }[];
  axes: readonly number[];
}

/** A pad in the standard layout. */
export interface Pad {
  index: number;
  buttons: boolean[];
  axes: readonly number[];
}

/** Raw button index for each standard button 0-9 (A, B, X, Y, L1, R1, L2, R2, SELECT, START). */
type Layout = readonly number[];

// NES/SNES USB pads (DragonRise and clones): X 0, A 1, B 2, Y 3, L 4, R 5, L2 6, R2 7, SELECT 8, START 9.
const NES_USB: Layout = [1, 2, 0, 3, 4, 5, 6, 7, 8, 9];

/** Known non-standard pads by "vendor:product" (as Chromium writes them in the id). */
const LAYOUTS: Record<string, Layout> = {
  '0079:0011': NES_USB,
  '081f:e401': NES_USB,
  '0583:2060': NES_USB,
};

/** "vendor:product" from a gamepad id: Chromium writes "… (Vendor: 0079 Product: 0011)", Firefox "0079-0011-…". */
export function vendorProduct(id: string): string {
  const c = /Vendor:\s*([0-9a-f]{4})\s*Product:\s*([0-9a-f]{4})/i.exec(id);
  if (c) return `${c[1]}:${c[2]}`.toLowerCase();
  const f = /^([0-9a-f]{4})-([0-9a-f]{4})-/i.exec(id);
  return f ? `${f[1]}:${f[2]}`.toLowerCase() : '';
}

/** The layout of a non-standard pad: a known one, else the NES USB pad's (the common case). */
export function layoutOf(id: string): Layout {
  return LAYOUTS[vendorProduct(id)] ?? NES_USB;
}

const on = (b: { pressed: boolean; value: number } | undefined): boolean => !!b && (b.pressed || b.value > 0.5);

export function normalizePad(gp: RawPad): Pad {
  if (gp.mapping === 'standard') return { index: gp.index, buttons: gp.buttons.map(on), axes: gp.axes };
  const lay = layoutOf(gp.id);
  const buttons: boolean[] = [];
  for (let i = 0; i < 10; i++) buttons[i] = on(gp.buttons[lay[i]!]);
  buttons[10] = buttons[11] = buttons[16] = false;
  // The cross of these pads is the first two axes (-1 / +1): also as d-pad buttons, like a standard pad.
  const ax = gp.axes[0] ?? 0;
  const ay = gp.axes[1] ?? 0;
  buttons[12] = ay < -0.5;
  buttons[13] = ay > 0.5;
  buttons[14] = ax < -0.5;
  buttons[15] = ax > 0.5;
  return { index: gp.index, buttons, axes: gp.axes };
}

const logged = new Set<string>();

/** Connected pads in the standard layout (browser only). Each new pad is written once to the console. */
export function readPads(): Pad[] {
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return [];
  const out: Pad[] = [];
  for (const gp of Array.from(navigator.getGamepads())) {
    if (!gp) continue;
    if (!logged.has(gp.id)) {
      logged.add(gp.id);
      console.info(`[pad] ${gp.index}: "${gp.id}" mapping=${gp.mapping || 'none'}${gp.mapping === 'standard' ? '' : ` layout=${layoutOf(gp.id).join(',')}`}`);
    }
    out.push(normalizePad(gp));
  }
  return out;
}
