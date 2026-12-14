// Art baked at build time (COD-014): the textures and rig layers the game would rasterise from Design's
// SVGs, drawn once on the PC by tools/bake.ts and shipped as PNG files. On the Raspberry Pi rasterising
// took about a minute before the menu and several seconds per driver in the garage (author 14/12);
// a PNG only has to be decoded. Whatever is not in the index is still rasterised at runtime.

/** Crop of a layer in its page: page index, x, y, width, height in pixels. */
export type Frame = [page: number, x: number, y: number, w: number, h: number];

export type Box = { x0: number; y0: number; x1: number; y1: number } | null;

/** A layer of a rig: its picture and where it sits, top-left in drawing (SVG) units. */
export interface LayerSpec {
  l: number;
  x: number;
  y: number;
}

/** An animated group of a rig: its id (the target of the tracks), box, base opacity, and what it holds in order. */
export interface GroupSpec {
  id: string;
  box: Box;
  op: number;
  items: ItemSpec[];
}

export type ItemSpec = LayerSpec | GroupSpec;

/** How a rig is put together: the same for a rig built live and for a baked one. */
export interface RigSpec {
  /** Drawing size in SVG units. */
  w: number;
  h: number;
  /** SVG units per layer pixel. */
  unit: number;
  shadow: LayerSpec | null;
  body: ItemSpec[];
  box: Box;
}

export interface BakedRig {
  spec: RigSpec;
  pages: string[];
  frames: Frame[];
}

export interface BakedIndex {
  version: 1;
  /** TextureStore.rasterize key → PNG path (relative to the game's base). */
  tex: Record<string, string>;
  /** Rig key → its layers packed in pages. */
  rigs: Record<string, BakedRig>;
}

export const BAKED_INDEX = 'baked/index.json';

export function isGroup(item: ItemSpec): item is GroupSpec {
  return 'items' in item;
}

/** The baked index, or null when there is none (development, or a build without it). */
export async function loadBakedIndex(base: string): Promise<BakedIndex | null> {
  try {
    const res = await fetch(`${base}${BAKED_INDEX}`);
    if (!res.ok) return null;
    const index = (await res.json()) as BakedIndex;
    return index.version === 1 ? index : null;
  } catch {
    return null;
  }
}
