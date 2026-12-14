// Validates art/manifest.json and every SVG it lists against Asset Contract v1.
// Usage: node tools/validate-assets.ts [--strict]   (--strict turns warnings into failures)
// Reads only; never writes into art/.

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { validateManifest, validateSvg, validateAnim, svgIds, portraitId, EXPRESSIONS, type AnimHooks, type Issue, type Manifest } from '../src/assets/manifest.ts';
import { content } from '../src/core/content.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const strict = process.argv.includes('--strict');
const manifestPath = join(root, 'art', 'manifest.json');

if (!existsSync(manifestPath)) {
  console.error('art/manifest.json not found (produced by Design: art/tools/build_manifest.py)');
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
const issues: Issue[] = validateManifest(manifest);

for (const a of manifest.assets) {
  const file = join(root, a.path);
  if (!existsSync(file)) {
    issues.push({ level: 'error', id: a.id, message: `file missing: ${a.path}` });
    continue;
  }
  if (a.path.endsWith('.svg')) issues.push(...validateSvg(a.id, readFileSync(file, 'utf8'), a));
}

// Hooks between art/anim/lf_anim.json and the drawings: moved groups and event anchors exist.
const animPath = join(root, 'art', 'anim', 'lf_anim.json');
if (existsSync(animPath)) {
  const clips = (JSON.parse(readFileSync(animPath, 'utf8')) as { clips: Record<string, AnimHooks> }).clips;
  const byId = new Map(manifest.assets.map((a) => [a.id, a]));
  const groupsOf = (id: string): Set<string> => {
    const a = byId.get(id);
    const file = a && join(root, a.path);
    return file && a.path.endsWith('.svg') && existsSync(file) ? svgIds(readFileSync(file, 'utf8')) : new Set();
  };
  issues.push(...validateAnim(clips, [...byId.keys()], groupsOf));
}

// Coverage report for the characters that already have art (informational).
const subjects = new Set(manifest.assets.filter((a) => a.family === 'chr').map((a) => a.subject));
const coverage: string[] = [];
for (const ch of content.characters) {
  if (!subjects.has(ch.subject)) continue;
  const missing = EXPRESSIONS.filter((e) => !portraitId(manifest, ch.subject, e));
  coverage.push(`${ch.id} ${ch.name}: ${missing.length ? 'missing ' + missing.join(', ') : 'all 7 expressions'}`);
}

const errors = issues.filter((i) => i.level === 'error');
const warnings = issues.filter((i) => i.level === 'warning');
for (const i of issues) console.log(`${i.level === 'error' ? 'ERROR' : 'warn '} ${i.id}: ${i.message}`);
console.log(`\n${manifest.assets.length} assets, ${errors.length} errors, ${warnings.length} warnings`);
if (coverage.length) console.log('Expressions:\n  ' + coverage.join('\n  '));
process.exit(errors.length || (strict && warnings.length) ? 1 : 0);
