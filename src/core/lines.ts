// Which line a driver says for a race event (INT-125, D337): pure, shared by the HUD and the tests.

import type { LineSituation } from './content.ts';
import type { RaceEvent } from './state.ts';

/** Pickups that are not weapons (no "arma raccolta" line). */
const NOT_WEAPONS = new Set(['repair', 'fuel']);
/** Which line a race event makes the player's driver say, most important first (INT-125). */
export const SAY_ORDER: LineSituation[] = ['flip', 'hit', 'hitGiven', 'overtake', 'pickup'];

/** The situation of a race event for the driver in `slot`, or null. */
export function lineSituation(e: RaceEvent, slot: number): LineSituation | null {
  if (e.slot === slot) {
    if (e.type === 'flip' || e.type === 'boom') return 'flip';
    if (e.type === 'hit') return 'hit';
    if (e.type === 'overtake') return 'overtake';
    if (e.type === 'pickup' && e.item && !NOT_WEAPONS.has(e.item)) return 'pickup';
  } else if (e.other === slot && (e.type === 'hit' || e.type === 'boom' || e.type === 'flip')) return 'hitGiven';
  return null;
}
