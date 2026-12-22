// Progression (master spec §3, §4, §5.3, §5.4): the single local save, track unlocks, the two
// passwords, championships with points and tie-breaks, lap and race records. Pure logic: the
// browser storage lives in save-store.ts, so all of this runs in the tests.

import { content, type Championship, type Difficulty } from './content.ts';
import { Rng } from './rng.ts';
import { defaultControls, restoreControls, type Controls } from '../input/bindings.ts';
import { combatPoints, standings, type RaceState } from './race.ts';

export type ChampionshipId = Championship['id'];

export interface Standing {
  points: number;
  wins: number;
  seconds: number;
  /** Sum of the race times, seconds (unfinished racers: the time the race ended). */
  time: number;
}

export interface ChampionshipRun {
  id: ChampionshipId;
  difficulty: Difficulty['id'];
  /** Track ids in race order. */
  tracks: string[];
  /** Index of the next race in `tracks`. */
  next: number;
  /** Character ids of the human players, player 1 first. */
  humans: string[];
  /** Character ids of every racer, humans first, the same for the whole championship. */
  field: string[];
  table: Record<string, Standing>;
  seed: number;
}

export interface RecordTime {
  time: number;
  character: string;
}

export interface Settings {
  /** Volumes 0..1. */
  music: number;
  sfx: number;
  /** The drivers' spoken lines (D354): off until switched on in the options (author 21/12). */
  voices: boolean;
  /** Remapped keys and buttons (options). */
  controls: Controls;
}

export interface SaveData {
  version: 1;
  /** Track groups open in the single race, 1..3 (the first is open from the start). */
  groups: number;
  /** Championships won at least once. */
  won: ChampionshipId[];
  current: ChampionshipRun | null;
  /** Best lap and best race per track and difficulty, key `T02/normal` (spec §5.4). */
  records: Record<string, { lap?: RecordTime; race?: RecordTime }>;
  settings: Settings;
}

export function newSave(): SaveData {
  return { version: 1, groups: 1, won: [], current: null, records: {}, settings: { music: 0.8, sfx: 0.8, voices: false, controls: defaultControls() } };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

/**
 * Reads a stored save. Anything unreadable falls back to the defaults field by field: a damaged
 * save never blocks the game, at worst it loses what it cannot read.
 */
export function parseSave(text: string | null): SaveData {
  const save = newSave();
  if (!text) return save;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return save;
  }
  if (!isObj(raw) || raw.version !== 1) return save;
  save.groups = Math.round(num(raw.groups, 1, content.groups.length, 1));
  const ids = content.rules.championships.map((c) => c.id);
  if (Array.isArray(raw.won)) save.won = ids.filter((id) => (raw.won as unknown[]).includes(id));
  if (isObj(raw.records)) {
    for (const [key, rec] of Object.entries(raw.records)) {
      if (!isObj(rec)) continue;
      const time = (t: unknown): RecordTime | undefined =>
        isObj(t) && typeof t.time === 'number' && t.time > 0 && typeof t.character === 'string' ? { time: t.time, character: t.character } : undefined;
      const lap = time(rec.lap);
      const race = time(rec.race);
      if (lap || race) save.records[key] = { ...(lap ? { lap } : {}), ...(race ? { race } : {}) };
    }
  }
  if (isObj(raw.settings)) {
    save.settings.music = num(raw.settings.music, 0, 1, save.settings.music);
    save.settings.sfx = num(raw.settings.sfx, 0, 1, save.settings.sfx);
    save.settings.voices = raw.settings.voices === true;
    save.settings.controls = restoreControls(raw.settings.controls);
  }
  if (isObj(raw.current) && validRun(raw.current)) save.current = raw.current as unknown as ChampionshipRun;
  return save;
}

function validRun(r: Record<string, unknown>): boolean {
  const chars = new Set(content.characters.map((c) => c.id));
  const tracks = new Set(content.tracks.map((t) => t.id));
  const strings = (v: unknown, ok: Set<string>) => Array.isArray(v) && v.every((s) => typeof s === 'string' && ok.has(s));
  return (
    content.rules.championships.some((c) => c.id === r.id) &&
    content.rules.difficulties.some((d) => d.id === r.difficulty) &&
    strings(r.tracks, tracks) &&
    strings(r.humans, chars) &&
    strings(r.field, chars) &&
    typeof r.next === 'number' &&
    r.next >= 0 &&
    r.next < (r.tracks as string[]).length &&
    typeof r.seed === 'number' &&
    isObj(r.table)
  );
}

/** Tracks open in the single race (spec §4.1). */
export function openTracks(save: SaveData): string[] {
  return content.groups.slice(0, save.groups).flat();
}

/** Mini and full from the start, medium after winning the mini (spec §3.1). */
export function championshipOpen(save: SaveData, id: ChampionshipId): boolean {
  const def = content.rules.championships.find((c) => c.id === id);
  return !!def && (def.unlockedBy === null || save.won.includes(def.unlockedBy as ChampionshipId));
}

/** Checks a password (spec §4.2); a right one opens its tracks and is returned. */
export function tryPassword(save: SaveData, word: string): 'group2' | 'all' | null {
  const pw = content.rules.progress.passwords;
  const w = word.trim().toUpperCase();
  if (w === pw.all) {
    save.groups = content.groups.length;
    return 'all';
  }
  if (w === pw.group2) {
    save.groups = Math.max(save.groups, 2);
    return 'group2';
  }
  return null;
}

/** The racers of a race: the players' characters, then AI drivers among the others, no duplicates (spec §3.2). */
export function raceField(humans: string[], racers: number, rng: Rng): string[] {
  const others = rng.shuffle(content.characters.map((c) => c.id).filter((id) => !humans.includes(id)));
  return [...humans, ...others.slice(0, Math.max(0, racers - humans.length))];
}

/**
 * Tracks of a championship. Mini and medium draw among the open tracks; the full one runs every
 * track and ends on the final (spec §4.1). `playable` says which tracks are built: until all twelve
 * are (M4), the missing ones are replaced by built ones, keeping the number of races.
 */
export function championshipTracks(save: SaveData, id: ChampionshipId, rng: Rng, playable: (track: string) => boolean): string[] {
  const def = content.rules.championships.find((c) => c.id === id);
  if (!def) throw new Error(`championship ${id} unknown`);
  let list: string[];
  if (def.tracks === 'all') {
    const last = def.lastTrack ?? content.finalTrack;
    list = [...content.groups.flat().filter((t) => t !== last), last];
  } else {
    const pool = rng.shuffle(openTracks(save));
    list = Array.from({ length: def.races }, (_, i) => pool[i % pool.length] as string);
  }
  const built = content.tracks.map((t) => t.id).filter(playable);
  if (built.length === 0) throw new Error('no playable track');
  return list.slice(0, def.races).map((t, i) => (playable(t) ? t : (built[i % built.length] as string)));
}

export function startChampionship(save: SaveData, id: ChampionshipId, difficulty: Difficulty, humans: string[], seed: number, playable: (track: string) => boolean): ChampionshipRun {
  const rng = new Rng(seed);
  const field = raceField(humans, difficulty.racers, rng);
  const run: ChampionshipRun = {
    id,
    difficulty: difficulty.id,
    tracks: championshipTracks(save, id, rng, playable),
    next: 0,
    humans: humans.slice(),
    field,
    table: Object.fromEntries(field.map((c) => [c, { points: 0, wins: 0, seconds: 0, time: 0 }])),
    seed,
  };
  save.current = run;
  return run;
}

/** Points for a finishing position: the table for the field size, 25 down to 1 (spec §5.3). */
export function placePoints(place: number, racers: number): number {
  const table = content.rules.points.byRacers[String(racers)];
  if (table) return table[place - 1] ?? 0;
  // Field sizes without a table (tests, custom races): evenly from 25 to 1.
  if (place < 1 || place > racers) return 0;
  return racers === 1 ? 25 : Math.round(25 - ((place - 1) * 24) / (racers - 1));
}

export interface RaceResult {
  character: string;
  place: number;
  time: number;
  finished: boolean;
  /** Placement and combat points of this race. */
  points: number;
  combat: number;
}

/** Final classification of a race with its championship points. */
export function raceResults(state: RaceState): RaceResult[] {
  const n = state.racers.length;
  return standings(state).map((r, i) => {
    const combat = combatPoints(r);
    return {
      character: r.character.id,
      place: i + 1,
      time: r.finished ? r.finishTime : state.time,
      finished: r.finished,
      points: placePoints(i + 1, n) + combat,
      combat,
    };
  });
}

/** Adds a race to the championship table and moves to the next race. */
export function addChampionshipRace(run: ChampionshipRun, results: RaceResult[]): void {
  for (const r of results) {
    const s = run.table[r.character] ?? (run.table[r.character] = { points: 0, wins: 0, seconds: 0, time: 0 });
    s.points += r.points;
    if (r.place === 1) s.wins++;
    if (r.place === 2) s.seconds++;
    s.time += r.time;
  }
  run.next++;
}

/** Championship order: points, then wins, then second places, then less total time (spec §5.3). */
export function championshipOrder(run: ChampionshipRun): string[] {
  const t = run.table;
  const z: Standing = { points: 0, wins: 0, seconds: 0, time: 0 };
  return Object.keys(t).sort((a, b) => {
    const x = t[a] ?? z;
    const y = t[b] ?? z;
    return y.points - x.points || y.wins - x.wins || y.seconds - x.seconds || x.time - y.time;
  });
}

export function championshipOver(run: ChampionshipRun): boolean {
  return run.next >= run.tracks.length;
}

/**
 * Closes a finished championship. If a player wins, it counts as won and opens tracks: the mini
 * opens the second group (and the medium championship), the medium the third, the full one all
 * (spec §4.1, at any difficulty). Returns the winner and whether a player won.
 */
export function endChampionship(save: SaveData, run: ChampionshipRun): { winner: string; playerWon: boolean } {
  const winner = championshipOrder(run)[0] as string;
  const playerWon = run.humans.includes(winner);
  if (playerWon) {
    if (!save.won.includes(run.id)) save.won.push(run.id);
    const opens = run.id === 'mini' ? 2 : run.id === 'medium' ? 3 : content.groups.length;
    save.groups = Math.max(save.groups, Math.min(content.groups.length, opens));
  }
  save.current = null;
  return { winner, playerWon };
}

export const recordKey = (track: string, difficulty: string) => `${track}/${difficulty}`;

/** Stores the players' best lap and race time; returns which records they broke. */
export function updateRecords(save: SaveData, state: RaceState, track: string): { lap: boolean; race: boolean } {
  const key = recordKey(track, state.difficulty.id);
  const rec = save.records[key] ?? {};
  const out = { lap: false, race: false };
  for (const r of state.racers) {
    if (!r.human) continue;
    if (Number.isFinite(r.bestLap) && r.bestLap > 0 && (!rec.lap || r.bestLap < rec.lap.time)) {
      rec.lap = { time: r.bestLap, character: r.character.id };
      out.lap = true;
    }
    if (r.finished && (!rec.race || r.finishTime < rec.race.time)) {
      rec.race = { time: r.finishTime, character: r.character.id };
      out.race = true;
    }
  }
  if (rec.lap || rec.race) save.records[key] = rec;
  return out;
}
