import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildTrack, type TrackDef } from '../src/engine/track.ts';
import { content, type Difficulty } from '../src/core/content.ts';
import { Rng } from '../src/core/rng.ts';
import { createRace, stepRace } from '../src/core/race.ts';
import {
  addChampionshipRace, championshipOpen, championshipOrder, championshipOver, championshipTracks, endChampionship,
  newSave, openTracks, parseSave, placePoints, raceField, raceResults, recordKey, startChampionship, tryPassword,
  updateRecords, type RaceResult,
} from '../src/core/progress.ts';

const t02def = JSON.parse(readFileSync(new URL('../data/tracks/T02.json', import.meta.url), 'utf8')) as TrackDef;
const t02 = buildTrack(t02def);
const diff = (id: string) => content.rules.difficulties.find((d) => d.id === id) as Difficulty;
const all = () => true;
const result = (character: string, place: number, time: number, combat = 0, racers = 8): RaceResult => ({
  character, place, time, finished: true, combat, points: placePoints(place, racers) + combat,
});

test('progress: first group open from the start, medium only after the mini (spec §3.1, §4.1)', () => {
  const s = newSave();
  assert.deepEqual(openTracks(s), ['T01', 'T02', 'T03', 'T04']);
  assert.ok(championshipOpen(s, 'mini'));
  assert.ok(championshipOpen(s, 'full'));
  assert.ok(!championshipOpen(s, 'medium'));
});

test('progress: the two passwords open the second group and all tracks (spec §4.2)', () => {
  const s = newSave();
  const pw = content.rules.progress.passwords;
  assert.equal(tryPassword(s, 'AAAAAA'), null);
  assert.equal(s.groups, 1);
  assert.equal(tryPassword(s, pw.group2.toLowerCase()), 'group2');
  assert.equal(openTracks(s).length, 8);
  assert.equal(tryPassword(s, pw.all), 'all');
  assert.equal(openTracks(s).length, 12);
  // A lower password never closes tracks again.
  assert.equal(tryPassword(s, pw.group2), 'group2');
  assert.equal(openTracks(s).length, 12);
});

test('progress: AI drivers are the characters the players did not take, no duplicates (spec §3.2)', () => {
  const field = raceField(['P03', 'P07'], 10, new Rng(4));
  assert.equal(field.length, 10);
  assert.deepEqual(field.slice(0, 2), ['P03', 'P07']);
  assert.equal(new Set(field).size, 10);
});

test('progress: points from 25 to 1 for every field size, combat adds at most 3 (spec §5.3)', () => {
  for (const n of [8, 10, 12, 2, 5]) {
    assert.equal(placePoints(1, n), 25);
    assert.equal(placePoints(n, n), 1);
    for (let p = 2; p <= n; p++) assert.ok(placePoints(p, n) < placePoints(p - 1, n));
  }
});

test('progress: championship tracks: mini among the open ones, full ends on the final (spec §4.1)', () => {
  const s = newSave();
  const mini = championshipTracks(s, 'mini', new Rng(1), all);
  assert.equal(mini.length, 3);
  assert.equal(new Set(mini).size, 3);
  for (const t of mini) assert.ok(openTracks(s).includes(t));
  const full = championshipTracks(s, 'full', new Rng(1), all);
  assert.equal(full.length, 12);
  assert.equal(new Set(full).size, 12);
  assert.equal(full[11], content.finalTrack);
  // Tracks not built yet are replaced, the number of races stays.
  const onlyT02 = championshipTracks(s, 'full', new Rng(1), (t) => t === 'T02');
  assert.equal(onlyT02.length, 12);
  assert.ok(onlyT02.every((t) => t === 'T02'));
});

test('progress: tie-break on wins, then second places, then total time (spec §5.3)', () => {
  const s = newSave();
  const run = startChampionship(s, 'mini', diff('normal'), ['P01'], 3, all);
  assert.equal(run.field.length, 8);
  const [a, b, c] = run.field as [string, string, string];
  // Same points for a and b: a has more wins.
  run.table[a] = { points: 50, wins: 2, seconds: 0, time: 900 };
  run.table[b] = { points: 50, wins: 1, seconds: 3, time: 100 };
  run.table[c] = { points: 50, wins: 1, seconds: 3, time: 90 };
  assert.deepEqual(championshipOrder(run).slice(0, 3), [a, c, b]);
});

test('progress: a championship adds the races up and a player win opens tracks (spec §4.1)', () => {
  const s = newSave();
  const run = startChampionship(s, 'mini', diff('newbie'), ['P01'], 5, all);
  assert.equal(s.current, run);
  for (let race = 0; race < 3; race++) {
    assert.ok(!championshipOver(run));
    addChampionshipRace(run, run.field.map((ch, i) => result(ch, i + 1, 200 + i, ch === 'P01' ? 1 : 0)));
  }
  assert.ok(championshipOver(run));
  assert.deepEqual(run.table.P01, { points: 3 * 26, wins: 3, seconds: 0, time: 600 });
  const end = endChampionship(s, run);
  assert.deepEqual(end, { winner: 'P01', playerWon: true });
  assert.equal(s.current, null);
  assert.deepEqual(s.won, ['mini']);
  assert.equal(s.groups, 2);
  assert.ok(championshipOpen(s, 'medium'));
});

test('progress: a championship won by the AI opens nothing', () => {
  const s = newSave();
  const run = startChampionship(s, 'mini', diff('normal'), ['P01', 'P02'], 6, all);
  const ai = run.field[2] as string;
  for (let race = 0; race < 3; race++) addChampionshipRace(run, [result(ai, 1, 100), result('P01', 2, 101), result('P02', 3, 102)]);
  assert.deepEqual(endChampionship(s, run), { winner: ai, playerWon: false });
  assert.equal(s.groups, 1);
  assert.deepEqual(s.won, []);
});

test('progress: race results and records from a real race (spec §5.4)', () => {
  const race = createRace({ track: t02, characters: content.characters.slice(0, 4), humans: 1, seed: 2, difficulty: diff('normal') });
  for (let i = 0; i < 60 * 600 && !race.over; i++) stepRace(race, [], 1 / 60);
  assert.ok(race.over);
  const res = raceResults(race);
  assert.deepEqual(res.map((r) => r.place), [1, 2, 3, 4]);
  for (const r of res) assert.ok(r.points >= placePoints(r.place, 4) && r.points <= placePoints(r.place, 4) + 3);
  const me = race.racers[0]!;
  assert.ok(Number.isFinite(me.bestLap) && me.bestLap > 0);
  assert.ok(me.bestLap < me.finishTime);

  const s = newSave();
  assert.deepEqual(updateRecords(s, race, 'T02'), { lap: true, race: me.finished });
  assert.equal(s.records[recordKey('T02', 'normal')]?.lap?.time, me.bestLap);
  // The same times again are not new records.
  assert.deepEqual(updateRecords(s, race, 'T02'), { lap: false, race: false });
});

test('progress: the save survives a round trip and damaged data falls back to defaults', () => {
  const s = newSave();
  tryPassword(s, content.rules.progress.passwords.group2);
  s.won.push('mini');
  s.records['T02/normal'] = { lap: { time: 41.5, character: 'P01' } };
  s.settings.music = 0.3;
  startChampionship(s, 'full', diff('hard'), ['P05'], 8, all);
  assert.deepEqual(parseSave(JSON.stringify(s)), s);

  assert.deepEqual(parseSave(null), newSave());
  assert.deepEqual(parseSave('not json'), newSave());
  assert.deepEqual(parseSave('{"version":9,"groups":3}'), newSave());
  const bad = parseSave(JSON.stringify({ version: 1, groups: 99, won: ['mini', 'nope'], current: { id: 'mini' }, records: { x: { lap: { time: -1 } } }, settings: { music: 'loud' } }));
  assert.equal(bad.groups, 3);
  assert.deepEqual(bad.won, ['mini']);
  assert.equal(bad.current, null);
  assert.deepEqual(bad.records, {});
  assert.equal(bad.settings.music, newSave().settings.music);
});
