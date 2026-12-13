// The RetroPie build runs in Chromium 92 (vite.config.ts): the source must not call browser APIs that came later.
// structuredClone (Chrome 98) left the Pi on a blank screen (12/12).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const NEWER = [
  ['structuredClone(', 'Chrome 98'],
  ['.findLast(', 'Chrome 97'],
  ['.findLastIndex(', 'Chrome 97'],
  ['Object.hasOwn(', 'Chrome 93'],
  ['.toSorted(', 'Chrome 110'],
  ['.toReversed(', 'Chrome 110'],
  ['.toSpliced(', 'Chrome 110'],
  ['Object.groupBy(', 'Chrome 117'],
  ['Map.groupBy(', 'Chrome 117'],
  ['AbortSignal.timeout(', 'Chrome 103'],
  ['Array.fromAsync(', 'Chrome 121'],
  ['Promise.withResolvers(', 'Chrome 119'],
] as const;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|js)$/.test(f) ? [p] : [];
  });
}

test('pi: the source calls only browser APIs that Chromium 92 has (RetroPie build)', () => {
  const found: string[] = [];
  for (const f of files('src')) {
    const text = readFileSync(f, 'utf8').split('\n').filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*')).join('\n');
    for (const [api, since] of NEWER) if (text.includes(api)) found.push(`${f}: ${api} (${since})`);
  }
  assert.deepEqual(found, []);
});

// The waiting screen is plain HTML: paint-order on HTML text came after Chrome 92, and on the Pi
// the cream text stroke then covered the red letters (13/12).
test('pi: the page CSS uses only what Chromium 92 draws right', () => {
  const css = readFileSync('index.html', 'utf8').split('\n').filter((l) => !l.includes('/*')).join('\n');
  for (const prop of ['paint-order', '-webkit-text-stroke']) assert.ok(!css.includes(prop), `index.html: ${prop}`);
});
