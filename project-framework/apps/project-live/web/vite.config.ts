// Builds Project Live's Svelte pages into ../ui/build/, served by the engine at /ui/build/.
// /framework/* stays external: the window already loaded core.js, and there must be only one.
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [svelte({ compilerOptions: { css: 'injected' } })],
  build: {
    outDir: '../ui/build',
    emptyOutDir: true,
    target: 'safari16',
    lib: { entry: 'src/lights/index.ts', formats: ['es'], fileName: () => 'lights.js' },
    rollupOptions: { external: [/^\/framework\//] },
    chunkSizeWarningLimit: 1200,
  },
});
