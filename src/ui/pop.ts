// Comic entrances and exits (author 12/12: the brawl faces and the bubbles looked like cut-out photos
// pasted on and off): things grow in with a small bounce and shrink away while they fade.

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Scale while coming in: from 0 to 1 over `seconds`, overshooting a little before settling (ease-out
 * back; `overshoot` 0 = no bounce).
 */
export function popIn(t: number, seconds: number, overshoot = 1.6): number {
  if (seconds <= 0 || t >= seconds) return 1;
  const q = clamp01(t / seconds) - 1;
  return Math.max(0, 1 + (overshoot + 1) * q * q * q + overshoot * q * q);
}

/** Scale and alpha while going away: `left` seconds still to show, over the last `seconds`. */
export function popOut(left: number, seconds: number): { scale: number; alpha: number } {
  if (seconds <= 0 || left >= seconds) return { scale: 1, alpha: 1 };
  const q = clamp01(left / seconds);
  return { scale: 0.6 + 0.4 * q, alpha: q };
}
