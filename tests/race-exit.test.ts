// Pause and end-of-race menus (author 12/12): the right boards for a single race and a championship,
// and a word for every board in data/texts.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { endItems, pauseItems } from '../src/screens/race-exit.ts';

const texts = JSON.parse(readFileSync(new URL('../data/texts.json', import.meta.url), 'utf8'));

test('a single race ends with go on, race again, another track, another vehicle', () => {
  assert.deepEqual(endItems(false), ['next', 'retry', 'track', 'vehicle']);
});

test('a championship race only goes on', () => {
  assert.deepEqual(endItems(true), ['next']);
});

test('the pause goes on first, then race again, another track, another vehicle, the menu', () => {
  assert.deepEqual(pauseItems(false), ['resume', 'retry', 'track', 'vehicle', 'quit']);
});

test('in a championship the pause keeps the track and the vehicle', () => {
  assert.deepEqual(pauseItems(true), ['resume', 'retry', 'quit']);
});

test('every board of the race menus has its word', () => {
  for (const item of new Set([...pauseItems(false), ...endItems(false)])) {
    assert.ok(typeof texts.raceMenu?.[item] === 'string' && texts.raceMenu[item].length > 0, `raceMenu.${item}`);
  }
});
