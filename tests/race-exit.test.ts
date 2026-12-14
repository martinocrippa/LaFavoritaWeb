// Pause and end-of-race menus (author 12/12): the right boards for a single race and a championship,
// and a word for every board in data/texts.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { endItems, pauseItems } from '../src/screens/race-exit.ts';

const texts = JSON.parse(readFileSync(new URL('../data/texts.json', import.meta.url), 'utf8'));

test('a single race ends with go on, race again, another track, another vehicle', () => {
  assert.deepEqual(endItems(false), ['next', 'retry', 'track', 'vehicle', 'quit']);
});

test('a championship race only goes on', () => {
  assert.deepEqual(endItems(true), ['next', 'quit']);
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

test('driver lines: every situation has two lines within the limit, and race events pick the right one', async () => {
  const { content, LINE_SITUATIONS, LINE_MAX, lineOf } = await import('../src/core/content.ts');
  const { lineSituation } = await import('../src/core/lines.ts');
  for (const ch of content.characters) {
    for (const s of LINE_SITUATIONS) {
      assert.equal(ch.lines[s].length, 2, `${ch.name} ${s}`);
      for (const l of ch.lines[s]) assert.ok(l.length <= LINE_MAX[s], `${ch.name} ${s}: ${l}`);
    }
    assert.equal(lineOf(ch, 'win', 0), ch.lines.win[0]);
    assert.equal(lineOf(ch, 'win', 0.99), ch.lines.win[1]);
  }
  assert.equal(lineSituation({ type: 'hit', slot: 1, other: 2 }, 1), 'hit');
  assert.equal(lineSituation({ type: 'hit', slot: 1, other: 2 }, 2), 'hitGiven');
  assert.equal(lineSituation({ type: 'flip', slot: 1 }, 1), 'flip');
  assert.equal(lineSituation({ type: 'boom', slot: 1 }, 1), 'flip');
  assert.equal(lineSituation({ type: 'overtake', slot: 1 }, 1), 'overtake');
  assert.equal(lineSituation({ type: 'pickup', slot: 1, item: 'corn' }, 1), 'pickup');
  assert.equal(lineSituation({ type: 'pickup', slot: 1, item: 'repair' }, 1), null);
  assert.equal(lineSituation({ type: 'overtaken', slot: 1 }, 1), null);
});
