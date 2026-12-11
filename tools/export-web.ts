// Copies the public part of La Favorita into the sibling folder ../LaFavoritaWeb, the public repository
// published on GitHub Pages (like BearsOneActionShotGameWeb and LeghoSeriousRaceGameWeb).
//
// Only what the game needs to build, test and run goes there: src, data, tests, the build tools, and from
// art/ only the manifest, the drawings it lists, the JSON files the code imports and the fonts. Never docs/
// (specs, decision log, backlogs), canvas/, prototype/ (except the one file a test reads), Design's review
// pages, tools and superseded drawings, CLAUDE.md or the track generators. SVGs lose their provenance metadata
// (C2PA manifests) on the way, as in the build.
//
// The public folder keeps its own README, LICENSE, THIRD_PARTY.md, .github/, .gitignore and .git.
// Usage: node tools/export-web.ts [--dry] [--force]
//   --dry    lists what would change, writes nothing
//   --force  exports even when the public folder has uncommitted changes
// Then, in the public folder: npm ci, npm test, npm run build, git commit, git push.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { stripMetadata, type Manifest } from '../src/assets/manifest.ts';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const DST = join(SRC, '..', 'LaFavoritaWeb');
const DRY = process.argv.includes('--dry');
const FORCE = process.argv.includes('--force');

/** Whole folders, mirrored (files removed here go away there too). */
const DIRS = ['src', 'data', 'tests', 'art/fonts'];
/** Single files. */
const FILES = [
  'index.html', 'package.json', 'package-lock.json', 'vite.config.ts', 'tsconfig.json',
  'tools/vite-plugin-art.ts', 'tools/vite-plugin-offline.ts', 'tools/validate-assets.ts', 'tools/export-web.ts',
  'prototype/js/track.js', // tests/engine.test.ts checks the road against the original prototype
  'art/manifest.json', 'art/anim/lf_anim.json', 'art/props/lf_prop_start_light.json',
  'art/ui/lf_ui_menu.json', 'art/ui/lf_ui_results_board.json', 'art/ui/lf_ui_titles.json',
];
/** Never copied, even inside the folders above. */
const SKIP = [/(^|\/)_superseded/, /(^|\/)__pycache__\//, /\.pyc$/, /(^|\/)\.env/, /(^|\/)\.claude\//, /\.tgz$|\.zip$/];

if (!DRY && !FORCE && existsSync(join(DST, '.git'))) {
  const dirty = execFileSync('git', ['-C', DST, 'status', '--porcelain'], { encoding: 'utf8' }).trim();
  if (dirty) {
    console.error(`${DST} has uncommitted changes: commit or discard them first (or --force).\n${dirty}`);
    process.exit(1);
  }
}

const list = (dir: string): string[] =>
  existsSync(dir) ? readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? list(join(dir, n)) : [join(dir, n)])) : [];
const rel = (root: string, f: string) => relative(root, f).replace(/\\/g, '/');
const skipped = (path: string) => SKIP.some((re) => re.test(path));

const changes: string[] = [];
const wanted = new Set<string>();
/** Writes `path` in the public folder with this content, if different. */
const put = (path: string, data: Buffer) => {
  wanted.add(path);
  const to = join(DST, path);
  if (existsSync(to) && readFileSync(to).equals(data)) return;
  changes.push(`${existsSync(to) ? 'update' : 'add   '} ${path}`);
  if (!DRY) {
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, data);
  }
};
const copy = (path: string) => {
  const from = join(SRC, path);
  if (!existsSync(from)) throw new Error(`missing ${path}`);
  if (skipped(path)) return;
  if (path.endsWith('.svg')) put(path, Buffer.from(stripMetadata(readFileSync(from, 'utf8')), 'utf8'));
  else put(path, readFileSync(from));
};

for (const d of DIRS) for (const f of list(join(SRC, d))) copy(rel(SRC, f));
for (const f of FILES) copy(f);
// The drawings the game uses: exactly those the manifest lists (the build emits the same set).
const manifest = JSON.parse(readFileSync(join(SRC, 'art', 'manifest.json'), 'utf8')) as Manifest;
for (const a of manifest.assets) copy(a.path);

// Files that are no longer wanted go away (only under the exported trees: the public-only files stay).
const TREES = ['src', 'data', 'tests', 'tools', 'art', 'prototype'];
for (const t of TREES) {
  for (const f of list(join(DST, t))) {
    const path = rel(DST, f);
    if (wanted.has(path)) continue;
    changes.push(`remove ${path}`);
    if (!DRY) rmSync(f);
  }
}

console.log(changes.length ? changes.join('\n') : 'nothing to change');
console.log(`${DRY ? '[dry run] ' : ''}${changes.length} changes → ${DST}`);
