import { test } from 'node:test';
import assert from 'node:assert/strict';
import { voiceFile, voiceFiles } from '../src/audio/voices.ts';
import { spoken, toMake } from '../tools/voices/make-voices.ts';

const lines = { baldo: { garage: [{ file: 'audio/voci/baldo/garage-1.mp3', text: 'Sun vecc.' }], win: [{ file: 'audio/voci/baldo/win-1.mp3', text: 'Ho vint!' }] } };

test('voices: a line is spoken only if its recording was made from the same words (D354)', () => {
  assert.equal(voiceFile('baldo', 'garage', 'Sun vecc.', lines), 'audio/voci/baldo/garage-1.mp3');
  assert.equal(voiceFile('baldo', 'garage', 'Sun növ.', lines), null);
  assert.equal(voiceFile('vito', 'garage', 'Sun vecc.', lines), null);
  assert.deepEqual(voiceFiles('baldo', lines), ['audio/voci/baldo/garage-1.mp3', 'audio/voci/baldo/win-1.mp3']);
});

test('voices: the tool makes only lines with a voice, missing or changed, and fixes the pronunciation', () => {
  const chars = [
    { subject: 'zz_prova', lines: { garage: ['Sun vecc.', 'Testa dura.'] } },
    { subject: 'vito', lines: { garage: ['Chicchino.'] } },
  ];
  const cast = { zz_prova: { voiceId: 'v1' }, vito: { voiceId: '' } };
  // garage-1 is listed but its file is not on disk here: made again, like garage-2 that is missing.
  assert.deepEqual(toMake(chars, cast, { zz_prova: { garage: [{ file: 'audio/voci/zz_prova/garage-1.mp3', text: 'Sun vecc.' }] } }, [], false, false).map((j) => `${j[0]}/${j[1]}-${j[2] + 1}`), ['zz_prova/garage-1', 'zz_prova/garage-2']);
  assert.deepEqual(toMake(chars, cast, { zz_prova: { garage: [{ file: 'audio/voci/zz_prova/garage-1.mp3', text: 'Sun vecc.' }] } }, [], false, true).map((j) => j[3]), ['Sun vecc.']);
  assert.deepEqual(toMake(chars, cast, { zz_prova: { garage: [{ file: 'audio/voci/zz_prova/garage-1.mp3', text: 'Sun vecc.' }] } }, ['vito'], false, false), []);
  assert.equal(spoken("Si homincia, Hicchino", { Hicchino: 'Chicchino', $note: 'x' }), 'Si homincia, Chicchino');
});
