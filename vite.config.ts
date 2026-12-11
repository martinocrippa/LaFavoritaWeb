import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { artPlugin } from './tools/vite-plugin-art.ts';
import { offlinePlugin } from './tools/vite-plugin-offline.ts';

const root = fileURLToPath(new URL('./', import.meta.url));

// Static build for GitHub Pages and the offline RetroPie port: relative base, no remote resources.
// ES2020 keeps the bundle runnable on Chromium 92, the only browser available on the current Pi image.
export default defineConfig({
  base: './',
  plugins: [artPlugin(root), offlinePlugin('la-favorita')],
  build: {
    target: 'es2020',
    outDir: 'dist',
    assetsInlineLimit: 0,
    sourcemap: true,
  },
  server: { port: 5180 },
});
