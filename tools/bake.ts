// Bakes the art (COD-014): runs tools/bake/index.html on a Vite dev server in a headless browser (Edge or
// Chrome, through playwright-core), takes out every texture and rig layer the game rasterises, and writes
// them as PNG files in baked/ with baked/index.json. The build ships them (tools/vite-plugin-art.ts) and
// the game decodes them instead of rasterising Design's SVGs: on the Raspberry Pi that took about a
// minute before the menu and seconds per driver in the garage (author 14/12).
//
//   node tools/bake.ts           bake, then check that the menus and a race ask for nothing unbaked
//   LF_BROWSER=chrome|msedge     browser channel (default msedge, then chrome)

import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium, type Browser, type Page } from 'playwright-core';
import type { BakedIndex, Frame, RigSpec } from '../src/render/baked.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = join(root, 'baked');
const t0 = Date.now();
const secs = () => `${((Date.now() - t0) / 1000).toFixed(0)} s`;
const name = (key: string) => createHash('sha1').update(key).digest('hex').slice(0, 16);

async function launch(): Promise<Browser> {
  const channels = process.env.LF_BROWSER ? [process.env.LF_BROWSER] : ['msedge', 'chrome'];
  for (const channel of channels) {
    try {
      return await chromium.launch({ channel, headless: true });
    } catch {
      // next one
    }
  }
  throw new Error(`no browser found (tried ${channels.join(', ')}): install Edge or Chrome, or set LF_BROWSER`);
}

async function waitDone(page: Page, what: string): Promise<void> {
  const state = await page.waitForFunction(() => (window as unknown as { __bake?: { state: { done: boolean } } }).__bake?.state.done && (window as unknown as { __bake: { state: unknown } }).__bake.state, null, { timeout: 15 * 60_000, polling: 500 });
  const { error } = (await state.jsonValue()) as { error: string };
  if (error) throw new Error(`${what}: ${error}`);
}

const server = await createServer({ root, configFile: join(root, 'vite.config.ts'), logLevel: 'warn', server: { port: 5191, strictPort: false } });
await server.listen();
const url = server.resolvedUrls?.local[0] ?? 'http://localhost:5191/';
const browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', (m) => {
    const t = m.text();
    if (t.startsWith('[bake]') || m.type() === 'error') console.log(`  ${secs()} ${t}`);
  });
  page.on('pageerror', (e) => console.log(`  page error: ${e.message}`));
  console.log(`bake: ${url}tools/bake/`);
  await page.goto(`${url}tools/bake/index.html`);
  await waitDone(page, 'bake');

  const list = (await page.evaluate(() => (window as unknown as { __bake: { list(): unknown } }).__bake.list())) as { tex: string[]; rigs: string[] };
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 't'), { recursive: true });
  mkdirSync(join(out, 'r'), { recursive: true });
  const index: BakedIndex = { version: 1, tex: {}, rigs: {} };
  const write = (path: string, dataUrl: string) => {
    const buf = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
    writeFileSync(join(out, path), buf);
    return buf.length;
  };
  let bytes = 0;
  for (const key of list.tex) {
    const data = (await page.evaluate((k) => (window as unknown as { __bake: { tex(k: string): string } }).__bake.tex(k), key)) as string;
    const path = `t/${name(key)}.png`;
    bytes += write(path, data);
    index.tex[key] = `baked/${path}`;
  }
  for (const key of list.rigs) {
    const r = (await page.evaluate((k) => (window as unknown as { __bake: { rig(k: string): unknown } }).__bake.rig(k), key)) as { spec: RigSpec; frames: Frame[]; pages: string[] };
    const base = name(key);
    const pages = r.pages.map((data, i) => {
      const path = `r/${base}_${i}.png`;
      bytes += write(path, data);
      return `baked/${path}`;
    });
    index.rigs[key] = { spec: r.spec, frames: r.frames, pages };
  }
  writeFileSync(join(out, 'index.json'), JSON.stringify(index));
  console.log(`bake: ${list.tex.length} textures, ${list.rigs.length} rigs, ${(bytes / 1024 / 1024).toFixed(1)} MB in baked/ (${secs()})`);

  // Check: the real game with the baked files, through the menus and a full race, asks for nothing unbaked.
  const unbaked = new Set<string>();
  for (const q of ['?baked=1', '?baked=1&players=4&track=T05&racers=12&auto=1']) {
    const p = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await p.goto(`${url}${q}`);
    await p.waitForFunction(() => !document.getElementById('boot') || getComputedStyle(document.getElementById('boot')!).display === 'none', null, { timeout: 5 * 60_000 });
    await p.waitForTimeout(8000);
    const seen = (await p.evaluate(() => {
      const s = (window as unknown as { lfStore?: { unbaked: Set<string>; bakedRig(k: string): unknown } }).lfStore;
      return s ? { keys: [...s.unbaked], baked: (s as unknown as { baked: unknown }).baked !== null } : null;
    })) as { keys: string[]; baked: boolean } | null;
    if (!seen?.baked) throw new Error(`check ${q}: the game did not load baked/index.json`);
    for (const k of seen.keys) unbaked.add(k);
    await p.close();
  }
  if (unbaked.size) console.log(`bake: check found ${unbaked.size} drawings not baked (rasterised live in the game):\n  ${[...unbaked].join('\n  ')}`);
  else console.log(`bake: check ok, menus and race use only baked art (${secs()})`);
} finally {
  await browser.close();
  await server.close();
}
