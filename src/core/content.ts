// Typed game content (data/*.json) and its validation. The JSON files stay the single place
// where balance values live (master spec §17.2); code never hard-codes them.

import charactersJson from '../../data/characters.json' with { type: 'json' };
import tracksJson from '../../data/tracks.json' with { type: 'json' };
import rulesJson from '../../data/rules.json' with { type: 'json' };
import itemsJson from '../../data/items.json' with { type: 'json' };
import textsJson from '../../data/texts.json' with { type: 'json' };

export type Stat = 1 | 2 | 3 | 4 | 5;

/**
 * The situations a driver speaks in (master spec §12, INT-125): waiting and picked in the garage, overtaking,
 * hitting, being hit, flipped or blown up, picking up a weapon, winning and losing (podium).
 */
export const LINE_SITUATIONS = ['garage', 'overtake', 'hitGiven', 'hit', 'flip', 'pickup', 'win', 'lose'] as const;
export type LineSituation = (typeof LINE_SITUATIONS)[number];
/** Longest line, characters: in a race the bubble is read at a glance (INT-125). */
export const LINE_MAX: Record<LineSituation, number> = { garage: 45, overtake: 30, hitGiven: 30, hit: 30, flip: 30, pickup: 30, win: 45, lose: 45 };

/** One of the driver's lines for a situation, at random (`roll` 0..1, default Math.random()). */
export function lineOf(ch: Character, situation: LineSituation, roll = Math.random()): string {
  const list = ch.lines[situation];
  return list[Math.min(list.length - 1, Math.floor(roll * list.length))] ?? '';
}

export interface Character {
  id: string;
  subject: string;
  name: string;
  species: string;
  origin: string;
  vehicle: string;
  /** What the driver says, in the bubble: two lines per situation (docs/01-character-book/BATTUTE.md, D337). */
  lines: Record<LineSituation, string[]>;
  stats: { speed: number; agility: number; robustness: number };
  /** Size of vehicle and driver in a race against the others, 1 = average (D258: each pair its own
   * size). Only the drawing: the collision box stays the common one (D145). */
  scale: number;
  /** Main colour of the vehicle (#RRGGBB), echoed by the HUD speedometer (author 11/12, D260). */
  color: string;
}

export interface TrackInfo {
  id: string;
  kind: 'circuit' | 'linear';
  name: string;
  setting: string;
  music: string;
}

export interface AiParams {
  pace: number;
  aggression: number;
  mistakeRate: number;
  weaponRate: number;
  rubberBand: number;
}

export interface Difficulty {
  id: 'newbie' | 'normal' | 'hard' | 'crazy';
  label: string;
  racers: number;
  autoAccelerate: boolean;
  fuel: boolean;
  ai: AiParams;
  /** Laps of a race and top speed factor at this difficulty: the race grows from about 1:30 to 2:30–3:30 (D265). */
  laps: number;
  speedScale: number;
  /** Expected race time of the AI winner, [min, max] seconds, checked by a test on every built track. */
  raceSeconds: [number, number];
}

export interface Championship {
  id: 'mini' | 'medium' | 'full';
  races: number;
  tracks: 'random' | 'all';
  unlockedBy: string | null;
  lastTrack?: string;
}

export interface Rules {
  difficulties: Difficulty[];
  race: { laps: number; finishGraceSeconds: number };
  life: {
    max: number;
    flipStopSeconds: number;
    explosionStopSeconds: number;
    respawnProtectionSeconds: number;
    repairAmount: number;
  };
  fuel: { autonomyShareOfRace: number; outOfFuelStopSeconds: number; positionsLost: number };
  championships: Championship[];
  progress: { passwords: { group2: string; all: string } };
  points: { byRacers: Record<string, number[]>; combatMaxPerRace: number; combatHitsPerPoint: number; tieBreak: string[] };
}

export interface Item {
  id: string;
  name: string;
  slot: 'weapon' | 'instant';
  directions?: ('front' | 'back' | 'self')[];
  damage?: number;
  weights?: number[];
  heal?: number;
  area?: boolean;
  canFlip?: boolean;
  slowSeconds?: number;
  blindSeconds?: number;
  flightSeconds?: number;
  invulnerable?: boolean;
}

/** On-screen words (data/texts.json, D204: in dialect, correctable without touching code). */
export interface Texts {
  /** Countdown numbers, then the start cry. */
  start: string[];
  /** Texts drawn on more lines, one entry per line. */
  lines: Record<string, string[]>;
  /** Words written by the code on a drawn sign, by asset id (D303: no text in the drawings). */
  signs: Record<string, string>;
  /** Word of the menu hen's squawk (INT-048), written next to its beak; empty = none. */
  henSquawk?: string;
  /** Titles over the menus (D321/D322), by screen. */
  menuTitles?: { players?: string; mode?: string; difficulty?: string; track?: string; standings?: string };
  /** What hurt a player, written under their portrait (D349), by cause; `ko` goes before it at an explosion. */
  causes?: Record<string, string>;
  /** Whose turn it is in the garage with two players or more (D352). */
  garageTurn?: { turn?: string; done?: string };
  /** Words of the track card before a race (D351). */
  trackCard?: { race?: string };
  /** Words of the button row at the bottom of every screen (D347). */
  hints?: { choose?: string; back?: string; next?: string; change?: string; keyConfirm?: string; keyBack?: string };
  /** The players' cry on the podium: won, lost (author 11/12). */
  podiumShout?: { win?: string; lose?: string };
  finish: string;
  win: string;
  /** Second or third at the end of a race: on the podium, not lost (D348). */
  onPodium?: string;
  lose: string;
  podium: string;
  lap: string;
  pause: string;
  /** Boards of the pause and end-of-race menus (author 12/12). */
  raceMenu: { resume: string; retry: string; quit: string; next: string; track: string; vehicle: string };
  gameOver: string;
  pressStart: string;
  players: string;
  password: string;
  options: string;
  results: { pos: string; name: string; time: string; combat: string };
  subtitle: string;
  credit: string;
  modes: { single: string; mini: string; medium: string; full: string };
  difficulties: Record<Difficulty['id'], string>;
  /** Championship table: total points, points of the last race. */
  standings: { points: string; race: string };
  fullscreen: string;
  /** Options: the drivers' spoken lines on or off (D354). */
  voices?: string;
  music: string;
  sfx: string;
  keys: string;
  controls: Record<string, string>;
  touch: Record<string, string>;
}

export interface Content {
  characters: Character[];
  groups: string[][];
  /** Top speed factor of each track group: tracks more or less fast (D265). */
  pace: { speedScale: number[] };
  finalTrack: string;
  tracks: TrackInfo[];
  rules: Rules;
  items: Item[];
  robustnessDamageScale: Record<string, number>;
  texts: Texts;
}

export const content: Content = {
  characters: charactersJson.characters as Character[],
  groups: tracksJson.groups,
  pace: tracksJson.pace,
  finalTrack: tracksJson.finalTrack,
  tracks: tracksJson.tracks as TrackInfo[],
  rules: rulesJson as unknown as Rules,
  items: itemsJson.items as Item[],
  robustnessDamageScale: itemsJson.robustnessDamageScale,
  texts: textsJson as Texts,
};

/** Returns a list of problems; empty means the content respects the frozen 1.0 scope (spec §0). */
export function validateContent(c: Content): string[] {
  const errors: string[] = [];
  const err = (m: string) => errors.push(m);

  // 12 characters P01–P12, unique subjects, stats 1–5.
  if (c.characters.length !== 12) err(`characters: expected 12, got ${c.characters.length}`);
  const subjects = new Set<string>();
  c.characters.forEach((ch, i) => {
    const want = `P${String(i + 1).padStart(2, '0')}`;
    if (ch.id !== want) err(`characters[${i}]: id ${ch.id}, expected ${want}`);
    if (!/^[a-z]+$/.test(ch.subject)) err(`${ch.id}: subject "${ch.subject}" must be lowercase letters (asset naming)`);
    if (subjects.has(ch.subject)) err(`${ch.id}: duplicate subject ${ch.subject}`);
    subjects.add(ch.subject);
    for (const k of LINE_SITUATIONS) {
      const list = ch.lines?.[k];
      if (!Array.isArray(list) || !list.length || list.some((l) => typeof l !== 'string' || !l.trim())) err(`${ch.id}: missing line "${k}"`);
      else for (const l of list) if (l.length > LINE_MAX[k]) err(`${ch.id}: line "${l}" longer than ${LINE_MAX[k]} (${k})`);
    }
    if (!(ch.scale >= 0.7 && ch.scale <= 1.3)) err(`${ch.id}: scale ${ch.scale} outside 0.7–1.3`);
    if (!/^#[0-9A-Fa-f]{6}$/.test(ch.color ?? '')) err(`${ch.id}: color "${ch.color}" must be #RRGGBB`);
    for (const [k, v] of Object.entries(ch.stats)) {
      if (!Number.isInteger(v) || v < 1 || v > 5) err(`${ch.id}: stat ${k}=${v} outside 1–5`);
    }
  });

  // 12 tracks T01–T12: 9 circuits and 3 linear, three groups of four.
  if (c.tracks.length !== 12) err(`tracks: expected 12, got ${c.tracks.length}`);
  c.tracks.forEach((t, i) => {
    const want = `T${String(i + 1).padStart(2, '0')}`;
    if (t.id !== want) err(`tracks[${i}]: id ${t.id}, expected ${want}`);
  });
  const circuits = c.tracks.filter((t) => t.kind === 'circuit').length;
  if (circuits !== 9 || c.tracks.length - circuits !== 3) err(`tracks: expected 9 circuits + 3 linear, got ${circuits} + ${c.tracks.length - circuits}`);
  const grouped = c.groups.flat();
  if (c.groups.length !== 3 || c.groups.some((g) => g.length !== 4)) err('groups: expected 3 groups of 4');
  if (new Set(grouped).size !== 12 || grouped.some((id) => !c.tracks.find((t) => t.id === id))) err('groups: must list every track exactly once');
  if (!c.tracks.find((t) => t.id === c.finalTrack)) err(`finalTrack ${c.finalTrack} unknown`);

  // 4 difficulties with 8/8/10/12 racers; fuel only on Hard and Crazy; auto throttle only on Newbie.
  const diff = c.rules.difficulties;
  const ids = diff.map((d) => d.id).join(',');
  if (ids !== 'newbie,normal,hard,crazy') err(`difficulties: got ${ids}`);
  const racers = diff.map((d) => d.racers).join(',');
  if (racers !== '8,8,10,12') err(`difficulties: racers ${racers}, expected 8,8,10,12`);
  diff.forEach((d) => {
    if (d.fuel !== (d.id === 'hard' || d.id === 'crazy')) err(`${d.id}: fuel must be on only in Hard/Crazy`);
    if (d.autoAccelerate !== (d.id === 'newbie')) err(`${d.id}: automatic throttle only in Newbie`);
    if (d.racers > c.characters.length) err(`${d.id}: more racers than characters`);
  });
  // Rubber banding decreases with difficulty (spec §3.3).
  for (let i = 1; i < diff.length; i++) {
    if ((diff[i] as Difficulty).ai.rubberBand >= (diff[i - 1] as Difficulty).ai.rubberBand) err('rubber banding must decrease with difficulty');
  }

  // Points: from 25 down to 1, strictly decreasing, one table per field size.
  for (const d of diff) {
    const table = c.rules.points.byRacers[String(d.racers)];
    if (!table) { err(`points: no table for ${d.racers} racers`); continue; }
    if (table.length !== d.racers) err(`points ${d.racers}: ${table.length} entries`);
    if (table[0] !== 25 || table[table.length - 1] !== 1) err(`points ${d.racers}: must go from 25 to 1`);
    for (let i = 1; i < table.length; i++) if ((table[i] as number) >= (table[i - 1] as number)) err(`points ${d.racers}: not strictly decreasing`);
  }

  // 10 items: 7 weapons/bonuses in the slot (spec §8.2) + the drink (author 11/12, D269) + the hay shield
  // (author 22/12, D360) + repair; fuel separate.
  if (c.items.length !== 10) err(`items: expected 10, got ${c.items.length}`);
  for (const it of c.items) {
    if (it.slot === 'weapon') {
      if (!it.weights || it.weights.length !== 3) err(`${it.id}: weights must have 3 position bands`);
      if (!it.directions || it.directions.length === 0) err(`${it.id}: directions missing`);
    }
  }
  for (let s = 1; s <= 5; s++) if (!(c.robustnessDamageScale[String(s)]! > 0)) err(`robustnessDamageScale ${s} missing`);
  if (c.texts.start.length < 2) err('texts.start: numbers and the start cry');
  const pw = c.rules.progress.passwords;
  for (const w of [pw.group2, pw.all]) if (!/^[A-Z]{6}$/.test(w)) err(`password "${w}": six letters A–Z`);
  if (pw.group2 === pw.all) err('passwords must differ');
  return errors;
}
