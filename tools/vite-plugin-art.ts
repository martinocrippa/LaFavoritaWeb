// Vite plugin: makes art/ (the canonical source, owned by Design) available to the game without
// manual copies (INT-005). In dev it serves the files as they are; in the build it emits the manifest
// and every listed SVG with provenance metadata stripped (the source in art/ is never touched),
// plus the font licenses and the art baked by tools/bake.ts (baked/, COD-014: PNG files the game decodes
// instead of rasterising the SVGs; the SVGs stay for whatever is not baked).

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { BakedIndex } from '../src/render/baked.ts';
import type { Plugin } from 'vite';
import { stripMetadata, type Manifest } from '../src/assets/manifest.ts';

const FONT_LICENSES = ['leckerli-one', 'barlow-condensed', 'permanent-marker'];
const OTHER_LICENSES: [name: string, path: string][] = [
  ['font-patrick-hand', 'art/fonts/LICENSE-PatrickHand-OFL.txt'],
  ['pixi.js', 'node_modules/pixi.js/LICENSE'],
];

export function artPlugin(root: string): Plugin {
  return {
    name: 'la-favorita-art',
    apply: 'build',
    generateBundle() {
      const manifestPath = join(root, 'art', 'manifest.json');
      if (!existsSync(manifestPath)) this.error('art/manifest.json missing');
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
      this.emitFile({ type: 'asset', fileName: 'art/manifest.json', source: JSON.stringify(manifest) });
      let before = 0;
      let after = 0;
      for (const a of manifest.assets) {
        const file = join(root, a.path);
        if (!existsSync(file)) {
          this.warn(`asset file missing: ${a.path}`);
          continue;
        }
        const src = readFileSync(file, 'utf8');
        const out = a.path.endsWith('.svg') ? stripMetadata(src) : src;
        before += src.length;
        after += out.length;
        this.emitFile({ type: 'asset', fileName: a.path, source: out });
      }
      for (const f of FONT_LICENSES) {
        const lic = join(root, 'node_modules', '@fontsource', f, 'LICENSE');
        if (existsSync(lic)) this.emitFile({ type: 'asset', fileName: `licenses/font-${f}.txt`, source: readFileSync(lic, 'utf8') });
        else this.error(`font license missing for ${f}`);
      }
      // The other licences that travel with the published game (INT-008): Patrick Hand from Design's
      // copy in art/fonts (D322), PixiJS from its package.
      for (const [name, path] of OTHER_LICENSES) {
        const lic = join(root, path);
        if (existsSync(lic)) this.emitFile({ type: 'asset', fileName: `licenses/${name}.txt`, source: readFileSync(lic, 'utf8') });
        else this.error(`license missing: ${path}`);
      }
      // The baked art (COD-014): without it the game still works, rasterising everything (slow on the Pi).
      const bakedPath = join(root, 'baked', 'index.json');
      if (existsSync(bakedPath)) {
        const index = JSON.parse(readFileSync(bakedPath, 'utf8')) as BakedIndex;
        const files = new Set([...Object.values(index.tex), ...Object.values(index.rigs).flatMap((r) => r.pages)]);
        for (const f of files) this.emitFile({ type: 'asset', fileName: f, source: readFileSync(join(root, f)) });
        this.emitFile({ type: 'asset', fileName: 'baked/index.json', source: JSON.stringify(index) });
        console.log(`baked: ${files.size} files`);
      } else this.warn('baked/ missing: the game will rasterise all the art (run node tools/bake.ts)');
      console.log(`art: ${manifest.assets.length} assets, ${Math.round(before / 1024)} KB → ${Math.round(after / 1024)} KB without provenance metadata`);
    },
  };
}
