// How a race screen ends (author 12/12): the choices of the pause and end-of-race menus. Pure, for the
// tests; the boards are drawn by race-menu.ts.

/** The podium or the next race, the same race again, the track or the garage screen, the main menu. */
export type RaceExit = 'next' | 'retry' | 'track' | 'vehicle' | 'quit';
export type RaceMenuItem = 'resume' | RaceExit;

/** The pause (author 14/12): go on, or start again, change track or vehicle, back to the menu; in a
 *  championship the track and the vehicle are the championship's. */
export function pauseItems(championship: boolean): RaceMenuItem[] {
  return championship ? ['resume', 'retry', 'quit'] : ['resume', 'retry', 'track', 'vehicle', 'quit'];
}

/** In a championship the race only goes on (the next race is the championship's). */
export function endItems(championship: boolean): RaceMenuItem[] {
  return championship ? ['next', 'quit'] : ['next', 'retry', 'track', 'vehicle', 'quit'];
}
