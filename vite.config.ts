import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * `base` comes from the environment because the same source is served from two
 * places: a local build and the test server use '/', and GitHub Pages serves this
 * repository from '/alpha-scouts-os/'. Hardcoding either breaks the other.
 */
export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE_PATH || '/',
  build: { outDir: 'dist', sourcemap: false },
});
