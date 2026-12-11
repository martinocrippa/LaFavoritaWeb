// Minimap outline generated from the track data (INT-012): headings integrated from the segment
// curves, normalised to one full turn for circuits, the closing gap spread along the lap, then fitted
// in a unit square. Pure and testable.

import type { Track } from '../engine/track.ts';

export interface Outline {
  /** One point per segment, in [0, 1]², centred; aspect preserved unless thinner than MIN_ASPECT. */
  points: { x: number; y: number }[];
}

/** The narrow side of the outline is at least this share of the long one. */
const MIN_ASPECT = 0.5;

export function trackOutline(track: Track, linear = false): Outline {
  const segs = track.segments;
  const n = segs.length;
  const total = segs.reduce((s, g) => s + g.curve, 0);
  // A circuit turns once in total: scale the curves so that the heading sums to ±2π.
  const k = !linear && Math.abs(total) > 1e-6 ? (Math.PI * 2) / total : 0.004;
  let heading = 0;
  let x = 0;
  let y = 0;
  const raw: { x: number; y: number }[] = [];
  for (const g of segs) {
    raw.push({ x, y });
    heading += g.curve * Math.abs(k) * Math.sign(k || 1);
    x += Math.sin(heading);
    y -= Math.cos(heading);
  }
  if (!linear) {
    // Spread the closing error so the loop meets itself.
    const ex = x;
    const ey = y;
    raw.forEach((p, i) => { p.x -= (ex * i) / n; p.y -= (ey * i) / n; });
  }
  const xs = raw.map((p) => p.x);
  const ys = raw.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  // A long thin loop (the Crete, T02) became a single line: the narrow side is stretched to at least
  // MIN_ASPECT of the long one (author's playtest 11/12, D258). The shape stays recognisable.
  const w = Math.max(...xs) - minX || 1;
  const h = Math.max(...ys) - minY || 1;
  const span = Math.max(w, h);
  const sw = Math.max(w, span * MIN_ASPECT);
  const sh = Math.max(h, span * MIN_ASPECT);
  const offX = (1 - sw / span) / 2;
  const offY = (1 - sh / span) / 2;
  return { points: raw.map((p) => ({ x: offX + ((p.x - minX) / w) * (sw / span), y: offY + ((p.y - minY) / h) * (sh / span) })) };
}

/** Point of the outline at a lap distance (world units, any lap). */
export function outlineAt(track: Track, o: Outline, distance: number): { x: number; y: number } {
  const L = track.def.segmentLength;
  const n = o.points.length;
  const z = ((distance % track.length) + track.length) % track.length;
  const i = Math.floor(z / L) % n;
  const f = z / L - Math.floor(z / L);
  const a = o.points[i]!;
  const b = o.points[(i + 1) % n]!;
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
}
