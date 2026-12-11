// Split-screen layout for 1–4 human players, in logical pixels (960×540).
// Follows the Design proposal in canvas/Production.dc.html: 2 players split horizontally (as in
// Top Gear), 3 players on a 2×2 grid whose fourth cell holds the shared minimap, 4 players on 2×2.

export const LOGICAL_WIDTH = 960;
export const LOGICAL_HEIGHT = 540;
/**
 * Race world drawn at 1/1.5 of the logical resolution and enlarged ×1.5 without smoothing: a 3 px block
 * on the 1920×1080 output, the same for backgrounds, props, vehicles and characters (INT-011, Design
 * proposal after the author's review). HUD and text stay at full resolution.
 */
export const WORLD_PIXEL = 1.5;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SplitLayout {
  views: Rect[];
  /** Free cell for the shared minimap (3 players only). */
  minimapCell: Rect | null;
}

export function splitLayout(players: number, width = LOGICAL_WIDTH, height = LOGICAL_HEIGHT): SplitLayout {
  const w2 = width / 2;
  const h2 = height / 2;
  switch (players) {
    case 1:
      return { views: [{ x: 0, y: 0, width, height }], minimapCell: null };
    case 2:
      return { views: [{ x: 0, y: 0, width, height: h2 }, { x: 0, y: h2, width, height: h2 }], minimapCell: null };
    case 3:
      return {
        views: [{ x: 0, y: 0, width: w2, height: h2 }, { x: w2, y: 0, width: w2, height: h2 }, { x: 0, y: h2, width: w2, height: h2 }],
        minimapCell: { x: w2, y: h2, width: w2, height: h2 },
      };
    case 4:
      return {
        views: [
          { x: 0, y: 0, width: w2, height: h2 },
          { x: w2, y: 0, width: w2, height: h2 },
          { x: 0, y: h2, width: w2, height: h2 },
          { x: w2, y: h2, width: w2, height: h2 },
        ],
        minimapCell: null,
      };
    default:
      throw new Error(`splitLayout: players must be 1–4, got ${players}`);
  }
}

/** World render-target size for a view (whole pixels). */
export function worldSize(view: Rect): { width: number; height: number } {
  return { width: Math.round(view.width / WORLD_PIXEL), height: Math.round(view.height / WORLD_PIXEL) };
}

/** Uniform scale and offset that fit the logical screen in a window, keeping 16:9 (letterbox). */
export function fitScreen(windowWidth: number, windowHeight: number): { scale: number; x: number; y: number } {
  const scale = Math.min(windowWidth / LOGICAL_WIDTH, windowHeight / LOGICAL_HEIGHT);
  return { scale, x: Math.round((windowWidth - LOGICAL_WIDTH * scale) / 2), y: Math.round((windowHeight - LOGICAL_HEIGHT * scale) / 2) };
}
