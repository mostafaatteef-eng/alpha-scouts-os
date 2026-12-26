import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * `base` comes from the environment because the same source is served from two
 * places: a local build and the test server use '/', and GitHub Pages serves this
 * repository from '/alpha-scouts-os/'. Hardcoding either breaks the other.
 */

/**
 * The id of this build, and the file that tells a loaded page which build is live.
 *
 * One value, written in two places by one plugin: compiled into the bundle as `__BUILD_ID__`, and emitted as
 * `version.json`. The page fetches that file with `cache: 'no-store'` and reloads once if the two differ, which
 * is how a deploy reaches a browser whose HTML the host is still serving from a ten-minute cache. No service
 * worker, no cache storage, nothing that could keep serving an old build.
 */
const buildId = String(Date.now());

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'asos-build-id',
      apply: 'build',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: buildId }) });
      },
    },
  ],
  define: { __BUILD_ID__: JSON.stringify(buildId) },
  base: process.env.VITE_BASE_PATH || '/',
  build: { outDir: 'dist', sourcemap: false },
});
